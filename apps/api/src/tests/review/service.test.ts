import { describe, it, expect, beforeEach, vi } from 'vitest';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';
import { eventFixture, registrationFixture } from '../helpers/fixtures';
import { updateEvent } from '../../events/service';
import { ensureReviewItems, listReviewQueue, resolveReviewItem, ReviewResolutionError } from '../../review/service';
import { seedPaidFlagged } from '../helpers/review';

beforeEach(resetDb);

describe('review queue', () => {
  it('creates one item per flagged registration and is idempotent', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await seedPaidFlagged(event.id);
    expect(await ensureReviewItems(prisma, event.id)).toBe(1);
    expect(await ensureReviewItems(prisma, event.id)).toBe(0);
    expect(await listReviewQueue(prisma, event.id)).toHaveLength(1);
  });
  it('creates one review item when concurrent workers both observe an empty queue', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await seedPaidFlagged(event.id);
    const originalFindMany = prisma.registration.findMany.bind(prisma.registration);
    let reads = 0;
    let release!: () => void;
    const bothRead = new Promise<void>((resolve) => { release = resolve; });
    const synchronizedFindMany = async (args: Parameters<typeof prisma.registration.findMany>[0]) => {
      const rows = await originalFindMany(args);
      reads += 1;
      if (reads === 2) release();
      await bothRead;
      return rows;
    };
    const findMany = vi.spyOn(prisma.registration, 'findMany').mockImplementation(
      synchronizedFindMany as unknown as typeof prisma.registration.findMany,
    );
    const results = await Promise.all([
      ensureReviewItems(prisma, event.id),
      ensureReviewItems(prisma, event.id),
    ]);
    findMany.mockRestore();
    expect(results.reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(await prisma.reviewItem.count({ where: { eventId: event.id, reason: 'age_out_of_range' } })).toBe(1);
  });

  it('records who resolved an item and when', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await seedPaidFlagged(event.id);
    await ensureReviewItems(prisma, event.id);
    const item = (await listReviewQueue(prisma, event.id))[0];
    const now = new Date('2026-09-01T00:00:00Z');
    const resolved = await resolveReviewItem(
      prisma,
      event.id,
      item.id,
      { resolvedByUserId: 'u1', note: 'Checked with association' },
      now,
    );
    expect(resolved?.resolvedAt).not.toBeNull();
    expect(resolved?.resolvedByUserId).toBe('u1');
    expect(await listReviewQueue(prisma, event.id)).toHaveLength(0);
    expect(await ensureReviewItems(prisma, event.id)).toBe(0);
    expect(await listReviewQueue(prisma, event.id, true)).toMatchObject([
      { id: item.id, resolvedByUserId: 'u1', note: 'Checked with association' },
    ]);
  });
  it('keeps a flagged player visible after withdrawal until an Admin resolves it', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const registration = await seedPaidFlagged(event.id);
    await ensureReviewItems(prisma, event.id);
    expect(await listReviewQueue(prisma, event.id)).toHaveLength(1);
    await prisma.registration.update({ where: { id: registration.id }, data: { status: 'WITHDRAWN' } });
    expect(await listReviewQueue(prisma, event.id)).toHaveLength(1);
    expect(await listReviewQueue(prisma, event.id, true)).toHaveLength(1);
  });

  it('keeps age reviews after a range update until explicit resolution without losing history', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const registration = await seedPaidFlagged(event.id);
    const resolvedRegistration = await prisma.registration.create({
      data: registrationFixture(event.id, {
        status: 'PAID', ageFlagged: true, playerFirstName: 'Bea', playerNameNormalized: 'bea lovelace',
      }),
    });
    await ensureReviewItems(prisma, event.id);
    const ageItem = await prisma.reviewItem.findFirstOrThrow({ where: { registrationId: registration.id } });
    const resolvedItem = await prisma.reviewItem.findFirstOrThrow({ where: { registrationId: resolvedRegistration.id } });
    await resolveReviewItem(prisma, event.id, resolvedItem.id, { resolvedByUserId: 'u1', note: 'Approved' }, new Date());
    const withdrawn = await prisma.registration.create({ data: registrationFixture(event.id, { status: 'WITHDRAWN' }) });
    const paymentItems = await Promise.all([registration.id, withdrawn.id].map((registrationId) => prisma.reviewItem.create({
      data: { eventId: event.id, registrationId, reason: 'payment_without_registration', note: 'Payment needs review' },
    })));
    const otherItem = await prisma.reviewItem.create({
      data: { eventId: event.id, registrationId: registration.id, reason: 'other' },
    });
    expect(await listReviewQueue(prisma, event.id)).toHaveLength(4);

    await updateEvent(prisma, event.id, { maxAge: 16 });
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).ageFlagged).toBe(false);
    expect(await ensureReviewItems(prisma, event.id)).toBe(0);
    const queue = await listReviewQueue(prisma, event.id);
    expect(queue.map((item) => item.id).sort()).toEqual([...paymentItems.map((item) => item.id), otherItem.id, ageItem.id].sort());
    const history = await listReviewQueue(prisma, event.id, true);
    expect(history).toHaveLength(5);
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: ageItem.id, resolvedAt: null, registration: expect.objectContaining({ ageFlagged: false }) }),
      expect.objectContaining({ id: resolvedItem.id, resolvedByUserId: 'u1', note: 'Approved' }),
    ]));

    await updateEvent(prisma, event.id, { maxAge: 15 });
    expect(await ensureReviewItems(prisma, event.id)).toBe(0);
    expect((await listReviewQueue(prisma, event.id)).map((item) => item.id)).toContain(ageItem.id);
    expect((await listReviewQueue(prisma, event.id)).map((item) => item.id)).not.toContain(resolvedItem.id);
  });

  it('keeps the original item note when an admin resolves it', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const registration = await seedPaidFlagged(event.id);
    const item = await prisma.reviewItem.create({
      data: { eventId: event.id, registrationId: registration.id, reason: 'payment_without_registration', note: 'Stripe payment pi_123' },
    });
    const resolved = await resolveReviewItem(prisma, event.id, item.id, { resolvedByUserId: 'u1', note: 'Refunded' }, new Date());
    expect(resolved?.note).toBe('Stripe payment pi_123\n\nResolution: Refunded');
    const unchanged = await prisma.reviewItem.create({
      data: { eventId: event.id, registrationId: registration.id, reason: 'other', note: 'Original' },
    });
    expect((await resolveReviewItem(prisma, event.id, unchanged.id, { resolvedByUserId: 'u1' }, new Date()))?.note).toBe('Original');
  });

  it('projects operational exceptions into one persistent Needs attention queue', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const incomplete = await prisma.registration.create({ data: registrationFixture(event.id, { status: 'PENDING', parentEmailVerifiedAt: null }) });
    await prisma.registration.create({ data: registrationFixture(event.id, {
      status: 'FAILED', playerFirstName: 'Grace', playerNameNormalized: 'grace hopper',
      adminAssistedAt: new Date('2026-09-12T00:00:00Z'),
    }) });
    const failed = await prisma.emailLog.create({ data: {
      eventId: event.id, registrationId: incomplete.id, batchId: 'failed-batch', idempotencyKey: 'failed-delivery',
      to: incomplete.parentEmail, subject: 'Update', body: 'Update', kind: 'message', status: 'FAILED', error: 'provider_rejected_400',
    } });
    await prisma.emailLog.create({ data: {
      eventId: event.id, batchId: 'ambiguous-batch', idempotencyKey: 'ambiguous-delivery',
      to: 'association@example.com', subject: 'Association update', body: 'Update', kind: 'association',
      status: 'AMBIGUOUS', error: 'delivery_outcome_unknown',
    } });
    await prisma.scheduledMessage.create({ data: {
      eventId: event.id, audience: 'participants', recipientIds: [], batchId: 'scheduled-failure',
      subject: 'Reminder', body: 'Reminder', scheduledAt: new Date('2026-09-01T00:00:00Z'),
      status: 'FAILED', error: 'scheduled_send_failed',
    } });
    await prisma.roundPlan.create({ data: {
      eventId: event.id, revision: 1, seed: 1, status: 'DRAFT', rounds: 1, courts: 1,
      playMinutes: 8, changeoverMinutes: 2, windowMinutes: 30, rank1Min: 1, rank2Min: 0, rank3Min: 0,
      eventName: event.name, eventDate: event.eventDate, venue: event.venue, gameStartTime: event.gameStartTime,
      validationWarnings: [{ code: 'missing_court', message: 'Court 2 is missing a player.' }],
    } });

    await ensureReviewItems(prisma, event.id);
    const first = await listReviewQueue(prisma, event.id);
    expect(first.map((item) => item.reason).sort()).toEqual([
      'delivery_ambiguous', 'delivery_failed', 'late_addition_incomplete',
      'planner_reconciliation', 'scheduled_message_failed',
    ].sort());
    expect(first.find((item) => item.emailLogId === failed.id)?.registration?.id).toBe(incomplete.id);
    expect(first.find((item) => item.reason === 'delivery_ambiguous')?.registration).toBeNull();

    await ensureReviewItems(prisma, event.id);
    await prisma.registration.update({ where: { id: incomplete.id }, data: { parentEmailVerifiedAt: new Date(), status: 'PAID' } });
    await prisma.emailLog.update({ where: { id: failed.id }, data: { status: 'SENT' } });
    expect((await listReviewQueue(prisma, event.id)).filter((item) => item.resolvedAt === null).map((item) => item.reason))
      .toContain('delivery_failed');
    expect((await listReviewQueue(prisma, event.id)).map((item) => item.registration?.id)).toContain(incomplete.id);
    expect(await prisma.reviewItem.count({ where: { eventId: event.id } })).toBe(5);
  });

  it('keeps accepted plan warnings resolved when a round is completed, but raises new ones', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const revision = (number: number, messages: string[]) => prisma.roundPlan.create({ data: {
      eventId: event.id, revision: number, seed: 1, status: 'PUBLISHED', rounds: 2, courts: 1,
      playMinutes: 8, changeoverMinutes: 2, windowMinutes: 30,
      validationWarnings: messages.map((message) => ({ code: 'missing_court_visit', message })),
    } });
    await revision(1, ['Ada misses court 1.', 'Bea misses court 2.']);
    await ensureReviewItems(prisma, event.id);
    const [item] = await listReviewQueue(prisma, event.id);
    await resolveReviewItem(prisma, event.id, item.id, { resolvedByUserId: 'u1', note: 'Accepted' }, new Date());

    await revision(2, ['Bea misses court 2.', 'Ada misses court 1.']);
    await ensureReviewItems(prisma, event.id);
    expect(await listReviewQueue(prisma, event.id)).toEqual([]);
    await revision(3, ['Cy misses court 1.']);
    await ensureReviewItems(prisma, event.id);
    expect((await listReviewQueue(prisma, event.id)).map((row) => row.note)).toEqual(['Cy misses court 1.']);
  });

  it('does not overwrite an existing resolution', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await seedPaidFlagged(event.id);
    await ensureReviewItems(prisma, event.id);
    const item = (await listReviewQueue(prisma, event.id))[0];
    await resolveReviewItem(
      prisma,
      event.id,
      item.id,
      { resolvedByUserId: 'u1', note: 'first' },
      new Date('2026-09-01T00:00:00Z'),
    );
    await resolveReviewItem(
      prisma,
      event.id,
      item.id,
      { resolvedByUserId: 'u2', note: 'second' },
      new Date('2026-09-02T00:00:00Z'),
    );
    const row = await prisma.reviewItem.findUnique({ where: { id: item.id } });
    expect(row?.resolvedByUserId).toBe('u1');
  });
  it('raises a new item when a delivery fails again after an earlier failure was resolved', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const log = await prisma.emailLog.create({ data: { eventId: event.id, batchId: 'b', idempotencyKey: 'k1', to: 'a@x.com', subject: 's', kind: 'x', body: 'b', status: 'FAILED', attempts: 1, error: 'boom' } });
    await ensureReviewItems(prisma, event.id);
    const [first] = await listReviewQueue(prisma, event.id);
    await resolveReviewItem(prisma, event.id, first.id, { resolvedByUserId: 'u1', note: 'will retry' }, new Date());
    expect(await ensureReviewItems(prisma, event.id)).toBe(0);

    await prisma.emailLog.update({ where: { id: log.id }, data: { status: 'FAILED', attempts: 2, error: 'boom again' } });
    expect(await ensureReviewItems(prisma, event.id)).toBe(1);
    expect(await ensureReviewItems(prisma, event.id)).toBe(0);
    expect(await listReviewQueue(prisma, event.id)).toHaveLength(1);

    // A further attempt while that item is still open does not stack a duplicate.
    await prisma.emailLog.update({ where: { id: log.id }, data: { attempts: 3 } });
    expect(await ensureReviewItems(prisma, event.id)).toBe(0);
  });

  it('does not reopen a delivery item resolved under the earlier attempt-less key', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const log = await prisma.emailLog.create({ data: { eventId: event.id, batchId: 'b', idempotencyKey: 'k1', to: 'a@x.com', subject: 's', kind: 'x', body: 'b', status: 'FAILED', attempts: 1, error: 'boom' } });
    await prisma.reviewItem.create({ data: { eventId: event.id, emailLogId: log.id, reason: 'delivery_failed', dedupeKey: `email:${log.id}:failed`, resolvedAt: new Date() } });
    expect(await ensureReviewItems(prisma, event.id)).toBe(0);
  });

  it('will not resolve an orphaned-payment item while the registration is still pending', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const registration = await prisma.registration.create({ data: registrationFixture(event.id, { status: 'PENDING' }) });
    const item = await prisma.reviewItem.create({ data: { eventId: event.id, registrationId: registration.id, reason: 'payment_without_registration' } });
    await expect(resolveReviewItem(prisma, event.id, item.id, { resolvedByUserId: 'u1', note: 'ok!' }, new Date())).rejects.toBeInstanceOf(ReviewResolutionError);
    expect((await prisma.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).resolvedAt).toBeNull();
    await prisma.registration.update({ where: { id: registration.id }, data: { status: 'WITHDRAWN' } });
    expect((await resolveReviewItem(prisma, event.id, item.id, { resolvedByUserId: 'u1', note: 'Refunded' }, new Date()))?.resolvedAt).not.toBeNull();
  });
});
