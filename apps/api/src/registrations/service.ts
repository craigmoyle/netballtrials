import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient, type Registration } from '@prisma/client';
import { melbourneDateKey, isAllAbilities } from '@netball-trials/types';
import { ageAtDecember31, isAgeInRange, normalizePlayerName } from './eligibility';
import { lockParentEmails } from '../parents/shared';
import { dropUnverifiedRegistrations } from './unverified';
import { DEFAULT_POLICY_URL, policySnapshotUrl } from '../policy';
import { isUniqueViolation } from '../errors';
import { registrationInputSchema, type RegistrationInput } from './schemas';

export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

export class RegistrationValidationError extends Error {
  readonly fields: string[];

  constructor(fields: string[]) {
    super(`Invalid registration: ${fields.join(', ')}`);
    this.name = 'RegistrationValidationError';
    this.fields = fields;
  }
}

export class RegistrationIneligibleError extends Error {
  constructor(readonly competitionYear: number, readonly minAge: number, readonly maxAge: number) {
    super('Player is not eligible for this event');
    this.name = 'RegistrationIneligibleError';
  }
}

export class RegistrationConflictError extends Error {
  readonly reason: 'duplicate' | 'closed';
  readonly existing: Registration | null;

  constructor(reason: 'duplicate' | 'closed', existing: Registration | null = null) {
    super(reason);
    this.name = 'RegistrationConflictError';
    this.reason = reason;
    this.existing = existing;
  }
}

