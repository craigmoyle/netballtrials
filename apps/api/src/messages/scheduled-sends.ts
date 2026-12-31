import type { PrismaClient, ScheduledMessageStatus } from '@prisma/client';
import { deliveryStatusesByBatch, type DeliverySummary } from './service';

/** Event messages and association campaigns are separate tables with the same send lifecycle. */
export type RunCounts = { completed: number; failed: number };
type SendStatus = { status: ScheduledMessageStatus; completedAt: Date | null; error: string | null };
type StaleSend = { id: string; batchId: string; attempts: number; lastAttemptAt: Date | null; scheduledAt: Date | null; status: ScheduledMessageStatus };

const STALE_MS = 10 * 60_000;
const INTERRUPTED = 'scheduled_worker_interrupted';

export function staleSendsWhere(now: Date) {
  return { OR: [
    { status: 'SENDING' as const, lastAttemptAt: { lt: new Date(now.getTime() - STALE_MS) } },
    { status: 'FAILED' as const, error: INTERRUPTED },
  ] };
}

/** What a send's deliveries mean for the message itself. */
export function sendOutcome(summary: DeliverySummary, now: Date): SendStatus {
  const done = summary.sent + summary.simulated > 0 && summary.failed === 0 && summary.ambiguous === 0 && summary.pending === 0;
  return done
    ? { status: 'COMPLETED', completedAt: now, error: null }
    : { status: 'FAILED', completedAt: null, error: `delivery_${summary.failed}_failed_${summary.ambiguous}_unknown_${summary.pending}_pending` };
}

/** Settles sends whose worker stopped part-way. Resumes only when no delivery could have gone out unrecorded. */
export async function recoverStaleSends<T extends StaleSend>(
  prisma: PrismaClient,
  stale: T[],
  now: Date,
  update: (row: T, claim: Partial<Omit<StaleSend, 'scheduledAt'>> & { error?: string }, data: SendStatus) => Promise<{ count: number }>,
): Promise<RunCounts> {
  const counts = { completed: 0, failed: 0 };
  const deliveries = await deliveryStatusesByBatch(prisma, stale.map((row) => row.batchId));
  for (const row of stale) {
    const statuses = deliveries.get(row.batchId) ?? [];
    const allSent = statuses.length > 0 && statuses.every((status) => status === 'SENT');
    const completed: SendStatus = { status: 'COMPLETED', completedAt: now, error: null };
    if (row.status === 'FAILED') {
      if (allSent) await update(row, { status: 'FAILED', error: INTERRUPTED }, completed);
      continue;
    }
    // An immediate send must go to the recipients the Admin reviewed. Until its deliveries exist, nothing records who they were.
    const reviewLost = row.scheduledAt === null && statuses.length === 0;
    const safeToResume = !reviewLost && statuses.every((status) => status === 'PENDING' || status === 'SENT');
    const data: SendStatus = allSent ? completed
      : safeToResume ? { status: 'SCHEDULED', completedAt: null, error: null }
        : { status: 'FAILED', completedAt: null, error: INTERRUPTED };
    const changed = await update(row, { status: 'SENDING', attempts: row.attempts, lastAttemptAt: row.lastAttemptAt }, data);
    if (changed.count !== 1) continue;
    if (data.status === 'COMPLETED') counts.completed += 1;
    if (data.status === 'FAILED') counts.failed += 1;
  }
  return counts;
}

/** Claims and sends each due message in turn. One that throws is marked failed and doesn't stop the rest. */
export async function runDueSends<T>(
  due: T[],
  steps: { claim: (row: T) => Promise<{ count: number }>; send: (row: T) => Promise<boolean>; fail: (row: T) => Promise<unknown> },
): Promise<RunCounts> {
  const counts = { completed: 0, failed: 0 };
  for (const row of due) {
    if ((await steps.claim(row)).count !== 1) continue;
    try {
      if (await steps.send(row)) counts.completed += 1;
      else counts.failed += 1;
    } catch {
      await steps.fail(row);
      counts.failed += 1;
    }
  }
  return counts;
}
