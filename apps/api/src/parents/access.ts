import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient, Registration } from '@prisma/client';
import type { AppDeps } from '../app';
import { normalizeEmail } from '../auth/service';
import { generateToken, hashToken } from '../auth/tokens';
import { sendRecoveredCheckoutContinuation } from '../registrations/checkout';
import { verificationCutoff } from '../registrations/unverified';
import { consumeRateLimit, rateLimitClientKey, reserveRateLimit } from '../security/rate-limit';
import { INCOMPLETE_REGISTRATION_RETENTION_DAYS, PARENT_EMAIL_LIMIT, PARENT_EMAIL_WINDOW_MS, PARENT_SESSION_TTL_HOURS, ParentAccessError, lockParentEmails, parentEmailRateKey, sendParentToken } from './shared';

// Per network, not per person: club Wi-Fi and mobile carriers put many families behind one address.
const PARENT_LINK_LIMIT = 30;
const PARENT_LINK_WINDOW_MS = 15 * 60_000;
// Unauthenticated registration can name any address, so cap verification mail per recipient.
const REGISTRATION_VERIFY_EMAIL_LIMIT = 10;

/** Count one verification email against an address. False once it is over the hourly limit. */
export function reserveVerificationSend(prisma: PrismaClient, email: string, now: Date): Promise<boolean> {
  const key = createHash('sha256').update(`registration-verify-email\0${normalizeEmail(email)}`).digest('hex');
  return consumeRateLimit(prisma, key, now, REGISTRATION_VERIFY_EMAIL_LIMIT, 60 * 60_000);
}

