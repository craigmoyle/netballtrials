import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient, Registration } from '@prisma/client';
import type { AppDeps } from '../app';
import { normalizeEmail } from '../auth/service';
import { generateToken, hashToken } from '../auth/tokens';
import { sendRecoveredCheckoutContinuation } from '../registrations/checkout';
import { consumeRateLimit, rateLimitClientKey } from '../security/rate-limit';
import { INCOMPLETE_REGISTRATION_RETENTION_DAYS, PARENT_EMAIL_LIMIT, PARENT_EMAIL_WINDOW_MS, PARENT_SESSION_TTL_HOURS, ParentAccessError, lockParentEmails, parentEmailRateKey, sendParentToken } from './shared';

const PARENT_LINK_LIMIT = 5;
const PARENT_LINK_WINDOW_MS = 15 * 60_000;
// Unauthenticated registration can name any address, so cap verification mail per recipient.
const REGISTRATION_VERIFY_EMAIL_LIMIT = 10;
const REGISTRATION_VERIFY_WINDOW_MS = 60 * 60_000;

function verificationKey(email: string): string {
  return createHash('sha256').update(`registration-verify-email\0${normalizeEmail(email)}`).digest('hex');
}

export async function verificationThrottled(prisma: PrismaClient, email: string, now: Date): Promise<boolean> {
  const bucket = await prisma.requestRateLimitBucket.findUnique({
    where: { key: verificationKey(email) },
    select: { windowStartedAt: true, hits: true },
  });
  return !!bucket && bucket.hits >= REGISTRATION_VERIFY_EMAIL_LIMIT &&
    bucket.windowStartedAt.getTime() + REGISTRATION_VERIFY_WINDOW_MS > now.getTime();
}

export async function expireParentAccessSession(prisma: PrismaClient, token: string): Promise<void> {
  await prisma.parentAccessSession.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export async function sendRegistrationEmailVerification(
  deps: AppDeps,
  registration: Pick<Registration, 'id' | 'eventId' | 'parentEmail'>,
  now = new Date(),
): Promise<boolean | 'rate_limited'> {
  const allowed = await consumeRateLimit(deps.prisma, verificationKey(registration.parentEmail), now, REGISTRATION_VERIFY_EMAIL_LIMIT, REGISTRATION_VERIFY_WINDOW_MS);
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
      note: allowed ? 'The email-verification link could not be delivered.' : 'Verification email limit reached. Ask the family to use Manage registrations.',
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
    .update(`parent-login\0${rateLimitClientKey(ip)}\0${email}`)
    .digest('hex');
  if (!(await consumeRateLimit(deps.prisma, ipKey, now, PARENT_LINK_LIMIT, PARENT_LINK_WINDOW_MS))) return;
  if (!(await consumeRateLimit(deps.prisma, parentEmailRateKey(email), now, PARENT_EMAIL_LIMIT, PARENT_EMAIL_WINDOW_MS))) return;

  setImmediate(() => {
    void (async () => {
      const registrations = await deps.prisma.registration.findMany({
        where: { parentEmail: email, anonymizedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, parentEmail: true, parentEmailVerifiedAt: true },
      });
      if (!registrations.length) return;

      const verified = registrations.some((registration) => registration.parentEmailVerifiedAt !== null);
      const target = registrations.find((registration) => registration.parentEmailVerifiedAt === null) ?? registrations[0];
      await sendParentToken(
        deps,
        target.parentEmail,
        verified ? 'SIGN_IN' : 'REGISTRATION_VERIFY',
        now,
        verified ? undefined : target.id,
      );
    })().catch(() => deps.log?.warn({ code: 'parent_access_link_failed' }, 'parent_access_link_failed'));
  });
}

type ParentSessionResult = { email: string; sessionToken: string; sessionId: string; expiresAt: Date; checkoutRegistrationIds: string[] };

async function consumeRegistrationEmailCorrection(
  prisma: PrismaClient,
  token: Prisma.ParentAccessTokenGetPayload<{}>,
  now: Date,
): Promise<ParentSessionResult | null> {
  if (!token.registrationId || !token.newEmail) return null;
  const currentEmail = normalizeEmail(token.email);
  const newEmail = normalizeEmail(token.newEmail);
  const cutoff = new Date(now.getTime() - INCOMPLETE_REGISTRATION_RETENTION_DAYS * 24 * 60 * 60_000);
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
        eventId: registration.eventId, registrationId: registration.id, actorType: 'PARENT',
        action: 'REGISTRATION_EMAIL_CORRECTED', entityType: 'Registration', entityId: registration.id,
        reason: 'New inbox owner confirmed the Admin-requested email correction',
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
): Promise<ParentSessionResult | null> {
  const found = await prisma.parentAccessToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });
  if (!found || found.usedAt !== null || found.expiresAt <= now) return null;
  if (found.purpose === 'EMAIL_CHANGE') return null;
  if (found.purpose === 'REGISTRATION_EMAIL_CHANGE') return consumeRegistrationEmailCorrection(prisma, found, now);

  const matching = await prisma.registration.findMany({
    where: { parentEmail: normalizeEmail(found.email), anonymizedAt: null },
    select: { id: true, parentEmailVerifiedAt: true },
  });
  if (!matching.length) return null;
  if (found.purpose === 'SIGN_IN' && !matching.some((registration) => registration.parentEmailVerifiedAt !== null)) return null;
  if (found.purpose === 'REGISTRATION_VERIFY' && found.registrationId && !matching.some((registration) => registration.id === found.registrationId)) return null;

  return prisma.$transaction(async (tx) => {
    const claimed = await tx.parentAccessToken.updateMany({
      where: { id: found.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) return null;

    const email = normalizeEmail(found.email);
    await tx.registration.updateMany({
      where: { parentEmail: email, anonymizedAt: null, parentEmailVerifiedAt: null },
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
          note: 'Checkout could not be prepared automatically after email verification. The parent session remains active.',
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