async function createPendingRegistrationWithPolicy(
  prisma: PrismaClient,
  eventId: string,
  input: RegistrationInput,
  now: Date,
  adminAssisted: boolean,
  actorUserId?: string,
  policySnapshotBaseUrl = '',
): Promise<Registration> {
  const parsed = registrationInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new RegistrationValidationError(parsed.error.issues.map((issue) => String(issue.path[0])));
  }
  const values = parsed.data;
  const dateOfBirth = new Date(`${values.dateOfBirth}T00:00:00.000Z`);
  const playerNameNormalized = normalizePlayerName(values.playerFirstName, values.playerLastName);
  let duplicateWhere: Prisma.RegistrationWhereInput;

  try {
    return await prisma.$transaction(async (tx) => {
      await lockParentEmails(tx, values.parentEmail);
      await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "Event" WHERE "id" = ${eventId} FOR UPDATE`);
      const event = await tx.event.findUnique({ where: { id: eventId } });
      const allowed = adminAssisted
        ? event && (event.status === 'OPEN' || event.status === 'CLOSED') && melbourneDateKey(now) === event.eventDate.toISOString().slice(0, 10)
        : event?.status === 'OPEN' && !event.registrationClosedAt && event.registrationClosesAt.getTime() > now.getTime();
      if (!event || !allowed) throw new RegistrationConflictError('closed');
      if (isAllAbilities(event.division) && !values.allAbilitiesConsent) throw new RegistrationValidationError(['allAbilitiesConsent']);
      if (values.dateOfBirth > melbourneDateKey(now)) throw new RegistrationValidationError(['dateOfBirth']);
      const select = { id: true, version: true, competitionYear: true, minAge: true, maxAge: true } as const;
      let policySnapshot = await tx.eventPolicySnapshot.findFirst({ where: { eventId }, orderBy: { version: 'desc' }, select });
      if (!policySnapshot) {
        const policyDocument = await tx.eventPolicyDocument.findUnique({ where: { eventId } });
        policySnapshot = await tx.eventPolicySnapshot.create({ select, data: {
          eventId,
          version: 1,
          policyReference: policySnapshotUrl(policySnapshotBaseUrl, eventId, 1),
          competitionYear: event.competitionYear,
          minAge: event.minAge,
          maxAge: event.maxAge,
          policyUrl: event.policyUrl ?? DEFAULT_POLICY_URL,
          policyDocumentName: policyDocument?.fileName ?? null,
          policyDocumentBytes: policyDocument?.bytes ?? null,
          policyDocumentHash: policyDocument
            ? createHash('sha256').update(Buffer.from(policyDocument.bytes)).digest('hex')
            : null,
        } });
      }
      const age = ageAtDecember31(dateOfBirth, policySnapshot.competitionYear);
      if (!isAgeInRange(age, policySnapshot.minAge, policySnapshot.maxAge)) {
        throw new RegistrationIneligibleError(policySnapshot.competitionYear, policySnapshot.minAge, policySnapshot.maxAge);
      }

      const association = await tx.memberAssociation.findFirst({
        where: { name: values.memberAssociation, active: true },
        select: { id: true },
      });
      if (!association) throw new RegistrationValidationError(['memberAssociation']);

      await tx.registration.updateMany({
        where: { eventId, status: 'PENDING', expiresAt: { lt: now } },
        data: { status: 'EXPIRED' },
      });
      duplicateWhere = {
        eventId,
        playerNameNormalized,
        dateOfBirth,
        status: { in: ['PENDING', 'PAID', 'WITHDRAWN', 'DUPLICATE', 'EXPIRED', 'FAILED'] },
      };
      await dropUnverifiedRegistrations(tx, now, { eventId, playerNameNormalized, dateOfBirth });
      // Statuses sort from active to inactive, so a live registration is found before an old one.
      const existing = await tx.registration.findFirst({ where: duplicateWhere, orderBy: { status: 'asc' } });
      if (existing) throw new RegistrationConflictError('duplicate', existing);

      const registration = await tx.registration.create({
        data: {
          eventId,
          playerFirstName: values.playerFirstName,
          playerLastName: values.playerLastName,
          playerNameNormalized,
          dateOfBirth,
          parentName: values.parentName,
          parentEmail: values.parentEmail,
          parentMobile: values.parentMobile,
          memberAssociation: values.memberAssociation,
          rank1Position: values.rank1Position,
          rank2Position: values.rank2Position ?? null,
          rank3Position: values.rank3Position ?? null,
          optInExtraPositions: values.optInExtraPositions,
          eligibilityConfirmedAt: now,
          parentAuthorityConfirmedAt: now,
          policyReference: policySnapshotUrl(policySnapshotBaseUrl, eventId, policySnapshot.version),
          policySnapshotId: policySnapshot.id,
          adminAssistedAt: adminAssisted ? now : null,
          status: 'PENDING',
          ageFlagged: false,
          amountCents: event.registrationFeeCents,
          expiresAt: new Date(now.getTime() + PENDING_TTL_MS),
          createdAt: now,
        },
      });
      if (adminAssisted) await tx.auditEvent.create({
        data: {
          eventId,
          registrationId: registration.id,
          actorType: 'ADMIN',
          actorUserId,
          action: 'LATE_ADDITION_CREATED', reason: 'Admin started a day-of registration',
          entityType: 'Registration',
          entityId: registration.id,
          afterState: { status: registration.status, adminAssistedAt: now.toISOString() },
          createdAt: now,
        },
      });
      return registration;
    });
  } catch (error) {
    if (error instanceof RegistrationConflictError || error instanceof RegistrationValidationError || error instanceof RegistrationIneligibleError) throw error;
    if (isUniqueViolation(error)) {
      const existing = await prisma.registration.findFirst({ where: duplicateWhere!, orderBy: { status: 'asc' } });
      throw new RegistrationConflictError('duplicate', existing);
    }
    throw error;
  }
}

export function createPendingRegistration(
  prisma: PrismaClient,
  eventId: string,
  input: RegistrationInput,
  now: Date,
  policySnapshotBaseUrl = '',
): Promise<Registration> {
  return createPendingRegistrationWithPolicy(prisma, eventId, input, now, false, undefined, policySnapshotBaseUrl);
}

export function createAdminPendingRegistration(
  prisma: PrismaClient,
  eventId: string,
  input: RegistrationInput,
  now: Date,
  actorUserId?: string,
  policySnapshotBaseUrl = '',
): Promise<Registration> {
  return createPendingRegistrationWithPolicy(prisma, eventId, input, now, true, actorUserId, policySnapshotBaseUrl);
}