export async function expireParentAccessSession(prisma: PrismaClient, token: string): Promise<void> {
  await prisma.parentAccessSession.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export async function sendRegistrationEmailVerification(
  deps: AppDeps,
  registration: Pick<Registration, 'id' | 'eventId' | 'parentEmail'>,
  now = new Date(),
): Promise<boolean | 'rate_limited'> {
  const allowed = await reserveVerificationSend(deps.prisma, registration.parentEmail, now);
  if (allowed) {
    try {
      await sendParentToken(deps, registration.parentEmail, 'REGISTRATION_VERIFY', now, registration.id);
      return true;
    } catch {
      // A provider failure and a throttled send both need Admin follow-up.
    }
  }
  await deps.prisma.reviewItem.createMany({
    skipDuplicates: true,
    data: [{
      eventId: registration.eventId,
      registrationId: registration.id,
      reason: 'email_verification_failed',
      note: allowed ? 'We couldn’t send the email verification link.' : 'Verification email limit reached. Ask the family to use Manage registrations.',
      dedupeKey: `registration:${registration.id}:email_verification_failed:${now.getTime()}`,
    }],
  }).catch(() => undefined);
  return allowed ? false : 'rate_limited';
}

export async function requestParentAccessLink(
  deps: AppDeps,
  rawEmail: string,
  ip: string | undefined,
  now = new Date(),
): Promise<void> {
  const email = normalizeEmail(rawEmail);
  const ipKey = createHash('sha256')
    .update(`parent-login-ip\0${rateLimitClientKey(ip)}`)
    .digest('hex');
  if (!(await consumeRateLimit(deps.prisma, ipKey, now, PARENT_LINK_LIMIT, PARENT_LINK_WINDOW_MS))) return;
  if (!(await consumeRateLimit(deps.prisma, parentEmailRateKey(email), now, PARENT_EMAIL_LIMIT, PARENT_EMAIL_WINDOW_MS))) return;

  setImmediate(() => {
    void (async () => {
      const registrations = await deps.prisma.registration.findMany({
        where: { parentEmail: email, anonymizedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, parentEmail: true, parentEmailVerifiedAt: true, createdAt: true },
      });
      if (!registrations.length) return;

      const cutoff = verificationCutoff(now);
      const waiting = registrations.find((registration) => !registration.parentEmailVerifiedAt && registration.createdAt >= cutoff);
      const verified = registrations.find((registration) => registration.parentEmailVerifiedAt);
      if (waiting) await sendParentToken(deps, waiting.parentEmail, 'REGISTRATION_VERIFY', now, waiting.id);
      if (verified) await sendParentToken(deps, verified.parentEmail, 'SIGN_IN', now);
    })().catch(() => deps.log?.warn({ code: 'parent_access_link_failed' }, 'parent_access_link_failed'));
  });
}

type ParentSessionResult = { email: string; sessionToken: string; sessionId: string; expiresAt: Date; checkoutRegistrationIds: string[] };
export type ConfirmationRefusal = 'date_of_birth_mismatch' | 'too_many_attempts';

const DATE_OF_BIRTH_ATTEMPTS = 5;

/**
 * The inbox alone is not enough: a mistyped address must not hand a stranger a child's details.
 * Returns the candidates born on the date given.
 */
async function proveDateOfBirth(
  prisma: PrismaClient,
  email: string,
  candidates: { id: string; dateOfBirth: Date }[],
  dateOfBirth: string | undefined,
  now: Date,
): Promise<string[] | ConfirmationRefusal> {
  if (!dateOfBirth) return 'date_of_birth_mismatch';
  const key = createHash('sha256').update(`verify-date-of-birth\0${email}`).digest('hex');
  // Reserve before comparing, so simultaneous guesses cannot slip past the limit.
  const windowStartedAt = await reserveRateLimit(prisma, key, now, DATE_OF_BIRTH_ATTEMPTS, 60 * 60_000);
  if (!windowStartedAt) return 'too_many_attempts';
  const ids = candidates.filter((row) => row.dateOfBirth.toISOString().slice(0, 10) === dateOfBirth).map((row) => row.id);
  if (!ids.length) return 'date_of_birth_mismatch';
  // Only wrong answers count: give this one back.
  await prisma.requestRateLimitBucket.updateMany({ where: { key, windowStartedAt, hits: { gt: 0 } }, data: { hits: { decrement: 1 } } });
  return ids;
}

async function consumeRegistrationEmailCorrection(
  prisma: PrismaClient,
  token: Prisma.ParentAccessTokenGetPayload<{}>,
  now: Date,
  dateOfBirth: string | undefined,
): Promise<ParentSessionResult | ConfirmationRefusal | null> {
  if (!token.registrationId || !token.newEmail) return null;
  const currentEmail = normalizeEmail(token.email);
  const newEmail = normalizeEmail(token.newEmail);
  const cutoff = new Date(now.getTime() - INCOMPLETE_REGISTRATION_RETENTION_DAYS * 24 * 60 * 60_000);
  const awaiting = await prisma.registration.findMany({
    where: { id: token.registrationId, parentEmail: currentEmail, parentEmailVerifiedAt: null, anonymizedAt: null },
    select: { id: true, dateOfBirth: true },
  });
  if (!awaiting.length) return null;
  const proven = await proveDateOfBirth(prisma, newEmail, awaiting, dateOfBirth, now);
  if (typeof proven === 'string') return proven;
  try {
    return await prisma.$transaction(async (tx) => {
      await lockParentEmails(tx, currentEmail, newEmail);
      const registration = await tx.registration.findFirst({
        where: {
          id: token.registrationId!,
          parentEmail: currentEmail,
          parentEmailVerifiedAt: null,
          createdAt: { gte: cutoff },
          anonymizedAt: null,
          status: { in: ['PENDING', 'EXPIRED', 'FAILED'] },
        },
        select: { id: true, eventId: true },
      });
      if (!registration) throw new ParentAccessError('not_found');
      const claimed = await tx.parentAccessToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) throw new ParentAccessError('not_found');
      const updated = await tx.registration.updateMany({
        where: {
          id: registration.id,
          parentEmail: currentEmail,
          parentEmailVerifiedAt: null,
          createdAt: { gte: cutoff },
          anonymizedAt: null,
          status: { in: ['PENDING', 'EXPIRED', 'FAILED'] },
        },
        data: { parentEmail: newEmail, parentEmailVerifiedAt: now },
      });
      if (updated.count !== 1) throw new ParentAccessError('not_found');
      await tx.registrationChangeLog.create({
        data: {
          registrationId: registration.id,
          actorType: 'ADMIN',
          changedFields: ['parentEmail'],
          changeData: { parentEmail: { from: token.email, to: newEmail } },
        },
      });
      await tx.auditEvent.create({ data: {
        eventId: registration.eventId, registrationId: registration.id, actorType: 'PARENT', actorEmailSnapshot: newEmail,
        action: 'REGISTRATION_EMAIL_CORRECTED', entityType: 'Registration', entityId: registration.id,
        reason: 'Email correction confirmed from the new address',
        beforeState: { parentEmail: token.email }, afterState: { parentEmail: newEmail }, createdAt: now,
      } });
      const sessionToken = generateToken();
      const expiresAt = new Date(now.getTime() + PARENT_SESSION_TTL_HOURS * 60 * 60_000);
      const session = await tx.parentAccessSession.create({
        data: { email: newEmail, tokenHash: hashToken(sessionToken), expiresAt, createdAt: now },
        select: { id: true },
      });
      return { email: newEmail, sessionToken, sessionId: session.id, expiresAt, checkoutRegistrationIds: [token.registrationId!] };
    });
  } catch (error) {
    if (error instanceof ParentAccessError && ['not_found', 'email_change_conflict'].includes(error.code)) return null;
    throw error;
  }
}

