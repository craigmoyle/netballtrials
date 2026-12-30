import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { melbourneDateKey, type ParentRegistrationDTO, type Position } from '@netball-trials/types';
import type { AppDeps } from '../app';
import { normalizeEmail } from '../auth/service';
import { positionsAreDistinct } from '../registrations/schemas';
import { createRegistrationCheckout, recoverRegistrationCheckout } from '../registrations/checkout';
import { ageAtDecember31, isAgeInRange, normalizePlayerName } from '../registrations/eligibility';
import { lockMailEvent } from '../mail/lifecycle';
import { isPastRetentionCutoff } from '../retention/service';
import { isUniqueViolation } from '../errors';
import { consumeRateLimit, rateLimitClientKey } from '../security/rate-limit';
import { isTicketExpired } from '../public/service';
import { isEventOver } from '../time/melbourne';
import { ParentAccessError } from './shared';

function parentRegistrationDto(
  registration: Prisma.RegistrationGetPayload<{ include: { event: true } }>,
  now: Date,
): ParentRegistrationDTO {
  const registrationClosed = registration.event.status !== 'OPEN' ||
    registration.event.registrationClosedAt !== null ||
    registration.event.registrationClosesAt.getTime() <= now.getTime();
  const locked = registrationClosed || registration.event.checkInClosedAt !== null ||
    registration.checkedInAt !== null || registration.bibNumber !== null ||
    !['PENDING', 'PAID'].includes(registration.status);
  return {
    id: registration.id,
    playerFirstName: registration.playerFirstName,
    playerLastName: registration.playerLastName,
    playerName: `${registration.playerFirstName} ${registration.playerLastName}`.trim(),
    dateOfBirth: registration.dateOfBirth.toISOString().slice(0, 10),
    parentName: registration.parentName,
    parentEmail: registration.parentEmail,
    parentMobile: registration.parentMobile,
    memberAssociation: registration.memberAssociation,
    rank1Position: registration.rank1Position,
    rank2Position: registration.rank2Position,
    rank3Position: registration.rank3Position,
    optInExtraPositions: registration.optInExtraPositions,
    status: registration.status,
    amountCents: registration.amountCents,
    currency: registration.currency,
    number: registration.bibNumber,
    checkedInAt: registration.checkedInAt?.toISOString() ?? null,
    ageFlagged: registration.ageFlagged,
    createdAt: registration.createdAt.toISOString(),
    expiresAt: registration.expiresAt.toISOString(),
    parentEmailVerifiedAt: registration.parentEmailVerifiedAt?.toISOString() ?? null,
    parentFollowUpSentAt: registration.parentFollowUpSentAt?.toISOString() ?? null,
    canEdit: !locked,
    canWithdraw: !locked,
    canContinueCheckout: ['PENDING', 'EXPIRED', 'FAILED'].includes(registration.status) &&
      registration.parentEmailVerifiedAt !== null && !isEventOver(registration.event.eventDate, now),
    ticketPath: registration.status === 'PAID' && registration.qrToken && !isTicketExpired(registration.event.eventDate, now)
      ? `/ticket/${encodeURIComponent(registration.qrToken)}` : null,
    event: {
      id: registration.event.id,
      name: registration.event.name,
      eventDate: registration.event.eventDate.toISOString().slice(0, 10),
      venue: registration.event.venue,
      startTime: registration.event.startTime,
      gameStartTime: registration.event.gameStartTime,
      status: registration.event.status,
    },
  };
}

export async function listParentRegistrations(
  prisma: PrismaClient,
  email: string,
  now = new Date(),
): Promise<ParentRegistrationDTO[]> {
  const registrations = await prisma.registration.findMany({
    where: {
      parentEmail: normalizeEmail(email),
      parentEmailVerifiedAt: { not: null },
      anonymizedAt: null,
    },
    include: { event: true },
    orderBy: [{ event: { eventDate: 'desc' } }, { createdAt: 'desc' }],
  });
  return registrations
    .filter((registration) => !isPastRetentionCutoff(registration.event.eventDate, now))
    .map((registration) => parentRegistrationDto(registration, now));
}

