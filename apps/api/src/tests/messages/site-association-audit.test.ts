import { beforeEach, expect, it, vi } from 'vitest';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';
import { eventFixture } from '../helpers/fixtures';
import { createSiteAssociationCommunication, dispatchSiteAssociationCommunication } from '../../messages/site-association-communications';

beforeEach(resetDb);

async function context() {
  const event = await prisma.event.create({ data: eventFixture() });
  const actor = await prisma.staffUser.create({ data: { email: 'audit-admin@example.test', role: 'ADMIN' } });
  const associations = await Promise.all(['A', 'B'].map((name) => prisma.memberAssociation.create({ data: {
    name, primaryContactName: 'Contact', primaryContactEmail: name === 'A' ? 'contact@example.test' : ' Contact@Example.test ',
  } })));
  return { event, actor, input: {
    eventIds: [event.id], associationIds: associations.map((row) => row.id), senderUserId: actor.id,
    batchId: 'site-audit', subject: 'Private subject', text: 'Private message',
    previewedRecipients: [{ id: associations[0].id, email: 'contact@example.test' }],
  } };
}

it('audits a reviewed immediate campaign before dispatch, once per normalised batch', async () => {
  const { event, actor, input } = await context();
  const send = vi.fn(async () => {
    expect(await prisma.auditEvent.count({ where: { action: 'COMMUNICATION_SENT' } })).toBe(1);
  });
  const campaign = await createSiteAssociationCommunication({ prisma, mailer: { send } }, input, new Date());
  expect(campaign?.deliveries).toHaveLength(1);
  expect(campaign?.deliveries[0].to).toBe('contact@example.test');
  const audits = await prisma.auditEvent.findMany({ where: { action: 'COMMUNICATION_SENT' } });
  expect(audits).toEqual([expect.objectContaining({
    eventId: event.id, actorType: 'ADMIN', actorUserId: actor.id, entityType: 'SiteAssociationCommunication', entityId: campaign!.id,
    metadata: { campaignId: campaign!.id, recipientCount: 1 }, beforeState: null, afterState: null,
  })]);
  expect(JSON.stringify(audits)).not.toMatch(/Private subject|Private message|contact@example.test/i);
  await createSiteAssociationCommunication({ prisma, mailer: { send } }, input, new Date());
  await expect(createSiteAssociationCommunication({ prisma, mailer: { send } }, { ...input, text: 'Changed content' }, new Date())).rejects.toThrow();
  // Re-enter preparation with existing rows, as a recovering worker may do.
  await prisma.siteAssociationCommunication.update({ where: { id: campaign!.id }, data: { status: 'SENDING' } });
  await dispatchSiteAssociationCommunication(prisma, { mailer: { send } }, campaign!.id, new Date());
  expect(send).toHaveBeenCalledOnce();
  expect(await prisma.auditEvent.count({ where: { action: 'COMMUNICATION_SENT' } })).toBe(1);
});

it('records only one audit when two workers prepare the same immediate campaign', async () => {
  const { event, actor, input } = await context();
  const campaign = await prisma.siteAssociationCommunication.create({ data: {
    anchorEventId: event.id, senderUserId: actor.id, eventIds: input.eventIds, recipientIds: input.associationIds,
    batchId: 'site-concurrent-audit', subject: input.subject, body: input.text, status: 'SENDING',
  } });
  const send = vi.fn(async () => undefined);
  await Promise.all([
    dispatchSiteAssociationCommunication(prisma, { mailer: { send } }, campaign.id, new Date()),
    dispatchSiteAssociationCommunication(prisma, { mailer: { send } }, campaign.id, new Date()),
  ]);
  expect(await prisma.auditEvent.count({ where: { entityId: campaign.id, action: 'COMMUNICATION_SENT' } })).toBe(1);
  expect(await prisma.emailLog.count({ where: { siteCommunicationId: campaign.id } })).toBe(1);
  expect(send).toHaveBeenCalledOnce();
});

it('rolls back delivery preparation and never sends when the audit cannot be saved', async () => {
  const { input } = await context();
  const failing = prisma.$extends({ query: { auditEvent: { async create() { throw new Error('audit unavailable'); } } } });
  const send = vi.fn();
  await expect(createSiteAssociationCommunication({ prisma: failing as typeof prisma, mailer: { send } }, input, new Date())).rejects.toThrow('audit unavailable');
  expect(await prisma.emailLog.count()).toBe(0);
  expect(await prisma.auditEvent.count({ where: { action: 'COMMUNICATION_SENT' } })).toBe(0);
  expect(send).not.toHaveBeenCalled();
});

it('does not audit rejected recipient snapshots or scheduled creation as an immediate send', async () => {
  const { input } = await context();
  const send = vi.fn();
  await expect(createSiteAssociationCommunication({ prisma, mailer: { send } }, { ...input, previewedRecipients: [] }, new Date())).rejects.toThrow();
  expect(await prisma.emailLog.count()).toBe(0);
  await createSiteAssociationCommunication({ prisma, mailer: { send } }, { ...input, batchId: 'scheduled-audit', scheduledAt: new Date(Date.now() + 60_000) }, new Date());
  expect(await prisma.auditEvent.count({ where: { action: 'COMMUNICATION_SENT' } })).toBe(0);
  expect(send).not.toHaveBeenCalled();
});
