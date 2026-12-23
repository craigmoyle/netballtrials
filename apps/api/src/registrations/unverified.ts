import { Prisma, type PrismaClient } from '@prisma/client';
import { safeErrorMessage } from '../errors';

/** How long a family has to confirm their email and the player's date of birth. */
export const VERIFICATION_WINDOW_MINUTES = 60;

/** Registrations created before this can no longer be confirmed. */
export function verificationCutoff(now: Date): Date {
  return new Date(now.getTime() - VERIFICATION_WINDOW_MINUTES * 60_000);
}

/**
 * Deletes registrations that were not confirmed in time, so the family can start again. Nothing was
 * paid, so nothing is kept. An Admin's email correction gives the new inbox until its link expires.
 */
export async function dropUnverifiedRegistrations(
  tx: Prisma.TransactionClient,
  now: Date,
  only: Prisma.RegistrationWhereInput = {},
): Promise<number> {
  const where: Prisma.RegistrationWhereInput = {
    ...only,
    parentEmailVerifiedAt: null,
    createdAt: { lt: verificationCutoff(now) },
    status: { in: ['PENDING', 'EXPIRED', 'FAILED'] },
    removedAt: null, anonymizedAt: null, paidAt: null, checkoutSessionId: null, paymentIntentId: null,
    duplicates: { none: {} },
    parentAccessTokens: { none: { purpose: 'REGISTRATION_EMAIL_CHANGE', usedAt: null, expiresAt: { gt: now } } },
  };
  // Writing first locks the rows, so nothing can change between the scrub and the delete.
  await tx.registration.updateMany({ where, data: { updatedAt: now } });
  const ids = (await tx.registration.findMany({ where, select: { id: true } })).map((row) => row.id);
  if (!ids.length) return 0;
  await tx.auditEvent.updateMany({
    where: { registrationId: { in: ids } },
    data: { reason: null, beforeState: Prisma.DbNull, afterState: Prisma.DbNull, metadata: Prisma.DbNull },
  });
  // A failed verification email stays in Needs attention: it can mean the mail provider is down.
  await tx.reviewItem.deleteMany({ where: { registrationId: { in: ids }, reason: { not: 'email_verification_failed' } } });
  // Links, change history and delivery rows go with the registration.
  return (await tx.registration.deleteMany({ where: { id: { in: ids } } })).count;
}

type CleanupLog = { info(details: object, message: string): void; error(details: object, message: string): void };

/** Runs the cleanup now and then on a timer. Returns a function that stops it. */
export function startUnverifiedCleanup(prisma: PrismaClient, log: CleanupLog, everyMs = 5 * 60_000): () => void {
  const run = () => prisma.$transaction((tx) => dropUnverifiedRegistrations(tx, new Date()))
    .then((dropped) => { if (dropped) log.info({ dropped }, 'unverified_registrations_dropped'); })
    .catch((error: unknown) => log.error({ reason: safeErrorMessage(error) }, 'unverified_cleanup_failed'));
  void run();
  const timer = setInterval(() => void run(), everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
