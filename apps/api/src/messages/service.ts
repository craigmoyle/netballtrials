import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type EmailDeliveryState, type PrismaClient } from '@prisma/client';
import { GmailDeliveryError } from '../mail/gmail-mailer';
import type { EmailMessage, EmailProvider } from '../mail/provider';
import { INTERRUPTED_SEND, lockMailEvent, mailRegistrationEligibility } from '../mail/lifecycle';
import { isPastRetentionCutoff } from '../retention/service';

export type DeliverySummary = {
  batchId: string;
  sent: number;
  simulated: number;
  failed: number;
  ambiguous: number;
  pending: number;
  deliveryIds: string[];
  sentThisRun: number;
  simulatedThisRun: number;
  failedThisRun: number;
  ambiguousThisRun: number;
};

export class EmailBatchConflictError extends Error {
  constructor() {
    super('Batch id was already used for a different message');
    this.name = 'EmailBatchConflictError';
  }
}

type DeliveryDeps = { prisma: PrismaClient; mailer: EmailProvider };
type OutboundContent = Omit<EmailMessage, 'to'>;
type DeliveryOptions = { batchId?: string; senderUserId?: string; maxAttempts?: number; kind?: string };
type DeliveryRow = Prisma.EmailLogGetPayload<{}>;
type Recipient = { email: string; registrationId: string | null; registrationIds: string[] };
export type DeliveryRowInput = {
  eventId: string;
  to: string;
  batchId: string;
  kind: string;
  subject: string;
  body: string;
  registrationId?: string | null;
  registrationIds?: string[];
  associationId?: string | null;
  siteCommunicationId?: string | null;
  senderUserId?: string | null;
  messagePayload?: Prisma.InputJsonValue | null;
};

function comparableRow(row: DeliveryRow | DeliveryRowInput) {
  return JSON.stringify({
    eventId: row.eventId,
    to: row.to.trim().toLowerCase(),
    batchId: row.batchId,
    kind: row.kind,
    subject: row.subject,
    body: row.body,
    registrationId: row.registrationId ?? null,
    registrationIds: Array.isArray(row.registrationIds) && row.registrationIds.length ? row.registrationIds : null,
    associationId: row.associationId ?? null,
    siteCommunicationId: row.siteCommunicationId ?? null,
    senderUserId: row.senderUserId ?? null,
    messagePayload: row.messagePayload ?? null,
  });
}

