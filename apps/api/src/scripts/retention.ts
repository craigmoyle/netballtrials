import 'dotenv/config';
import { prisma } from '../db';
import { anonymizeExpiredRegistrations, anonymizeIncompleteRegistrations, INCOMPLETE_REGISTRATION_RETENTION_DAYS, pruneEventlessAuditEvents, pruneParentAccessArtifacts, pruneRateLimitBuckets, pruneStaffAuthArtifacts, type RetentionDeferral } from '../retention/service';

// Database errors can echo row values, so report only the kind of failure and any constraint name.
function describeFailure(error: unknown): string {
  const { name, code, message } = (error ?? {}) as { name?: string; code?: string; message?: string };
  const constraint = /constraint "([^"]+)"/.exec(message ?? '')?.[1];
  return [name ?? 'Error', code, constraint].filter(Boolean).join(' ');
}

/** Reports a deferral that is not about deliveries. Returns false for the delivery kind. */
function reportedOtherDeferral(job: string, { eventId, reason, error }: RetentionDeferral): boolean {
  if (!reason) return false;
  console.error(reason === 'parent_busy'
    ? `retention: deferred ${job} for event ${eventId} because a parent was updating a registration; rerun retention`
    : `retention: ${job} failed for event ${eventId} (${describeFailure(error)}); other events were still processed`);
  return true;
}

async function main(): Promise<void> {
  const now = new Date();
  const count = await anonymizeExpiredRegistrations(prisma, now, (deferral) => {
    process.exitCode = 1;
    if (reportedOtherDeferral('four-year anonymisation', deferral)) return;
    const { eventId, deliveries } = deferral;
    for (const delivery of deliveries) {
      console.error(`retention: deferred event ${eventId}, delivery ${delivery.id} (${delivery.status}, attempt ${delivery.attempts})`);
      console.error(`retention: wait for worker completion, or verify the original worker is stopped before using npm run mail:reconcile -w @netball-trials/api -- --delivery-id ${delivery.id} --expected-attempt ${delivery.attempts} --outcome unknown --acknowledge-worker-stopped; see README production operations, then rerun retention`);
    }
  });
  console.log(`retention: anonymised ${count} registrations past the 4-calendar-year cutoff`);
  const incomplete = await anonymizeIncompleteRegistrations(prisma, now, (deferral) => {
    process.exitCode = 1;
    if (reportedOtherDeferral('incomplete registration cleanup', deferral)) return;
    const { eventId, deliveries } = deferral;
    for (const delivery of deliveries) {
      console.error(`retention: deferred incomplete registration cleanup for event ${eventId}, delivery ${delivery.id} (${delivery.status}, attempt ${delivery.attempts})`);
    }
  });
  console.log(`retention: anonymised ${incomplete} incomplete registrations older than ${INCOMPLETE_REGISTRATION_RETENTION_DAYS} days`);
  const parentArtifacts = await pruneParentAccessArtifacts(prisma, now);
  console.log(`retention: pruned ${parentArtifacts.tokens} expired parent links and ${parentArtifacts.sessions} expired parent sessions`);
  const staffArtifacts = await pruneStaffAuthArtifacts(prisma, now);
  console.log(`retention: pruned ${staffArtifacts.tokens} expired Admin login links and ${staffArtifacts.sessions} expired Admin sessions`);
  const eventlessAudits = await pruneEventlessAuditEvents(prisma, now);
  console.log(`retention: deleted ${eventlessAudits} expired eventless audit records`);
  const buckets = await pruneRateLimitBuckets(prisma, now);
  console.log(`retention: deleted ${buckets} idle rate-limit buckets`);
  const testOutbox = await prisma.testEmailOutbox.deleteMany({ where: { expiresAt: { lte: now } } });
  console.log(`retention: deleted ${testOutbox.count} expired test email outbox entries`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : 'Retention job failed');
    await prisma.$disconnect();
    process.exitCode = 1;
  });
