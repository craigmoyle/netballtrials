import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { CommunicationRecipientDTO, ScheduledMessageDTO } from '@netball-trials/types';
import { lockMailEvent, mailRegistrationEligibility } from '../mail/lifecycle';
import { DEFAULT_POLICY_URL } from '../policy';
import { isPastRetentionCutoff } from '../retention/service';
import { recoverStaleSends, runDueSends, sendOutcome, staleSendsWhere, type RunCounts } from './scheduled-sends';
import { dispatchSelectedRows, prepareDeliveryRows, type DeliverySummary } from './service';
import { renderEmailTemplate } from './template-renderer';
import { runDueSiteAssociationCommunications } from './site-association-communications';

export type CommunicationAudience = 'participants' | 'associations';
export type SelectedCommunication = { audience: CommunicationAudience; recipientIds: string[] };
export class CommunicationRecipientsChangedError extends Error {}

function assertRecipientSnapshot(
  expected: Array<{ id: string; email: string }> | undefined,
  current: Array<{ id: string; email: string }>,
): void {
  if (!expected) return;
  const serialize = (rows: Array<{ id: string; email: string }>) => rows
    .map((row) => `${row.id}\0${row.email.trim().toLowerCase()}`)
    .sort();
  if (JSON.stringify(serialize(current)) !== JSON.stringify(serialize(expected))) {
    throw new CommunicationRecipientsChangedError();
  }
}

function communicationEligible(status: string, emailVerifiedAt: Date | null): boolean {
  return status === 'PAID' || (emailVerifiedAt !== null && ['PENDING', 'EXPIRED', 'FAILED'].includes(status));
}

function registrationsToRecipients(rows: Array<{
  id: string; playerFirstName: string; playerLastName: string; parentEmail: string; bibNumber: number | null;
  checkedInAt: Date | null; memberAssociation: string; status: string; parentEmailVerifiedAt: Date | null;
  rank1Position: string; rank2Position: string | null; rank3Position: string | null;
}>): CommunicationRecipientDTO[] {
  return rows.map((row) => ({
    id: row.id,
    name: `${row.playerFirstName} ${row.playerLastName}`.trim(),
    email: row.parentEmail,
    number: row.bibNumber,
    association: row.memberAssociation,
    registrationStatus: row.status as CommunicationRecipientDTO['registrationStatus'],
    checkedIn: row.checkedInAt !== null,
    positions: [row.rank1Position, row.rank2Position, row.rank3Position].filter(Boolean) as CommunicationRecipientDTO['positions'],
    eligible: communicationEligible(row.status, row.parentEmailVerifiedAt),
    emailVerified: row.parentEmailVerifiedAt !== null,
  }));
}

export async function listCommunicationRecipients(prisma: PrismaClient, eventId: string, now = new Date()): Promise<{
  participants: CommunicationRecipientDTO[];
} | null> {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true, eventDate: true } });
  if (!event) return null;
  const registrations = isPastRetentionCutoff(event.eventDate, now) ? [] : await prisma.registration.findMany({
    where: { eventId, anonymizedAt: null },
    select: {
      id: true, playerFirstName: true, playerLastName: true, parentEmail: true, bibNumber: true,
      checkedInAt: true, memberAssociation: true, status: true, parentEmailVerifiedAt: true, rank1Position: true,
      rank2Position: true, rank3Position: true,
    },
    orderBy: [{ playerLastName: 'asc' }, { playerFirstName: 'asc' }],
  });
  return { participants: registrationsToRecipients(registrations) };
}

