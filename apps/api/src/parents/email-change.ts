import { Prisma } from '@prisma/client';
import type { AppDeps } from '../app';
import { normalizeEmail } from '../auth/service';
import { hashToken } from '../auth/tokens';
import { INTERRUPTED_SEND, lockMailEvent } from '../mail/lifecycle';
import { deliveryIdempotencyKey } from '../messages/service';
import { consumeRateLimit } from '../security/rate-limit';
import { PARENT_EMAIL_LIMIT, PARENT_EMAIL_WINDOW_MS, ParentAccessError, parentEmailRateKey, sendParentToken } from './shared';

export async function requestParentEmailChange(
  deps: AppDeps,
  currentEmail: string,
  newEmail: string,
  now = new Date(),
): Promise<'sent' | 'unchanged' | 'rate_limited'> {
  const current = normalizeEmail(currentEmail);
  const next = normalizeEmail(newEmail);
  if (current === next) return 'unchanged';
  if (!(await consumeRateLimit(deps.prisma, parentEmailRateKey(current), now, PARENT_EMAIL_LIMIT, PARENT_EMAIL_WINDOW_MS))) return 'rate_limited';
  await sendParentToken(deps, current, 'EMAIL_CHANGE', now, undefined, next);
  return 'sent';
}

export async function confirmParentEmailChange(
  deps: AppDeps,
  currentEmail: string,
  sessionId: string,
  rawToken: string,
  now = new Date(),
): Promise<string> {
  const token = await deps.prisma.parentAccessToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });
  const current = normalizeEmail(currentEmail);
  if (!token || token.purpose !== 'EMAIL_CHANGE' || token.usedAt || token.expiresAt <= now || normalizeEmail(token.email) !== current || !token.newEmail) {
    throw new ParentAccessError('not_found');
  }
  const newEmail = normalizeEmail(token.newEmail);

  await deps.prisma.$transaction(async (tx) => {
    for (const address of [current, newEmail].sort()) {
      await tx.$queryRaw(Prisma.sql`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(0, hashtext(${address}))) AS _lock`);
    }
    const claimed = await tx.parentAccessToken.updateMany({
      where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) throw new ParentAccessError('not_found');
    const registrations = await tx.registration.findMany({
      where: { parentEmail: { equals: current, mode: 'insensitive' }, anonymizedAt: null },
      orderBy: [{ event: { eventDate: 'desc' } }, { id: 'asc' }],
      select: { id: true, eventId: true },
    });
    if (!registrations.length) throw new ParentAccessError('not_found');
    const registrationIds = registrations.map((registration) => registration.id);
    for (const eventId of [...new Set(registrations.map((registration) => registration.eventId))].sort()) {
      if (!await lockMailEvent(tx, eventId)) throw new ParentAccessError('not_found');
    }
    const eventIds = [...new Set(registrations.map((registration) => registration.eventId))];
    const inFlightDelivery = await tx.emailLog.findFirst({
      where: {
        eventId: { in: eventIds },
        to: { equals: current, mode: 'insensitive' },
        OR: [{ status: 'SENDING' }, { status: 'AMBIGUOUS', error: INTERRUPTED_SEND }],
      },
      select: { id: true },
    });
    if (inFlightDelivery) throw new ParentAccessError('email_change_busy');
    const conflict = await tx.registration.findFirst({
      where: { id: { notIn: registrationIds }, parentEmail: { equals: newEmail, mode: 'insensitive' }, anonymizedAt: null },
      select: { id: true },
    });
    if (conflict) throw new ParentAccessError('email_change_conflict');
    const updated = await tx.registration.updateMany({
      where: { id: { in: registrationIds }, parentEmail: { equals: current, mode: 'insensitive' }, anonymizedAt: null },
      data: { parentEmail: newEmail, parentEmailVerifiedAt: now },
    });
    if (updated.count === 0) throw new ParentAccessError('not_found');
    const changedRegistrations = await tx.registration.findMany({
      where: { id: { in: registrationIds }, parentEmail: newEmail, anonymizedAt: null },
      select: { id: true, eventId: true },
    });
    await tx.parentAccessToken.deleteMany({
      where: {
        email: { equals: current, mode: 'insensitive' },
        purpose: { not: 'EMAIL_CHANGE' },
        OR: [{ registrationId: { in: registrationIds } }, { registrationId: null }],
      },
    });
    const retryableCustomerMail = await tx.emailLog.findMany({
      where: {
        registrationId: { in: registrationIds },
        kind: { in: ['checkout', 'confirmation'] },
        status: { in: ['PENDING', 'FAILED'] },
        to: { equals: current, mode: 'insensitive' },
      },
      select: { id: true, batchId: true },
    });
    for (const delivery of retryableCustomerMail) {
      await tx.emailLog.update({
        where: { id: delivery.id },
        data: { to: newEmail, idempotencyKey: deliveryIdempotencyKey(delivery.batchId, newEmail) },
      });
    }
    await tx.auditEvent.createMany({ data: changedRegistrations.map((registration) => ({
      eventId: registration.eventId, registrationId: registration.id, actorType: 'PARENT',
      action: 'REGISTRATION_EMAIL_CHANGED', entityType: 'Registration', entityId: registration.id,
      reason: 'Guardian confirmed a linked-registration email change',
      beforeState: { parentEmail: current }, afterState: { parentEmail: newEmail }, createdAt: now,
    })) });
    await tx.registrationChangeLog.createMany({
      data: changedRegistrations.map((registration) => ({
        registrationId: registration.id,
        actorType: 'PARENT',
        changedFields: ['parentEmail'],
        changeData: { parentEmail: { from: current, to: newEmail } },
      })),
    });
    const batchId = `email-change:${token.id}`;
    await tx.emailLog.createMany({
      skipDuplicates: true,
      data: [{
        eventId: registrations[0].eventId,
        registrationId: registrations[0].id,
        registrationIds: registrationIds as Prisma.InputJsonArray,
        batchId,
        idempotencyKey: deliveryIdempotencyKey(batchId, current),
        to: current,
        subject: 'Your Netball Trials email was changed',
        body: 'The email used to manage Netball Trials registrations was changed. If you did not request this, contact the club.',
        kind: 'email-change',
        status: 'PENDING',
      }],
    });
    await tx.parentAccessSession.deleteMany({ where: { email: current, id: { not: sessionId } } });
    await tx.parentAccessSession.updateMany({
      where: { id: sessionId, email: current },
      data: { email: newEmail },
    });
  });

  return newEmail;
}