export type ParentRegistrationUpdate = {
  playerFirstName?: string;
  playerLastName?: string;
  dateOfBirth?: string;
  memberAssociation?: string;
  parentName?: string;
  parentMobile?: string;
  rank1Position?: Position;
  rank2Position?: Position | null;
  rank3Position?: Position | null;
  optInExtraPositions?: boolean;
};

const DATE_OF_BIRTH_CHANGES_PER_DAY = 3;

// The duplicate reply would otherwise let a parent find another child's date of birth by trying dates,
// so every attempted change counts, per address and per network. Counted outside the edit transaction.
async function limitDateOfBirthChanges(prisma: PrismaClient, email: string, registrationId: string, dateOfBirth: string, now: Date, ip?: string): Promise<void> {
  const own = await prisma.registration.findFirst({
    where: { id: registrationId, parentEmail: email, parentEmailVerifiedAt: { not: null }, anonymizedAt: null },
    select: { dateOfBirth: true },
  });
  if (!own || own.dateOfBirth.toISOString().slice(0, 10) === dateOfBirth) return;
  for (const who of [`email\0${email}`, `ip\0${rateLimitClientKey(ip)}`]) {
    const key = createHash('sha256').update(`parent-dob-change\0${who}`).digest('hex');
    if (!await consumeRateLimit(prisma, key, now, DATE_OF_BIRTH_CHANGES_PER_DAY, 24 * 60 * 60_000)) {
      throw new ParentAccessError('too_many_date_changes');
    }
  }
}