async function createSelectedRows(
  prisma: PrismaClient,
  eventId: string,
  selected: SelectedCommunication,
  subject: string,
  body: string,
  batchId: string,
  now: Date,
  senderUserId?: string,
  previewedRecipients?: Array<{ id: string; email: string }>,
): Promise<Prisma.EmailLogGetPayload<{}>[]> {
  return prisma.$transaction(async (tx) => {
    const lockedEvent = await lockMailEvent(tx, eventId);
    if (!lockedEvent || isPastRetentionCutoff(lockedEvent.eventDate, now)) return [];
    const event = await tx.event.findUnique({ where: { id: eventId }, select: { name: true, eventDate: true, venue: true, startTime: true, gameStartTime: true, policyUrl: true, policyDocumentName: true } });
    if (!event) return [];
    const kind = selected.audience === 'associations' ? 'association' : 'message';
    const recipientIds = [...new Set(selected.recipientIds)];
    if (recipientIds.length === 0) return [];
    const eventFields = {
      eventName: event.name,
      eventDate: event.eventDate.toISOString().slice(0, 10),
      arrivalTime: event.startTime,
      startTime: event.gameStartTime,
      venue: event.venue,
      eventList: `${event.name} — ${event.eventDate.toISOString().slice(0, 10)} at ${event.startTime}, ${event.venue}`,
      policyUrl: event.policyUrl ?? DEFAULT_POLICY_URL,
    };
    // An event with its own policy PDF always tells families where to read it. Link, because a copy
    // of the PDF would be stored for every recipient.
    const template = event.policyDocumentName && !/{{\s*policyUrl\s*}}/.test(body)
      ? `${body}\n\nSelection policy: {{policyUrl}}` : body;
    type Target = { to: string; registrationId: string | null; registrationIds: string[]; associationId: string | null; fields: Record<string, string> };
    const targets: Target[] = [];
    if (selected.audience === 'participants') {
      const registrations = await tx.registration.findMany({
        where: { eventId, id: { in: recipientIds }, ...mailRegistrationEligibility('message', now) },
        select: { id: true, parentEmail: true, parentName: true, playerFirstName: true, playerLastName: true, bibNumber: true, memberAssociation: true },
        orderBy: [{ parentEmail: 'asc' }, { id: 'asc' }],
      });
      assertRecipientSnapshot(previewedRecipients, registrations.map((registration) => ({ id: registration.id, email: registration.parentEmail })));
      const byEmail = new Map<string, typeof registrations>();
      for (const registration of registrations) {
        const email = registration.parentEmail.trim().toLowerCase();
        if (email) byEmail.set(email, [...(byEmail.get(email) ?? []), registration]);
      }
      for (const [to, players] of byEmail) {
        const names = players.map((player) => `${player.playerFirstName} ${player.playerLastName}`.trim()).filter(Boolean);
        const onlyPlayer = players.length === 1 ? players[0] : null;
        targets.push({
          to, registrationId: players[0].id, registrationIds: players.map((player) => player.id), associationId: null,
          fields: {
            ...eventFields,
            playerFirstName: onlyPlayer?.playerFirstName ?? '',
            playerLastName: onlyPlayer?.playerLastName ?? '',
            playerName: onlyPlayer ? `${onlyPlayer.playerFirstName} ${onlyPlayer.playerLastName}`.trim() : '',
            playerNames: names.join(', '),
            playerNumber: onlyPlayer?.bibNumber === null || !onlyPlayer ? '' : String(onlyPlayer.bibNumber),
            parentName: players[0].parentName,
            associationName: players[0].memberAssociation,
          },
        });
      }
    } else {
      const associations = await tx.memberAssociation.findMany({
        where: { id: { in: recipientIds }, active: true, primaryContactEmail: { not: null } },
        select: { id: true, name: true, primaryContactName: true, primaryContactEmail: true },
        orderBy: { name: 'asc' },
      });
      assertRecipientSnapshot(previewedRecipients, associations.map((association) => ({ id: association.id, email: association.primaryContactEmail! })));
      const byEmail = new Map<string, (typeof associations)[number]>();
      for (const association of associations) {
        const email = association.primaryContactEmail?.trim().toLowerCase();
        if (email && !byEmail.has(email)) byEmail.set(email, association);
      }
      for (const [to, association] of byEmail) targets.push({
        to, registrationId: null, registrationIds: [], associationId: association.id,
        fields: { ...eventFields, associationName: association.name, contactName: association.primaryContactName ?? '' },
      });
    }

    const messages = targets.map((target) => ({
      ...target,
      subject: renderEmailTemplate(subject, target.fields),
      body: renderEmailTemplate(template, target.fields),
    }));
    return prepareDeliveryRows(tx, messages.map((message) => ({
      eventId,
      registrationId: message.registrationId,
      registrationIds: message.registrationIds,
      associationId: message.associationId,
      senderUserId: senderUserId ?? null,
      batchId,
      to: message.to,
      subject: message.subject,
      body: message.body,
      kind,
    })));
  });
}