export async function consumeParentAccessToken(
  prisma: PrismaClient,
  rawToken: string,
  now = new Date(),
  dateOfBirth?: string,
): Promise<ParentSessionResult | ConfirmationRefusal | null> {
  const found = await prisma.parentAccessToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });
  if (!found || found.usedAt !== null || found.expiresAt <= now) return null;
  if (found.purpose === 'EMAIL_CHANGE') return null;
  if (found.purpose === 'REGISTRATION_EMAIL_CHANGE') return consumeRegistrationEmailCorrection(prisma, found, now, dateOfBirth);

  const email = normalizeEmail(found.email);
  const matching = await prisma.registration.findMany({
    where: { parentEmail: email, anonymizedAt: null },
    select: { id: true, parentEmailVerifiedAt: true, createdAt: true, dateOfBirth: true },
  });
  if (!matching.length) return null;
  const verified = matching.some((registration) => registration.parentEmailVerifiedAt !== null);
  if (found.purpose === 'SIGN_IN' && !verified) return null;
  const linked = matching.find((registration) => registration.id === found.registrationId);
  if (found.purpose === 'REGISTRATION_VERIFY' && found.registrationId && !linked) return null;

  // Only a confirmation link for an unconfirmed registration confirms anything; signing in never does.
  const cutoff = verificationCutoff(now);
  let proven: string[] = [];
  if (found.purpose === 'REGISTRATION_VERIFY' && linked && !linked.parentEmailVerifiedAt) {
    const awaiting = matching.filter((registration) => !registration.parentEmailVerifiedAt && registration.createdAt >= cutoff);
    if (!awaiting.length) return null;
    const result = await proveDateOfBirth(prisma, email, awaiting, dateOfBirth, now);
    if (typeof result === 'string') return result;
    proven = result;
  } else if (!verified) return null;

  return prisma.$transaction(async (tx) => {
    const claimed = await tx.parentAccessToken.updateMany({
      where: { id: found.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) return null;

    if (proven.length) await tx.registration.updateMany({
      where: { id: { in: proven }, parentEmail: email, anonymizedAt: null, parentEmailVerifiedAt: null, createdAt: { gte: cutoff } },
      data: { parentEmailVerifiedAt: now },
    });
    const checkoutRegistrationIds = found.purpose === 'REGISTRATION_VERIFY'
      ? (await tx.registration.findMany({
          where: {
            parentEmail: email, anonymizedAt: null,
            parentEmailVerifiedAt: now,
            OR: [
              { status: 'PENDING', expiresAt: { gt: now } },
              { status: { in: ['EXPIRED', 'FAILED'] } },
            ],
          },
          select: { id: true },
        })).map((registration) => registration.id)
      : [];

    const sessionToken = generateToken();
    const expiresAt = new Date(now.getTime() + PARENT_SESSION_TTL_HOURS * 60 * 60_000);
    const session = await tx.parentAccessSession.create({
      data: { email, tokenHash: hashToken(sessionToken), expiresAt, createdAt: now },
      select: { id: true },
    });
    return { email, sessionToken, sessionId: session.id, expiresAt, checkoutRegistrationIds };
  });
}

export async function sendVerifiedRegistrationCheckouts(
  deps: AppDeps,
  registrationIds: string[],
  now = new Date(),
): Promise<'not_required' | 'ready' | 'failed'> {
  if (!registrationIds.length) return 'not_required';
  let failed = false;
  for (const registrationId of registrationIds) {
    let sent = false;
    try {
      sent = await sendRecoveredCheckoutContinuation(deps, registrationId, now, {
        batchId: `checkout:verified:${registrationId}`,
      });
    } catch {
      sent = false;
    }
    if (sent) continue;
    failed = true;
    try {
      const registration = await deps.prisma.registration.findFirst({
        where: { id: registrationId, parentEmailVerifiedAt: { not: null }, anonymizedAt: null },
        select: { eventId: true, checkoutAttempt: true },
      });
      if (registration) await deps.prisma.reviewItem.createMany({
        data: [{
          eventId: registration.eventId,
          registrationId,
          reason: 'checkout_creation_failed',
          note: 'We couldn’t set up the payment page after they verified their email. The parent is still signed in.',
          dedupeKey: `registration:${registrationId}:checkout_creation_failed:${registration.checkoutAttempt}`,
        }],
        skipDuplicates: true,
      });
    } catch {
      deps.log?.warn({ code: 'checkout_review_item_failed', registrationId }, 'checkout_review_item_failed');
    }
  }
  return failed ? 'failed' : 'ready';
}
