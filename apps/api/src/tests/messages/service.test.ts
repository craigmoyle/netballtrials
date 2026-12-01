import { describe, it, expect, beforeEach, vi } from 'vitest';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';
import { createDevMailer } from '../../mail/dev-mailer';
import { GmailDeliveryError } from '../../mail/gmail-mailer';
import { deliverEventMessage, prepareDeliveryRows, reconcileStaleDeliveries, sendEmailToRecipient, retryFailedDeliveries } from '../../messages/service';
import { eventFixture, registrationFixture } from '../helpers/fixtures';

beforeEach(resetDb);
const sendEventMessage = deliverEventMessage;

async function paid(eventId: string, email: string, name: string) {
  return prisma.registration.create({
    data: registrationFixture(eventId, {
      playerFirstName: name,
      playerNameNormalized: name.toLowerCase(),
      parentEmail: email,
      status: 'PAID',
    }),
  });
}

describe('sendEventMessage delivery batches', () => {
  it('sends once per distinct paid address and records sender and batch per delivery', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'anne@example.com', 'Ada');
    await paid(event.id, 'anne@example.com', 'Bea');
    await paid(event.id, 'bo@example.com', 'Cy');
    await paid(event.id, 'withdrawn@example.com', 'Dee').then((row) =>
      prisma.registration.update({ where: { id: row.id }, data: { status: 'WITHDRAWN' } }),
    );
    const admin = await prisma.staffUser.create({ data: { email: 'sender@example.com' } });
    const mailer = createDevMailer([]);
    const sent = await sendEventMessage(
      { prisma, mailer }, event.id, { subject: 'Venue change', text: 'New court' }, new Date(),
      { batchId: 'batch-one', senderUserId: admin.id },
    );
    expect(sent).toMatchObject({ sent: 0, simulated: 2, failed: 0, ambiguous: 0, batchId: 'batch-one' });
    const replay = await sendEventMessage(
      { prisma, mailer }, event.id, { subject: 'Venue change', text: 'New court' }, new Date(),
      { batchId: 'batch-one', senderUserId: admin.id },
    );
    expect(replay.sentThisRun).toBe(0);
    expect(mailer.sent.map((message) => message.to).sort()).toEqual(['anne@example.com', 'bo@example.com']);
    const rows = await prisma.emailLog.findMany({ where: { eventId: event.id }, orderBy: { to: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.status)).toEqual(['SENT', 'SENT']);
    expect(rows.every((row) => row.senderUserId === admin.id && row.batchId === 'batch-one' && row.simulated && row.sentAt === null)).toBe(true);
    expect(new Set(rows.map((row) => row.idempotencyKey)).size).toBe(2);
  });

  it('keeps an ordinary admin batch audience frozen when more parents pay', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'first@example.com', 'First');
    const mailer = createDevMailer([]);
    const args: Parameters<typeof sendEventMessage> = [{ prisma, mailer }, event.id, { subject: 'Frozen', text: 'Original' }, new Date(), { batchId: 'frozen' }];
    await sendEventMessage(...args);
    await paid(event.id, 'later@example.com', 'Later');
    expect((await sendEventMessage(...args)).sentThisRun).toBe(0);
    expect(mailer.sent.map((message) => message.to)).toEqual(['first@example.com']);
    expect(await prisma.emailLog.count()).toBe(1);
  });

  it('retries only known failed recipients and never resends confirmed successes', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'ok@example.com', 'Ada');
    await paid(event.id, 'retry@example.com', 'Bea');
    const admin = await prisma.staffUser.create({ data: { email: 'retry-admin@example.com' } });
    const sentTo: string[] = [];
    let failRetry = true;
    const mailer = { send: async (message: { to: string }) => {
      sentTo.push(message.to);
      if (message.to === 'retry@example.com' && failRetry) throw new GmailDeliveryError('Gmail rejected the message', 403);
    } };
    const first = await sendEventMessage({ prisma, mailer }, event.id, { subject: 'Update', text: 'Text' }, new Date(), { batchId: 'batch-retry', senderUserId: admin.id });
    const failed = await prisma.emailLog.findMany({ where: { batchId: 'batch-retry', status: 'FAILED' } });
    expect(first).toMatchObject({ sent: 1, failed: 1, ambiguous: 0 });
    failRetry = false;
    const retry = await retryFailedDeliveries({ prisma, mailer }, event.id, 'batch-retry', failed.map((row) => row.id), new Date());
    expect(retry).toMatchObject({ sent: 2, failed: 0, ambiguous: 0 });
    expect(sentTo.sort()).toEqual(['ok@example.com', 'retry@example.com', 'retry@example.com']);
    expect(await prisma.emailLog.count({ where: { batchId: 'batch-retry', status: 'SENT' } })).toBe(2);
    expect((await prisma.emailLog.findFirstOrThrow({ where: { batchId: 'batch-retry', to: 'retry@example.com' } })).attempts).toBe(2);
  });

  it('does not retry a registration email to the old address after the parent email changes', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const registration = await prisma.registration.create({
      data: registrationFixture(event.id, { parentEmail: 'old@example.test', parentEmailVerifiedAt: new Date(), checkoutSessionId: 'cs_old' }),
    });
    const failedMailer = { send: vi.fn().mockRejectedValue(new GmailDeliveryError('rejected', 403)) };
    await sendEmailToRecipient(
      { prisma, mailer: failedMailer },
      { eventId: event.id, registrationId: registration.id, to: 'old@example.test', kind: 'checkout', batchId: 'old-address-checkout' },
      { subject: 'Continue', text: 'Checkout link' },
      new Date(),
    );
    const delivery = await prisma.emailLog.findFirstOrThrow({ where: { batchId: 'old-address-checkout' } });
    expect(delivery.status).toBe('FAILED');
    await prisma.registration.update({ where: { id: registration.id }, data: { parentEmail: 'new@example.test' } });
    const retryMailer = { send: vi.fn().mockResolvedValue(undefined) };

    const retry = await retryFailedDeliveries({ prisma, mailer: retryMailer }, event.id, delivery.batchId, [delivery.id], new Date());

    expect(retryMailer.send).not.toHaveBeenCalled();
    expect(retry.sentThisRun).toBe(0);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe('FAILED');
  });

  it('does not retry a selected message for an unselected sibling at the same address', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const selected = await paid(event.id, 'family@example.com', 'Selected');
    const unselected = await paid(event.id, 'family@example.com', 'Unselected');
    await prisma.registration.update({ where: { id: selected.id }, data: { status: 'WITHDRAWN' } });
    const send = vi.fn();
    const delivery = await prisma.emailLog.create({ data: {
      eventId: event.id, registrationId: selected.id, registrationIds: [selected.id], batchId: 'selected-only', idempotencyKey: 'selected-only-family',
      to: 'family@example.com', subject: 'Selected player', body: 'Selected only', kind: 'message', status: 'FAILED', attempts: 1,
    } });

    const retried = await retryFailedDeliveries({ prisma, mailer: { send } }, event.id, delivery.batchId, [delivery.id], new Date());

    expect(send).not.toHaveBeenCalled();
    expect(retried.sentThisRun).toBe(0);
    expect(unselected.status).toBe('PAID');
  });

  it('still retries a paid household when the batch representative withdraws but a sibling remains paid', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'family@example.com', 'First');
    await paid(event.id, 'family@example.com', 'Sibling');
    const send = vi.fn().mockRejectedValueOnce(new GmailDeliveryError('rejected', 403)).mockResolvedValue(undefined);
    await sendEventMessage({ prisma, mailer: { send } }, event.id, { subject: 'Update', text: 'Text' }, new Date(), { batchId: 'family' });
    const row = await prisma.emailLog.findFirstOrThrow({ where: { batchId: 'family' } });
    await prisma.registration.update({ where: { id: row.registrationId! }, data: { status: 'WITHDRAWN' } });
    expect((await retryFailedDeliveries({ prisma, mailer: { send } }, event.id, row.batchId, [row.id], new Date())).sentThisRun).toBe(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('bounds provider concurrency for larger batches and sends every recipient', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    for (let index = 0; index < 12; index++) await paid(event.id, `parent-${index}@example.com`, `Player${index}`);
    let running = 0;
    let peak = 0;
    const send = vi.fn(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 30));
      running--;
    });
    const result = await sendEventMessage({ prisma, mailer: { send } }, event.id, { subject: 'Trial', text: 'Details' }, new Date());
    expect(result.sentThisRun).toBe(12);
    expect(send).toHaveBeenCalledTimes(12);
    expect(peak).toBeLessThanOrEqual(5);
    expect(running).toBe(0);
  });

  it('normalizes empty registration arrays when an association delivery is replayed', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const association = await prisma.memberAssociation.create({ data: { name: 'Replay Association', primaryContactName: 'Contact', primaryContactEmail: 'association@example.test' } });
    const input = {
      eventId: event.id,
      associationId: association.id,
      registrationIds: [],
      batchId: 'association-replay',
      to: association.primaryContactEmail!,
      subject: 'Association update',
      body: 'Body',
      kind: 'association',
    };
    const first = await prisma.$transaction((tx) => prepareDeliveryRows(tx, [input]));
    const replay = await prisma.$transaction((tx) => prepareDeliveryRows(tx, [input]));
    expect(replay.map((row) => row.id)).toEqual(first.map((row) => row.id));
    expect(await prisma.emailLog.count({ where: { batchId: input.batchId } })).toBe(1);
  });

  it('rejects concurrent different payloads for the same delivery batch', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const first = {
      eventId: event.id, batchId: 'batch-conflict-race', to: 'race@example.test',
      kind: 'message', subject: 'First', body: 'First body',
    };
    const second = { ...first, subject: 'Second', body: 'Second body' };
    const results = await Promise.allSettled([
      prisma.$transaction((tx) => prepareDeliveryRows(tx, [first])),
      prisma.$transaction((tx) => prepareDeliveryRows(tx, [second])),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(await prisma.emailLog.count({ where: { batchId: first.batchId } })).toBe(1);
  });

  it('creates one delivery row under concurrent identical batch preparation', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const registration = await paid(event.id, 'once-row@example.com', 'Ada');
    const input = {
      eventId: event.id,
      registrationId: registration.id,
      registrationIds: [registration.id],
      batchId: 'batch-row-once',
      to: registration.parentEmail,
      subject: 'One row',
      body: 'One row only',
      kind: 'message',
    };
    await Promise.all([
      prisma.$transaction((tx) => prepareDeliveryRows(tx, [input])),
      prisma.$transaction((tx) => prepareDeliveryRows(tx, [input])),
    ]);
    expect(await prisma.emailLog.count({ where: { batchId: input.batchId } })).toBe(1);
  });

  it('atomically claims a recipient when the same batch is dispatched concurrently', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'once@example.com', 'Ada');
    const mailer = createDevMailer([]);
    const args: Parameters<typeof sendEventMessage> = [
      { prisma, mailer }, event.id, { subject: 'One', text: 'Only once' }, new Date(), { batchId: 'batch-concurrent' },
    ];
    await Promise.all([sendEventMessage(...args), sendEventMessage(...args)]);
    expect(mailer.sent).toHaveLength(1);
    expect(await prisma.emailLog.count({ where: { batchId: 'batch-concurrent', status: 'SENT' } })).toBe(1);
  });

  it('requires explicit confirmation before retrying an ambiguous delivery', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'maybe@example.com', 'Ada');
    const send = vi.fn()
      .mockRejectedValueOnce(new Error('connection lost after request'))
      .mockResolvedValue(undefined);
    const mailer = { send };
    const first = await sendEventMessage({ prisma, mailer }, event.id, { subject: 'Maybe', text: 'Text' }, new Date(), { batchId: 'batch-maybe' });
    const delivery = await prisma.emailLog.findFirstOrThrow({ where: { batchId: 'batch-maybe' } });
    expect(first.ambiguous).toBe(1);
    const noRetry = await retryFailedDeliveries({ prisma, mailer }, event.id, 'batch-maybe', [delivery.id], new Date());
    expect(send).toHaveBeenCalledTimes(1);
    expect(noRetry.ambiguous).toBe(1);
    const confirmedRetry = await retryFailedDeliveries({ prisma, mailer }, event.id, 'batch-maybe', [delivery.id], new Date(), { includeAmbiguous: true });
    expect(send).toHaveBeenCalledTimes(2);
    expect(confirmedRetry.sent).toBe(1);
  });

  it('marks a delivery that failed before reaching Gmail as failed so it can be retried', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'notsent@example.com', 'Ada');
    const send = vi.fn()
      .mockRejectedValueOnce(new GmailDeliveryError('Gmail OAuth token refresh failed', undefined, { notSent: true }))
      .mockResolvedValue(undefined);
    const mailer = { send };
    const first = await sendEventMessage({ prisma, mailer }, event.id, { subject: 'Hi', text: 'Text' }, new Date(), { batchId: 'batch-notsent' });
    expect(first).toMatchObject({ failed: 1, ambiguous: 0 });
    const delivery = await prisma.emailLog.findFirstOrThrow({ where: { batchId: 'batch-notsent' } });
    expect(delivery).toMatchObject({ status: 'FAILED', error: 'delivery_not_attempted' });
    const retry = await retryFailedDeliveries({ prisma, mailer }, event.id, 'batch-notsent', [delivery.id], new Date());
    expect(retry.sent).toBe(1);
  });

  it('keeps a Gmail send-request failure ambiguous', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'timeout@example.com', 'Ada');
    const mailer = { send: vi.fn().mockRejectedValue(new GmailDeliveryError('Gmail send request failed')) };
    const result = await sendEventMessage({ prisma, mailer }, event.id, { subject: 'Hi', text: 'Text' }, new Date(), { batchId: 'batch-timeout' });
    expect(result).toMatchObject({ failed: 0, ambiguous: 1 });
  });

  it('moves an abandoned sending claim to ambiguous instead of retrying automatically', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const delivery = await prisma.emailLog.create({
      data: {
        eventId: event.id,
        batchId: 'abandoned-batch',
        idempotencyKey: 'abandoned-key',
        to: 'parent@example.com',
        subject: 'Pending',
        body: 'Pending',
        kind: 'message',
        status: 'SENDING',
        attempts: 1,
        lastAttemptAt: new Date('2026-10-09T00:00:00Z'),
      },
    });
    expect(await reconcileStaleDeliveries(prisma, new Date('2026-10-10T00:00:00Z'))).toBe(1);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe('AMBIGUOUS');
  });

  it('records provider acceptance followed by a log-update failure as ambiguous', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await paid(event.id, 'ambiguous@example.com', 'Ada');
    let failSentUpdate = true;
    const extended = prisma.$extends({
      query: {
        emailLog: {
          async updateMany({ args, query }) {
            if (args.data.status === 'SENT' && failSentUpdate) {
              failSentUpdate = false;
              throw new Error('database connection dropped after provider acceptance');
            }
            return query(args);
          },
        },
      },
    });
    const mailer = createDevMailer([]);
    const result = await sendEventMessage(
      { prisma: extended as any, mailer }, event.id, { subject: 'Maybe', text: 'Accepted externally' }, new Date(),
      { batchId: 'batch-ambiguous' },
    );
    expect(mailer.sent).toHaveLength(1);
    expect(result.ambiguous).toBe(1);
    expect((await prisma.emailLog.findFirstOrThrow({ where: { batchId: 'batch-ambiguous' } })).status).toBe('AMBIGUOUS');
  });
});