export async function prepareDeliveryRows(
  tx: Prisma.TransactionClient,
  inputs: DeliveryRowInput[],
  options: { allowAddRecipients?: boolean } = {},
): Promise<DeliveryRow[]> {
  if (!inputs.length) return [];
  const batchIds = new Set(inputs.map((input) => input.batchId));
  if (batchIds.size !== 1) throw new Error('delivery_batch_mismatch');
  const batchId = inputs[0].batchId;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${batchId}))`;
  const existing = await tx.emailLog.findMany({ where: { batchId }, orderBy: { to: 'asc' } });
  const expected = [...inputs].sort((a, b) => a.to.localeCompare(b.to)).map(comparableRow);
  if (existing.length) {
    const actual = [...existing].sort((a, b) => a.to.localeCompare(b.to)).map(comparableRow);
    const expectedByValue = new Set(expected);
    const same = actual.length === expected.length && JSON.stringify(actual) === JSON.stringify(expected);
    const extendable = options.allowAddRecipients && existing.length < expected.length && actual.every((value) => expectedByValue.has(value));
    if (!same && !extendable) throw new EmailBatchConflictError();
    if (same) return existing;
  }
  await tx.emailLog.createMany({
    skipDuplicates: true,
    data: inputs.map((input) => ({
      eventId: input.eventId,
      registrationId: input.registrationId ?? null,
      registrationIds: input.registrationIds?.length ? input.registrationIds as Prisma.InputJsonArray : Prisma.DbNull,
      associationId: input.associationId ?? null,
      siteCommunicationId: input.siteCommunicationId ?? null,
      senderUserId: input.senderUserId ?? null,
      batchId,
      idempotencyKey: deliveryIdempotencyKey(batchId, input.to),
      to: input.to.trim().toLowerCase(),
      subject: input.subject,
      body: input.body,
      messagePayload: input.messagePayload == null ? Prisma.DbNull : input.messagePayload,
      kind: input.kind,
      status: 'PENDING',
    })),
  });
  return tx.emailLog.findMany({ where: { batchId }, orderBy: { to: 'asc' } });
}
type StoredPayload = {
  html?: string;
  attachments?: { filename: string; contentType: string; contentBase64: string }[];
  inlineImages?: { cid: string; filename: string; contentType: string; contentBase64: string }[];
};

export function deliveryIdempotencyKey(batchId: string, to: string): string {
  return createHash('sha256').update(`${batchId}\0${to.trim().toLowerCase()}`).digest('hex');
}

function storePayload(message: OutboundContent): StoredPayload {
  return {
    ...(message.html !== undefined ? { html: message.html } : {}),
    ...(message.attachments?.length ? {
      attachments: message.attachments.map((item) => ({
        filename: item.filename,
        contentType: item.contentType,
        contentBase64: Buffer.from(item.content).toString('base64'),
      })),
    } : {}),
    ...(message.inlineImages?.length ? {
      inlineImages: message.inlineImages.map((item) => ({
        cid: item.cid,
        filename: item.filename,
        contentType: item.contentType,
        contentBase64: Buffer.from(item.content).toString('base64'),
      })),
    } : {}),
  };
}

function restoreMessage(row: DeliveryRow): EmailMessage {
  const stored = (row.messagePayload ?? {}) as StoredPayload;
  return {
    to: row.to,
    subject: row.subject,
    text: row.body,
    ...(stored.html !== undefined ? { html: stored.html } : {}),
    ...(stored.attachments ? { attachments: stored.attachments.map((item) => ({
      filename: item.filename,
      contentType: item.contentType,
      content: Buffer.from(item.contentBase64, 'base64'),
    })) } : {}),
    ...(stored.inlineImages ? { inlineImages: stored.inlineImages.map((item) => ({
      cid: item.cid,
      filename: item.filename,
      contentType: item.contentType,
      content: Buffer.from(item.contentBase64, 'base64'),
    })) } : {}),
  };
}

/** Cron jobs stop retrying a delivery once it has been attempted this many times. */
export const AUTOMATIC_RETRY_LIMIT = 5;

function safeError(error: unknown): { status: 'FAILED' | 'AMBIGUOUS'; message: string } {
  // Failures before the send request (OAuth refresh, MIME composition) cannot
  // have delivered anything, so they are safe to retry automatically.
  if (error instanceof GmailDeliveryError && error.notSent) {
    return { status: 'FAILED', message: 'delivery_not_attempted' };
  }
  if (error instanceof GmailDeliveryError && error.status !== undefined && error.status < 500 && error.status !== 408) {
    return { status: 'FAILED', message: `provider_rejected_${error.status}` };
  }
  return { status: 'AMBIGUOUS', message: 'delivery_outcome_unknown' };
}

function awaitingConfirmation(kind: string, rows: DeliveryRow[]): boolean {
  return kind === 'confirmation' && rows.every((row) => row.status === 'PENDING' && row.messagePayload === null && row.subject === 'Registration confirmation' && row.body === '');
}

async function prepareBatch(
  prisma: PrismaClient,
  eventId: string,
  message: OutboundContent,
  kind: string,
  batchId: string,
  now: Date,
  senderUserId?: string,
  onlyRecipient?: Recipient,
): Promise<DeliveryRow[]> {
  const payload = storePayload(message);
  return prisma.$transaction(async (tx) => {
    const event = await lockMailEvent(tx, eventId);
    if (!event || isPastRetentionCutoff(event.eventDate, now)) return [];

    if (onlyRecipient) {
      const registrationIds = onlyRecipient.registrationIds.length
        ? onlyRecipient.registrationIds
        : onlyRecipient.registrationId ? [onlyRecipient.registrationId] : [];
      const registration = registrationIds.length ? await tx.registration.findFirst({
        where: {
          id: { in: registrationIds },
          eventId,
          ...(kind === 'payment-1h-admin-warning' ? {} : { parentEmail: { equals: onlyRecipient.email, mode: 'insensitive' } }),
          ...mailRegistrationEligibility(kind, now),
        },
      }) : null;
      if (!registration) return [];
    }
    const existing = await tx.emailLog.findMany({ where: { batchId }, orderBy: { to: 'asc' } });
    if (existing.length && kind !== 'reminder' && !awaitingConfirmation(kind, existing)) {
      const expected = existing.map((row) => ({
        eventId: row.eventId,
        registrationId: row.registrationId,
        registrationIds: Array.isArray(row.registrationIds) ? row.registrationIds.filter((id): id is string => typeof id === 'string') : [],
        associationId: row.associationId,
        siteCommunicationId: row.siteCommunicationId,
        senderUserId: row.senderUserId,
        batchId,
        to: row.to,
        subject: message.subject,
        body: message.text,
        messagePayload: payload,
        kind,
      }));
      return prepareDeliveryRows(tx, expected);
    }
    const awaitingConfirmationContent = existing.length > 0 && awaitingConfirmation(kind, existing);
    if (awaitingConfirmationContent) {
      await tx.emailLog.updateMany({
        where: { batchId, eventId, kind, status: 'PENDING', messagePayload: { equals: Prisma.DbNull } },
        data: { subject: message.subject, body: message.text, messagePayload: payload as Prisma.InputJsonObject },
      });
      return tx.emailLog.findMany({ where: { batchId }, orderBy: { to: 'asc' } });
    }

    let recipients: Recipient[];
    if (onlyRecipient) {
      recipients = [{ email: onlyRecipient.email.trim().toLowerCase(), registrationId: onlyRecipient.registrationId, registrationIds: onlyRecipient.registrationIds }];
    } else {
      const registrations = await tx.registration.findMany({
        where: { eventId, ...mailRegistrationEligibility(kind, now) },
        select: { id: true, parentEmail: true },
        orderBy: [{ parentEmail: 'asc' }, { id: 'asc' }],
      });
      const unique = new Map<string, string[]>();
      for (const registration of registrations) {
        const email = registration.parentEmail.trim().toLowerCase();
        if (email) unique.set(email, [...(unique.get(email) ?? []), registration.id]);
      }
      recipients = [...unique].map(([email, registrationIds]) => ({ email, registrationId: registrationIds[0] ?? null, registrationIds }));
    }

    if (kind === 'reminder' && existing.length) {
      for (const recipient of recipients) {
        await tx.emailLog.updateMany({
          where: { batchId, to: recipient.email },
          data: { registrationIds: recipient.registrationIds as Prisma.InputJsonArray },
        });
      }
    }
    return prepareDeliveryRows(tx, recipients.map(({ email, registrationId, registrationIds }) => ({
      eventId,
      registrationId,
      registrationIds,
      senderUserId: senderUserId ?? null,
      batchId,
      to: email,
      subject: message.subject,
      body: message.text,
      messagePayload: payload,
      kind,
    })), { allowAddRecipients: kind === 'reminder' });
  });
}

async function dispatchOne(
  deps: DeliveryDeps,
  row: DeliveryRow,
  now: Date,
  allowAmbiguous = false,
  maxAttempts?: number,
): Promise<'SENT' | 'SIMULATED' | 'FAILED' | 'AMBIGUOUS' | 'SKIPPED'> {
  const retryable: EmailDeliveryState[] = allowAmbiguous
    ? ['PENDING', 'FAILED', 'AMBIGUOUS']
    : ['PENDING', 'FAILED'];
  const claimed = await deps.prisma.$transaction(async (tx) => {
    const event = await lockMailEvent(tx, row.eventId);
    if (!event || isPastRetentionCutoff(event.eventDate, now)) return null;
    const current = await tx.emailLog.findFirst({
      where: {
        id: row.id,
        eventId: row.eventId,
        status: { in: retryable },
        ...(maxAttempts !== undefined ? { attempts: { lt: maxAttempts } } : {}),
      },
    });
    if (!current || !current.to || current.error === INTERRUPTED_SEND) return null;
    const referencedRegistrationIds = Array.isArray(current.registrationIds)
      ? current.registrationIds.filter((id): id is string => typeof id === 'string')
      : [];
    const eligibleRegistrationIds = referencedRegistrationIds.length
      ? referencedRegistrationIds
      : current.registrationId ? [current.registrationId] : [];
    const paymentKind = ['payment-24h', 'payment-1h', 'payment-1h-warning', 'payment-1h-admin-warning'].includes(current.kind);
    if (paymentKind && eligibleRegistrationIds.length > 0) {
      const warningKind = current.kind === 'payment-1h-warning' || current.kind === 'payment-1h-admin-warning';
      const eligibleCount = await tx.registration.count({
        where: {
          id: { in: eligibleRegistrationIds }, eventId: current.eventId, anonymizedAt: null,
          status: warningKind ? { in: ['PENDING', 'EXPIRED', 'FAILED'] } : 'PENDING',
          ageFlagged: false, parentEmailVerifiedAt: { not: null },
          ...(warningKind ? {} : { expiresAt: { gt: now } }),
        },
      });
      if (eligibleCount !== eligibleRegistrationIds.length) {
        await tx.emailLog.updateMany({
          where: { id: current.id, status: { in: retryable } },
          data: { status: 'FAILED', failedAt: now, error: 'payment_audience_changed' },
        });
        return null;
      }
    }
    const eligible = current.kind === 'association'
      ? current.associationId ? await tx.memberAssociation.findFirst({
          where: { id: current.associationId, active: true, primaryContactEmail: { equals: current.to, mode: 'insensitive' } },
          select: { id: true },
        }) : null
      : current.kind === 'email-change'
        ? eligibleRegistrationIds.length ? await tx.registration.findFirst({
            where: { id: { in: eligibleRegistrationIds }, anonymizedAt: null },
            select: { id: true },
          }) : null
        : eligibleRegistrationIds.length ? await tx.registration.findFirst({
            where: {
              id: { in: eligibleRegistrationIds },
              eventId: current.eventId,
              ...(current.kind === 'payment-1h-admin-warning' ? {} : { parentEmail: { equals: current.to, mode: 'insensitive' } }),
              ...mailRegistrationEligibility(current.kind, now),
            },
            select: { id: true },
          }) : null;
    if (!eligible) return null;
    const claim = await tx.emailLog.updateMany({
      where: { id: current.id, status: { in: retryable } },
      data: { status: 'SENDING', attempts: { increment: 1 }, lastAttemptAt: now, failedAt: null, error: null },
    });
    return claim.count === 1 ? current : null;
  });
  if (!claimed) return 'SKIPPED';
  const completion: Prisma.EmailLogWhereInput = {
    id: claimed.id, attempts: claimed.attempts + 1, lastAttemptAt: now,
    OR: [{ status: 'SENDING' }, { status: 'AMBIGUOUS', error: INTERRUPTED_SEND }],
  };

  let simulated = false;
  try {
    simulated = (await deps.mailer.send(restoreMessage(claimed))) === 'simulated';
  } catch (error) {
    const outcome = safeError(error);
    await deps.prisma.emailLog.updateMany({
      where: completion,
      data: { status: outcome.status, failedAt: now, error: outcome.message },
    });
    return outcome.status;
  }

  try {
    const markedSent = await deps.prisma.emailLog.updateMany({
      where: completion,
      data: { status: 'SENT', simulated, sentAt: simulated ? null : now, failedAt: null, error: null },
    });
    if (markedSent.count !== 1) {
      await deps.prisma.emailLog.updateMany({
        where: completion,
        data: { status: 'AMBIGUOUS', failedAt: now, error: 'provider_accepted_log_update_failed' },
      });
      return 'AMBIGUOUS';
    }
    return simulated ? 'SIMULATED' : 'SENT';
  } catch {
    try {
      await deps.prisma.emailLog.updateMany({
        where: completion,
        data: { status: 'AMBIGUOUS', failedAt: now, error: 'provider_accepted_log_update_failed' },
      });
    } catch {
      // A later stale-lease reconciliation marks an unresolved SENDING row ambiguous.
    }
    return 'AMBIGUOUS';
  }
}

export async function deliveryStatusesByBatch(
  prisma: PrismaClient,
  batchIds: string[],
): Promise<Map<string, EmailDeliveryState[]>> {
  if (!batchIds.length) return new Map();
  const rows = await prisma.emailLog.findMany({
    where: { batchId: { in: batchIds } },
    select: { batchId: true, status: true },
  });
  const grouped = new Map<string, EmailDeliveryState[]>();
  for (const row of rows) grouped.set(row.batchId, [...(grouped.get(row.batchId) ?? []), row.status]);
  return grouped;
}

export async function reconcileStaleDeliveries(prisma: PrismaClient, now: Date): Promise<number> {
  const result = await prisma.emailLog.updateMany({
    where: { status: 'SENDING', lastAttemptAt: { lt: new Date(now.getTime() - 10 * 60_000) } },
    data: { status: 'AMBIGUOUS', failedAt: now, error: INTERRUPTED_SEND },
  });
  return result.count;
}

async function expireSendingLease(prisma: PrismaClient, batchId: string, now: Date): Promise<void> {
  await prisma.emailLog.updateMany({
    where: { batchId, status: 'SENDING', lastAttemptAt: { lt: new Date(now.getTime() - 10 * 60_000) } },
    data: { status: 'AMBIGUOUS', failedAt: now, error: INTERRUPTED_SEND },
  });
}

export async function getDeliverySummary(prisma: PrismaClient, batchId: string): Promise<DeliverySummary> {
  const rows = await prisma.emailLog.findMany({ where: { batchId }, select: { id: true, status: true, simulated: true } });
  return {
    batchId,
    sent: rows.filter((row) => row.status === 'SENT' && !row.simulated).length,
    simulated: rows.filter((row) => row.status === 'SENT' && row.simulated).length,
    failed: rows.filter((row) => row.status === 'FAILED').length,
    ambiguous: rows.filter((row) => row.status === 'AMBIGUOUS').length,
    pending: rows.filter((row) => row.status === 'PENDING' || row.status === 'SENDING').length,
    deliveryIds: rows.map((row) => row.id),
    sentThisRun: 0,
    simulatedThisRun: 0,
    failedThisRun: 0,
    ambiguousThisRun: 0,
  };
}

async function dispatchBatch(
  deps: DeliveryDeps,
  rows: DeliveryRow[],
  now: Date,
  allowAmbiguous = false,
  maxAttempts?: number,
): Promise<Array<'SENT' | 'SIMULATED' | 'FAILED' | 'AMBIGUOUS' | 'SKIPPED'>> {
  // Bound both provider requests and transactions waiting on the per-event lock.
  const outcomes: Array<'SENT' | 'SIMULATED' | 'FAILED' | 'AMBIGUOUS' | 'SKIPPED'> = [];
  for (let start = 0; start < rows.length; start += 5) {
    outcomes.push(...await Promise.all(rows.slice(start, start + 5).map((row) => dispatchOne(deps, row, now, allowAmbiguous, maxAttempts))));
  }
  return outcomes;
}

function runCounts(results: Array<'SENT' | 'SIMULATED' | 'FAILED' | 'AMBIGUOUS' | 'SKIPPED'>) {
  return {
    sentThisRun: results.filter((result) => result === 'SENT').length,
    simulatedThisRun: results.filter((result) => result === 'SIMULATED').length,
    failedThisRun: results.filter((result) => result === 'FAILED').length,
    ambiguousThisRun: results.filter((result) => result === 'AMBIGUOUS').length,
  };
}

async function sendBatch(
  deps: DeliveryDeps,
  eventId: string,
  recipient: Recipient | undefined,
  message: OutboundContent,
  now: Date,
  kind: string,
  options: DeliveryOptions,
): Promise<DeliverySummary> {
  const batchId = options.batchId ?? randomUUID();
  await expireSendingLease(deps.prisma, batchId, now);
  const rows = await prepareBatch(deps.prisma, eventId, message, kind, batchId, now, options.senderUserId, recipient);
  const outcomes = await dispatchBatch(deps, rows, now, false, options.maxAttempts);
  return { ...await getDeliverySummary(deps.prisma, batchId), ...runCounts(outcomes) };
}

export async function dispatchSelectedRows(
  deps: DeliveryDeps,
  rows: DeliveryRow[],
  now: Date,
): Promise<DeliverySummary> {
  const batchId = rows[0]?.batchId ?? '';
  const outcomes = await dispatchBatch(deps, rows, now);
  return { ...await getDeliverySummary(deps.prisma, batchId), ...runCounts(outcomes) };
}

export async function deliverEventMessage(
  deps: DeliveryDeps,
  eventId: string,
  message: OutboundContent,
  now: Date,
  options: DeliveryOptions = {},
): Promise<DeliverySummary> {
  return sendBatch(deps, eventId, undefined, message, now, options.kind ?? 'message', options);
}

export async function sendEmailToRecipient(
  deps: DeliveryDeps,
  delivery: { eventId: string; registrationId: string; to: string; kind: string; batchId: string; senderUserId?: string },
  message: OutboundContent,
  now: Date,
): Promise<DeliverySummary> {
  return sendBatch(
    deps,
    delivery.eventId,
    { email: delivery.to, registrationId: delivery.registrationId, registrationIds: [delivery.registrationId] },
    message,
    now,
    delivery.kind,
    { batchId: delivery.batchId, senderUserId: delivery.senderUserId },
  );
}

export async function sendEmailToRegistrationGroup(
  deps: DeliveryDeps,
  delivery: { eventId: string; registrationIds: string[]; to: string; kind: string; batchId: string },
  message: OutboundContent,
  now: Date,
): Promise<DeliverySummary> {
  const registrationId = delivery.registrationIds[0];
  if (!registrationId) return getDeliverySummary(deps.prisma, delivery.batchId);
  return sendBatch(
    deps,
    delivery.eventId,
    { email: delivery.to, registrationId, registrationIds: delivery.registrationIds },
    message,
    now,
    delivery.kind,
    { batchId: delivery.batchId, maxAttempts: AUTOMATIC_RETRY_LIMIT },
  );
}

export async function retryFailedDeliveries(
  deps: DeliveryDeps,
  eventId: string,
  batchId: string,
  deliveryIds: string[],
  now: Date,
  options: { includeAmbiguous?: boolean; maxAttempts?: number } = {},
): Promise<DeliverySummary> {
  await expireSendingLease(deps.prisma, batchId, now);
  const rows = await deps.prisma.emailLog.findMany({
    where: {
      eventId,
      batchId,
      id: { in: deliveryIds },
      status: { in: options.includeAmbiguous ? ['PENDING', 'FAILED', 'AMBIGUOUS'] : ['PENDING', 'FAILED'] },
    },
  });
  const outcomes = rows.length
    ? await dispatchBatch(deps, rows, now, options.includeAmbiguous ?? false, options.maxAttempts)
    : [];
  return { ...await getDeliverySummary(deps.prisma, batchId), ...runCounts(outcomes) };
}
