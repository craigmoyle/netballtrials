import { beforeEach, expect, it } from 'vitest';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';
import { eventFixture, registrationFixture } from '../helpers/fixtures';
import { dispatchSelectedRows, prepareDeliveryRows } from '../../messages/service';

beforeEach(resetDb);

// Review M8: two workers dispatching the same campaign rows must not double-send.
it('sends each row once when two dispatches overlap', async () => {
  const event = await prisma.event.create({ data: eventFixture() });
  const registration = await prisma.registration.create({ data: registrationFixture(event.id, {}) });
  const rows = await prisma.$transaction((tx) => prepareDeliveryRows(tx, Array.from({ length: 12 }, (_, i) => ({
    eventId: event.id, batchId: 'concurrent', registrationId: registration.id, registrationIds: [registration.id], to: `r${i}@example.com`, subject: 's', body: 'b', kind: 'email-change',
  }))));
  const sent: string[] = [];
  const mailer = { provider: 'test', send: async (m: { to: string }) => { await new Promise((r) => setTimeout(r, 5)); sent.push(m.to); } } as never;
  await Promise.all([
    dispatchSelectedRows({ prisma, mailer }, rows, new Date()),
    dispatchSelectedRows({ prisma, mailer }, rows, new Date()),
  ]);
  expect(sent).toHaveLength(12);
  expect(new Set(sent).size).toBe(12);
});