export async function updateParentRegistration(
  prisma: PrismaClient,
  email: string,
  registrationId: string,
  patch: ParentRegistrationUpdate,
  now = new Date(),
  ip?: string,
): Promise<ParentRegistrationDTO> {
  if (patch.dateOfBirth !== undefined) await limitDateOfBirthChanges(prisma, normalizeEmail(email), registrationId, patch.dateOfBirth, now, ip);
  try {
    return await prisma.$transaction(async (tx) => {
      const target = await tx.registration.findFirst({
        where: { id: registrationId, parentEmail: normalizeEmail(email), parentEmailVerifiedAt: { not: null }, anonymizedAt: null },
        select: { eventId: true },
      });
      if (!target) throw new ParentAccessError('not_found');
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Event" WHERE "id" = ${target.eventId} FOR UPDATE`);
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "Registration"
        WHERE "id" = ${registrationId}
          AND LOWER("parentEmail") = LOWER(${normalizeEmail(email)})
          AND "parentEmailVerifiedAt" IS NOT NULL
          AND "anonymizedAt" IS NULL
        FOR UPDATE
      `);
      const registration = await tx.registration.findFirst({
        where: {
          id: registrationId,
          parentEmail: normalizeEmail(email),
          parentEmailVerifiedAt: { not: null },
          anonymizedAt: null,
        },
        include: { event: true, policySnapshot: { select: { competitionYear: true, minAge: true, maxAge: true } } },
      });
      if (!registration) throw new ParentAccessError('not_found');
      const currentDto = parentRegistrationDto(registration, now);
      if (!currentDto.canEdit) throw new ParentAccessError('registration_locked');

      const playerFirstName = patch.playerFirstName ?? registration.playerFirstName;
      const playerLastName = patch.playerLastName ?? registration.playerLastName;
      const playerNameNormalized = normalizePlayerName(playerFirstName, playerLastName);
      const rank1Position = patch.rank1Position ?? registration.rank1Position;
      const rank2Position = patch.rank2Position === undefined ? registration.rank2Position : patch.rank2Position;
      const rank3Position = patch.rank3Position === undefined ? registration.rank3Position : patch.rank3Position;
      if (!positionsAreDistinct({
        rank1Position,
        rank2Position: rank2Position ?? undefined,
        rank3Position: rank3Position ?? undefined,
      }) || (rank3Position !== null && rank3Position !== undefined && !rank2Position)) {
        throw new ParentAccessError('invalid_positions');
      }
      // Same rules as an Admin correction. Unchanged values are never re-checked, so they can't block other edits.
      const currentDateOfBirth = registration.dateOfBirth.toISOString().slice(0, 10);
      const dateOfBirthChanged = patch.dateOfBirth !== undefined && patch.dateOfBirth !== currentDateOfBirth;
      const dateOfBirth = dateOfBirthChanged ? new Date(`${patch.dateOfBirth}T00:00:00.000Z`) : registration.dateOfBirth;
      const associationChanged = patch.memberAssociation !== undefined && patch.memberAssociation !== registration.memberAssociation;
      if (dateOfBirthChanged) {
        // Only the club clears an age flag.
        if (registration.ageFlagged) throw new ParentAccessError('age_review');
        if (patch.dateOfBirth! > melbourneDateKey(now)) throw new ParentAccessError('invalid_date_of_birth');
        const policy = registration.policySnapshot ?? registration.event;
        if (!isAgeInRange(ageAtDecember31(dateOfBirth, policy.competitionYear), policy.minAge, policy.maxAge)) {
          throw new ParentAccessError('ineligible');
        }
      }
      if (associationChanged) {
        const active = await tx.memberAssociation.findFirst({ where: { name: patch.memberAssociation, active: true }, select: { id: true } });
        if (!active) throw new ParentAccessError('invalid_association');
      }
      if (dateOfBirthChanged || playerNameNormalized !== registration.playerNameNormalized) {
        const duplicate = await tx.registration.findFirst({
          where: {
            eventId: registration.eventId,
            playerNameNormalized,
            dateOfBirth,
            status: { in: ['PENDING', 'PAID'] },
            anonymizedAt: null,
            id: { not: registration.id },
          },
          select: { id: true },
        });
        if (duplicate) throw new ParentAccessError('duplicate_player');
      }

      const values = { ...patch, dateOfBirth, playerNameNormalized };
      const before = (field: string) => field === 'dateOfBirth' ? currentDateOfBirth : registration[field as keyof typeof registration];
      const changedFields = Object.keys(patch).filter((field) => before(field) !== patch[field as keyof ParentRegistrationUpdate]);
      if (changedFields.length === 0) return currentDto;

      const updatedCount = await tx.registration.updateMany({
        where: {
          id: registration.id,
          parentEmail: normalizeEmail(email),
          parentEmailVerifiedAt: { not: null },
          anonymizedAt: null,
          status: { in: ['PENDING', 'PAID'] },
          checkedInAt: null,
          bibNumber: null,
          event: { is: {
            status: 'OPEN', checkInClosedAt: null,
            registrationClosedAt: null, registrationClosesAt: { gt: now },
          } },
        },
        data: values,
      });
      if (updatedCount.count !== 1) throw new ParentAccessError('registration_locked');
      const updated = await tx.registration.findUniqueOrThrow({ where: { id: registration.id }, include: { event: true } });
      const changeData = Object.fromEntries(changedFields.map((field) => [field, {
        from: before(field),
        to: patch[field as keyof ParentRegistrationUpdate],
      }]));
      await tx.registrationChangeLog.create({
        data: { registrationId: registration.id, actorType: 'PARENT', changedFields, changeData: changeData as Prisma.InputJsonObject },
      });
      if (dateOfBirthChanged || associationChanged) await tx.auditEvent.create({ data: {
        eventId: registration.eventId, registrationId: registration.id, actorType: 'PARENT', actorEmailSnapshot: normalizeEmail(email),
        action: 'REGISTRATION_CORRECTED', entityType: 'Registration', entityId: registration.id,
        reason: 'Parent corrected details in Manage registrations',
        beforeState: { dateOfBirth: currentDateOfBirth, memberAssociation: registration.memberAssociation },
        afterState: { dateOfBirth: updated.dateOfBirth.toISOString().slice(0, 10), memberAssociation: updated.memberAssociation },
        createdAt: now,
      } });
      return parentRegistrationDto(updated, now);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ParentAccessError('duplicate_player');
    throw error;
  }
}

export async function withdrawParentRegistration(
  deps: AppDeps,
  email: string,
  registrationId: string,
  now = new Date(),
): Promise<ParentRegistrationDTO> {
  const normalizedEmail = normalizeEmail(email);
  const registration = await deps.prisma.registration.findFirst({
    where: { id: registrationId, parentEmail: normalizedEmail, parentEmailVerifiedAt: { not: null }, anonymizedAt: null },
    include: { event: true },
  });
  if (!registration) throw new ParentAccessError('not_found');
  if (!parentRegistrationDto(registration, now).canWithdraw) throw new ParentAccessError('registration_locked');

  const checkoutSessionId = registration.checkoutSessionId;
  if (registration.status === 'PENDING' && checkoutSessionId) {
    try {
      if (!(await deps.payment.expireCheckout(checkoutSessionId))) throw new ParentAccessError('checkout_in_progress');
    } catch (error) {
      if (error instanceof ParentAccessError) throw error;
      throw new ParentAccessError('checkout_unavailable');
    }
  }

  return deps.prisma.$transaction(async (tx) => {
    if (!await lockMailEvent(tx, registration.eventId)) throw new ParentAccessError('not_found');
    const current = await tx.registration.findFirst({
      where: { id: registrationId, parentEmail: normalizedEmail, parentEmailVerifiedAt: { not: null }, anonymizedAt: null },
      include: { event: true },
    });
    if (!current) throw new ParentAccessError('not_found');
    if (!parentRegistrationDto(current, now).canWithdraw) throw new ParentAccessError('registration_locked');
    if (current.status === 'PENDING' && current.checkoutSessionId !== checkoutSessionId) {
      throw new ParentAccessError('checkout_in_progress');
    }

    const updatedCount = await tx.registration.updateMany({
      where: {
        id: current.id,
        parentEmail: normalizedEmail,
        parentEmailVerifiedAt: { not: null },
        anonymizedAt: null,
        status: { in: ['PENDING', 'PAID'] },
        checkedInAt: null,
        bibNumber: null,
        checkoutSessionId,
        event: { is: {
          status: 'OPEN', checkInClosedAt: null,
          registrationClosedAt: null, registrationClosesAt: { gt: now },
        } },
      },
      data: { status: 'WITHDRAWN', checkedInAt: null, checkedInBy: null, bibNumber: null },
    });
    if (updatedCount.count !== 1) throw new ParentAccessError('registration_locked');
    const updated = await tx.registration.findUniqueOrThrow({ where: { id: current.id }, include: { event: true } });
    await tx.registrationChangeLog.create({
      data: {
        registrationId: current.id,
        actorType: 'PARENT',
        changedFields: ['status'],
        changeData: { status: { from: current.status, to: 'WITHDRAWN' } },
      },
    });
    await tx.auditEvent.create({ data: {
      eventId: current.eventId, registrationId: current.id, actorType: 'PARENT', actorEmailSnapshot: normalizedEmail,
      action: 'REGISTRATION_WITHDRAWN', entityType: 'Registration', entityId: current.id,
      reason: 'Parent withdrew registration', beforeState: { status: current.status },
      afterState: { status: 'WITHDRAWN' }, createdAt: now,
    } });
    return parentRegistrationDto(updated, now);
  });
}

export async function continueParentCheckout(
  deps: AppDeps,
  email: string,
  registrationId: string,
  now = new Date(),
): Promise<{ checkoutUrl: string } | { simulationToken: string }> {
  const found = await deps.prisma.registration.findFirst({
    where: {
      id: registrationId,
      parentEmail: normalizeEmail(email),
      parentEmailVerifiedAt: { not: null },
      anonymizedAt: null,
      status: { in: ['PENDING', 'EXPIRED', 'FAILED'] },
    },
  });
  if (!found) throw new ParentAccessError('registration_locked');
  const registration = found.status === 'PENDING' && found.expiresAt > now
    ? found
    : await recoverRegistrationCheckout(deps, found.id, now);
  if (!registration) throw new ParentAccessError('checkout_unavailable');
  const checkout = await createRegistrationCheckout(deps, registration, now);
  if (!checkout) throw new ParentAccessError('checkout_unavailable');
  if (deps.env.PAYMENT_PROVIDER === 'fake' && deps.env.APP_ENV === 'testing') {
    return { simulationToken: checkout.sessionId };
  }
  return { checkoutUrl: checkout.url };
}
