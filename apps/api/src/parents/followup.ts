import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { IncompleteRegistrationDTO, RegistrationChangeDTO } from '@netball-trials/types';
import type { AppDeps } from '../app';
import { normalizeEmail } from '../auth/service';
import { sendRecoveredCheckoutContinuation } from '../registrations/checkout';
import { isPastRetentionCutoff } from '../retention/service';
import { consumeRateLimit } from '../security/rate-limit';
import { INCOMPLETE_REGISTRATION_RETENTION_DAYS, PARENT_EMAIL_LIMIT, PARENT_EMAIL_WINDOW_MS, ParentAccessError, parentEmailRateKey, sendParentToken } from './shared';

export async function requestIncompleteEmailCorrection(
  deps: AppDeps,
  eventId: string,
  registrationId: string,
  newEmail: string,
  now = new Date(),
): Promise<void> {
  const registration = await deps.prisma.registration.findFirst({
    where: {
      id: registrationId,
      eventId,
      createdAt: { gte: new Date(now.getTime() - INCOMPLETE_REGISTRATION_RETENTION_DAYS * 24 * 60 * 60_000) },
      parentEmailVerifiedAt: null,
      anonymizedAt: null,
      status: { in: ['PENDING', 'EXPIRED', 'FAILED'] },
    },
    select: { id: true, parentEmail: true },
  });
  if (!registration) throw new ParentAccessError('not_found');
  const correctedEmail = normalizeEmail(newEmail);
  if (correctedEmail === normalizeEmail(registration.parentEmail)) throw new ParentAccessError('email_change_conflict');
  if (!(await consumeRateLimit(deps.prisma, parentEmailRateKey(correctedEmail), now, PARENT_EMAIL_LIMIT, PARENT_EMAIL_WINDOW_MS))) {
    throw new ParentAccessError('email_rate_limited');
  }
  await sendParentToken(deps, registration.parentEmail, 'REGISTRATION_EMAIL_CHANGE', now, registration.id, correctedEmail);
}

function auditValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

export async function listRegistrationChanges(
  prisma: PrismaClient,
  eventId: string,
  registrationId: string,
  now = new Date(),
): Promise<RegistrationChangeDTO[] | null> {
  const registration = await prisma.registration.findFirst({
    where: { id: registrationId, eventId, anonymizedAt: null },
    select: { event: { select: { eventDate: true } } },
  });
  if (!registration || isPastRetentionCutoff(registration.event.eventDate, now)) return null;
  const rows = await prisma.registrationChangeLog.findMany({
    where: { registrationId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map((row) => {
    const stored = row.changeData && typeof row.changeData === 'object' && !Array.isArray(row.changeData)
      ? row.changeData as Record<string, { from?: unknown; to?: unknown }>
      : {};
    const fields = Array.isArray(row.changedFields) ? row.changedFields.filter((field): field is string => typeof field === 'string') : [];
    return {
      id: row.id,
      actorType: row.actorType,
      createdAt: row.createdAt.toISOString(),
      changedFields: fields,
      changes: fields.map((field) => ({ field, before: auditValue(stored[field]?.from), after: auditValue(stored[field]?.to) })),
    };
  });
}

export async function listIncompleteRegistrations(
  prisma: PrismaClient,
  eventId: string,
  now = new Date(),
): Promise<IncompleteRegistrationDTO[]> {
  const cutoff = new Date(now.getTime() - INCOMPLETE_REGISTRATION_RETENTION_DAYS * 24 * 60 * 60_000);
  const registrations = await prisma.registration.findMany({
    where: {
      eventId,
      createdAt: { gte: cutoff },
      anonymizedAt: null,
      status: { in: ['PENDING', 'EXPIRED', 'FAILED'] },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true, playerFirstName: true, playerLastName: true, parentEmail: true, parentEmailVerifiedAt: true,
      status: true, createdAt: true, expiresAt: true, parentFollowUpSentAt: true,
    },
  });
  return registrations.map((registration) => ({
    id: registration.id,
    playerName: `${registration.playerFirstName} ${registration.playerLastName}`.trim(),
    parentEmail: registration.parentEmail,
    status: registration.status,
    parentEmailVerified: registration.parentEmailVerifiedAt !== null,
    startedAt: registration.createdAt.toISOString(),
    checkoutExpiresAt: registration.expiresAt.toISOString(),
    followUpSentAt: registration.parentFollowUpSentAt?.toISOString() ?? null,
    stage: registration.parentEmailVerifiedAt === null ? 'EMAIL_CONFIRMATION'
      : registration.status === 'PENDING' && registration.expiresAt > now ? 'PAYMENT' : 'PAYMENT_EXPIRED',
  }));
}

export async function sendIncompleteRegistrationReminder(
  deps: AppDeps,
  eventId: string,
  registrationId: string,
  senderUserId: string,
  now = new Date(),
): Promise<void> {
  const registration = await deps.prisma.registration.findFirst({
    where: {
      id: registrationId,
      eventId,
      parentEmailVerifiedAt: { not: null },
      parentFollowUpSentAt: null,
      OR: [
        { status: 'PENDING', expiresAt: { gt: now } },
        { status: { in: ['EXPIRED', 'FAILED'] } },
      ],
      anonymizedAt: null,
    },
  });
  if (!registration) throw new ParentAccessError('registration_locked');
  const recipientKey = createHash('sha256').update(normalizeEmail(registration.parentEmail)).digest('hex').slice(0, 16);
  const sent = await sendRecoveredCheckoutContinuation(deps, registration.id, now, {
    batchId: `parent-reminder:${registration.id}:${recipientKey}`,
    senderUserId,
  });
  if (!sent) throw new ParentAccessError('checkout_unavailable');
  await deps.prisma.registration.updateMany({
    where: { id: registration.id, parentFollowUpSentAt: null },
    data: { parentFollowUpSentAt: now },
  });
}