export async function previewSelectedRecipients(
  prisma: PrismaClient,
  eventId: string,
  selected: SelectedCommunication,
): Promise<CommunicationRecipientDTO[] | null> {
  const available = await listCommunicationRecipients(prisma, eventId);
  if (!available) return null;
  const requested = new Set(selected.recipientIds);
  // Association contacts are messaged from Club communications (/admin/communications), not per event.
  const candidates = selected.audience === 'participants' ? available.participants : [];
  return candidates.filter((recipient) => requested.has(recipient.id) && recipient.eligible && recipient.email.trim());
}

export async function sendSelectedCommunication(
  deps: { prisma: PrismaClient; mailer: import('../mail/provider').EmailProvider },
  eventId: string,
  selected: SelectedCommunication,
  message: { subject: string; text: string },
  now: Date,
  options: { batchId?: string; senderUserId?: string; previewedRecipients?: Array<{ id: string; email: string }> } = {},
): Promise<DeliverySummary> {
  const batchId = options.batchId ?? randomUUID();
  const rows = await createSelectedRows(deps.prisma, eventId, selected, message.subject, message.text, batchId, now, options.senderUserId, options.previewedRecipients);
  return dispatchSelectedRows(deps, rows, now);
}

export async function getScheduledMessages(prisma: PrismaClient, eventId: string): Promise<ScheduledMessageDTO[]> {
  const rows = await prisma.scheduledMessage.findMany({ where: { eventId }, orderBy: { scheduledAt: 'desc' } });
  return rows.map((row) => ({
    id: row.id, eventId: row.eventId, audience: row.audience as CommunicationAudience,
    recipientIds: row.recipientIds as string[], batchId: row.batchId, subject: row.subject, body: row.body,
    scheduledAt: row.scheduledAt.toISOString(), status: row.status, attempts: row.attempts, error: row.error,
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function runDueScheduledMessages(
  deps: { prisma: PrismaClient; mailer: import('../mail/provider').EmailProvider },
  now: Date,
): Promise<RunCounts> {
  const messages = deps.prisma.scheduledMessage;
  const recovered = await recoverStaleSends(deps.prisma, await messages.findMany({
    where: staleSendsWhere(now),
    select: { id: true, batchId: true, attempts: true, lastAttemptAt: true, scheduledAt: true, status: true },
    orderBy: { id: 'asc' },
  }), now, (row, claim, data) => messages.updateMany({ where: { id: row.id, ...claim }, data }));

  const due = await messages.findMany({
    where: { status: 'SCHEDULED', scheduledAt: { lte: now } }, orderBy: { scheduledAt: 'asc' }, take: 20,
  });
  const claimed = (row: { id: string; attempts: number }) => ({ id: row.id, status: 'SENDING' as const, attempts: row.attempts + 1 });
  const sent = await runDueSends(due, {
    // Match everything an Admin can edit, so a change made since the read is never overwritten or half-sent.
    claim: (row) => messages.updateMany({
      where: {
        id: row.id, status: 'SCHEDULED', audience: row.audience, recipientIds: { equals: row.recipientIds as Prisma.InputJsonValue },
        subject: row.subject, body: row.body, scheduledAt: row.scheduledAt, updatedAt: row.updatedAt, attempts: row.attempts,
      },
      data: { status: 'SENDING', attempts: { increment: 1 }, lastAttemptAt: now, error: null },
    }),
    send: async (row) => {
      const outcome = sendOutcome(await sendSelectedCommunication(deps, row.eventId, {
        audience: row.audience as CommunicationAudience, recipientIds: row.recipientIds as string[],
      }, { subject: row.subject, text: row.body }, now, { batchId: row.batchId, senderUserId: row.senderUserId ?? undefined }), now);
      await messages.updateMany({ where: claimed(row), data: outcome });
      return outcome.status === 'COMPLETED';
    },
    fail: (row) => messages.updateMany({ where: claimed(row), data: { status: 'FAILED', error: 'scheduled_send_failed' } }),
  });
  const site = await runDueSiteAssociationCommunications(deps.prisma, deps, now);
  return {
    completed: recovered.completed + sent.completed + site.completed,
    failed: recovered.failed + sent.failed + site.failed,
  };
}
