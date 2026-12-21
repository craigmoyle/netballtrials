import { Prisma, type ScheduledMessage } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ScheduledMessageDTO } from '@netball-trials/types';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { requireAdmin } from '../auth/guard';
import { melbourneLocalDateTimeToUtc } from '../time/melbourne';
import { EmailBatchConflictError, getDeliverySummary, reconcileStaleDeliveries, retryFailedDeliveries } from './service';
import {
  CommunicationRecipientsChangedError, getScheduledMessages, listCommunicationRecipients, previewSelectedRecipients, sendSelectedCommunication,
  type CommunicationAudience, type SelectedCommunication,
} from './communications';
import { unsupportedTemplateFields } from './template-renderer';
import { sendConfirmation } from '../registrations/confirmation';
import { isUniqueViolation } from '../errors';

const audience = z.enum(['participants', 'associations']);
// Event communications reach participants only; association contacts are messaged from /admin/communications.
const eventAudience = z.literal('participants');
const selectedSchema = z.object({ audience: eventAudience, recipientIds: z.array(z.string().min(1)).max(500) });
const previewedRecipientSchema = z.object({ id: z.string().min(1), email: z.email() }).strict();
const messageFields = {
  previewedRecipients: z.array(previewedRecipientSchema).min(1).max(500).optional(),
  audience: eventAudience,
  recipientIds: z.array(z.string().min(1)).max(500),
  subject: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(5000),
};
const messageSchema = z.object({ ...messageFields, previewedRecipients: z.array(previewedRecipientSchema).min(1).max(500), batchId: z.uuid() });
const scheduleFields = { ...messageFields, scheduledLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/) };
const scheduleSchema = z.object({ ...scheduleFields, batchId: z.uuid() });
const scheduleEditSchema = z.object({ ...scheduleFields, expectedUpdatedAt: z.string().datetime() });
const templateSchema = z.object({
  name: z.string().trim().min(1).max(100), audience, subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(5000),
});
const retrySchema = z.object({ deliveryIds: z.array(z.string().min(1)).min(1).max(500), includeAmbiguous: z.boolean().default(false) });

function selected(data: { audience: CommunicationAudience; recipientIds: string[] }): SelectedCommunication {
  return { audience: data.audience, recipientIds: data.recipientIds };
}

function previewMatches(
  current: Array<{ id: string; email: string }>,
  expected?: Array<{ id: string; email: string }>,
): boolean {
  if (!expected) return true;
  const serialize = (rows: Array<{ id: string; email: string }>) => rows
    .map((row) => `${row.id}\0${row.email.trim().toLowerCase()}`)
    .sort();
  return JSON.stringify(serialize(current)) === JSON.stringify(serialize(expected));
}

function scheduledMessageDto(row: ScheduledMessage): ScheduledMessageDTO {
  return {
    id: row.id, eventId: row.eventId, audience: row.audience as CommunicationAudience,
    recipientIds: row.recipientIds as string[], batchId: row.batchId, subject: row.subject, body: row.body,
    attachmentName: (row.policyAttachment as { fileName?: string } | null)?.fileName ?? null,
    scheduledAt: row.scheduledAt.toISOString(), status: row.status, attempts: row.attempts, error: row.error,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function matchesScheduledInput(
  row: ScheduledMessage,
  input: { eventId: string; audience: CommunicationAudience; recipientIds: string[]; subject: string; text: string; scheduledAt: Date },
): boolean {
  const storedIds = [...new Set(row.recipientIds as string[])].sort();
  const requestedIds = [...new Set(input.recipientIds)].sort();
  return row.eventId === input.eventId && row.audience === input.audience &&
    JSON.stringify(storedIds) === JSON.stringify(requestedIds) && row.subject === input.subject &&
    row.body === input.text && row.scheduledAt.getTime() === input.scheduledAt.getTime();
}

export function registerCommunicationRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get('/api/admin/communications/templates', { preHandler: requireAdmin(deps) }, async () => {
    const templates = await deps.prisma.emailTemplate.findMany({ orderBy: [{ audience: 'asc' }, { name: 'asc' }] });
    return templates.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() }));
  });

  app.post('/api/admin/communications/templates', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = templateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const unsupported = unsupportedTemplateFields(parsed.data.audience, parsed.data.subject, parsed.data.body);
    if (unsupported.length) return reply.code(400).send({ error: 'unsupported_template_fields', fields: unsupported });
    try {
      const created = await deps.prisma.emailTemplate.create({ data: parsed.data });
      return reply.code(201).send({ ...created, createdAt: created.createdAt.toISOString(), updatedAt: created.updatedAt.toISOString() });
    } catch (error) {
      if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002') return reply.code(409).send({ error: 'template_name_exists' });
      throw error;
    }
  });

  app.put('/api/admin/communications/templates/:templateId', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = templateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const unsupported = unsupportedTemplateFields(parsed.data.audience, parsed.data.subject, parsed.data.body);
    if (unsupported.length) return reply.code(400).send({ error: 'unsupported_template_fields', fields: unsupported });
    const { templateId } = req.params as { templateId: string };
    try {
      const updated = await deps.prisma.emailTemplate.update({ where: { id: templateId }, data: parsed.data });
      return { ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() };
    } catch (error) {
      if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002') return reply.code(409).send({ error: 'template_name_exists' });
      if (typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2025') return reply.code(404).send({ error: 'not_found' });
      throw error;
    }
  });

  app.delete('/api/admin/communications/templates/:templateId', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { templateId } = req.params as { templateId: string };
    const result = await deps.prisma.emailTemplate.deleteMany({ where: { id: templateId } });
    return result.count ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' });
  });

  app.get('/api/admin/events/:id/communications/recipients', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const result = await listCommunicationRecipients(deps.prisma, id);
    if (!result) return reply.code(404).send({ error: 'not_found' });
    return result;
  });

  app.post('/api/admin/events/:id/communications/preview', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = selectedSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const { id } = req.params as { id: string };
    const recipients = await previewSelectedRecipients(deps.prisma, id, selected(parsed.data));
    if (!recipients) return reply.code(404).send({ error: 'not_found' });
    return { count: new Set(recipients.map((recipient) => recipient.email.trim().toLowerCase())).size, recipients };
  });

  app.post('/api/admin/events/:id/communications/send', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = messageSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const unsupported = unsupportedTemplateFields(parsed.data.audience, parsed.data.subject, parsed.data.text);
    if (unsupported.length) return reply.code(400).send({ error: 'unsupported_template_fields', fields: unsupported });
    const { id } = req.params as { id: string };
    const selectedRecipients = selected(parsed.data);
    const preview = await previewSelectedRecipients(deps.prisma, id, selectedRecipients);
    if (!preview) return reply.code(404).send({ error: 'not_found' });
    if (preview.length === 0) return reply.code(422).send({ error: 'no_eligible_recipients' });
    if (!previewMatches(preview, parsed.data.previewedRecipients)) return reply.code(409).send({ error: 'recipients_changed' });
    try {
      const summary = await sendSelectedCommunication(
        { prisma: deps.prisma, mailer: deps.mailer }, id, selectedRecipients,
        { subject: parsed.data.subject, text: parsed.data.text }, new Date(),
        { batchId: parsed.data.batchId, senderUserId: req.adminUserId, previewedRecipients: parsed.data.previewedRecipients },
      );
      if (summary.sentThisRun + summary.simulatedThisRun + summary.failedThisRun + summary.ambiguousThisRun > 0) {
        await deps.prisma.auditEvent.create({ data: {
          eventId: id, actorType: 'ADMIN', actorUserId: req.adminUserId, action: 'COMMUNICATION_SENT',
          entityType: 'EmailBatch', entityId: parsed.data.batchId, reason: 'Manual communication sent after recipient review',
          afterState: { sent: summary.sent, failed: summary.failed, ambiguous: summary.ambiguous, pending: summary.pending },
        } });
      }
      return summary;
    } catch (error) {
      if (error instanceof CommunicationRecipientsChangedError) return reply.code(409).send({ error: 'recipients_changed' });
      if (error instanceof EmailBatchConflictError) return reply.code(409).send({ error: 'idempotency_conflict' });
      throw error;
    }
  });

  app.post('/api/admin/events/:id/communications/schedule', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = scheduleSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const unsupported = unsupportedTemplateFields(parsed.data.audience, parsed.data.subject, parsed.data.text);
    if (unsupported.length) return reply.code(400).send({ error: 'unsupported_template_fields', fields: unsupported });
    const { id } = req.params as { id: string };
    let scheduledAt: Date;
    try { scheduledAt = melbourneLocalDateTimeToUtc(parsed.data.scheduledLocal); }
    catch { return reply.code(400).send({ error: 'invalid_schedule_time' }); }
    const batchId = parsed.data.batchId;
    const input = {
      eventId: id, audience: parsed.data.audience, recipientIds: parsed.data.recipientIds,
      subject: parsed.data.subject, text: parsed.data.text, scheduledAt,
    };
    const existing = parsed.data.batchId
      ? await deps.prisma.scheduledMessage.findUnique({ where: { batchId } })
      : null;
    if (existing) {
      if (!matchesScheduledInput(existing, input)) return reply.code(409).send({ error: 'idempotency_conflict' });
      return reply.code(200).send(scheduledMessageDto(existing));
    }
    if (scheduledAt.getTime() < Date.now() + 60_000) return reply.code(400).send({ error: 'schedule_must_be_in_future' });
    const selectedRecipients = selected(parsed.data);
    const preview = await previewSelectedRecipients(deps.prisma, id, selectedRecipients);
    if (!preview) return reply.code(404).send({ error: 'not_found' });
    if (preview.length === 0) return reply.code(422).send({ error: 'no_eligible_recipients' });
    if (!previewMatches(preview, parsed.data.previewedRecipients)) return reply.code(409).send({ error: 'recipients_changed' });
    const policyDocument = await deps.prisma.eventPolicyDocument.findUnique({ where: { eventId: id }, select: { fileName: true, bytes: true } });
    const policyAttachment = policyDocument ? { fileName: policyDocument.fileName, contentBase64: Buffer.from(policyDocument.bytes).toString('base64') } : undefined;
    let row: ScheduledMessage;
    try {
      row = await deps.prisma.scheduledMessage.create({
        data: {
          eventId: id, senderUserId: req.adminUserId, audience: parsed.data.audience,
          recipientIds: [...new Set(parsed.data.recipientIds)], batchId,
          subject: parsed.data.subject, body: parsed.data.text, scheduledAt,
          ...(policyAttachment ? { policyAttachment } : {}),
        },
      });
    } catch (error) {
      if (!isUniqueViolation(error) || !parsed.data.batchId) throw error;
      const duplicate = await deps.prisma.scheduledMessage.findUnique({ where: { batchId } });
      if (!duplicate) throw error;
      if (!matchesScheduledInput(duplicate, input)) return reply.code(409).send({ error: 'idempotency_conflict' });
      return reply.code(200).send(scheduledMessageDto(duplicate));
    }
    return reply.code(201).send(scheduledMessageDto(row));
  });

  app.put('/api/admin/events/:id/communications/scheduled/:scheduleId', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = scheduleEditSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const unsupported = unsupportedTemplateFields(parsed.data.audience, parsed.data.subject, parsed.data.text);
    if (unsupported.length) return reply.code(400).send({ error: 'unsupported_template_fields', fields: unsupported });
    const { id, scheduleId } = req.params as { id: string; scheduleId: string };
    let scheduledAt: Date;
    try { scheduledAt = melbourneLocalDateTimeToUtc(parsed.data.scheduledLocal); }
    catch { return reply.code(400).send({ error: 'invalid_schedule_time' }); }
    const now = new Date();
    if (scheduledAt.getTime() < now.getTime() + 60_000) return reply.code(400).send({ error: 'schedule_must_be_in_future' });
    const current = await deps.prisma.scheduledMessage.findUnique({ where: { id: scheduleId }, select: { eventId: true, status: true, updatedAt: true } });
    if (!current || current.eventId !== id) return reply.code(404).send({ error: 'not_found' });
    if (current.status !== 'SCHEDULED') return reply.code(409).send({ error: 'schedule_not_editable' });
    if (current.updatedAt.toISOString() !== parsed.data.expectedUpdatedAt) return reply.code(409).send({ error: 'schedule_changed' });
    const preview = await previewSelectedRecipients(deps.prisma, id, selected(parsed.data));
    if (!preview) return reply.code(404).send({ error: 'not_found' });
    if (preview.length === 0) return reply.code(422).send({ error: 'no_eligible_recipients' });
    if (!previewMatches(preview, parsed.data.previewedRecipients)) return reply.code(409).send({ error: 'recipients_changed' });
    const policyDocument = await deps.prisma.eventPolicyDocument.findUnique({ where: { eventId: id }, select: { fileName: true, bytes: true } });
    const policyAttachment = policyDocument ? { fileName: policyDocument.fileName, contentBase64: Buffer.from(policyDocument.bytes).toString('base64') } : null;
    const updated = await deps.prisma.scheduledMessage.updateMany({
      where: { id: scheduleId, eventId: id, status: 'SCHEDULED', updatedAt: new Date(parsed.data.expectedUpdatedAt) },
      data: {
        audience: parsed.data.audience,
        recipientIds: [...new Set(parsed.data.recipientIds)],
        subject: parsed.data.subject,
        body: parsed.data.text,
        scheduledAt,
        policyAttachment: policyAttachment ?? Prisma.DbNull,
        error: null,
      },
    });
    if (updated.count !== 1) return reply.code(409).send({ error: 'schedule_not_editable' });
    const row = await deps.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: scheduleId } });
    return scheduledMessageDto(row);
  });

  app.get('/api/admin/events/:id/communications/scheduled', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = await deps.prisma.event.findUnique({ where: { id }, select: { id: true } });
    if (!event) return reply.code(404).send({ error: 'not_found' });
    return getScheduledMessages(deps.prisma, id);
  });

  app.post('/api/admin/events/:id/communications/scheduled/:scheduleId/cancel', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { id, scheduleId } = req.params as { id: string; scheduleId: string };
    const updated = await deps.prisma.scheduledMessage.updateMany({
      where: { id: scheduleId, eventId: id, status: 'SCHEDULED', scheduledAt: { gt: new Date() } },
      data: { status: 'CANCELLED' },
    });
    if (!updated.count) return reply.code(409).send({ error: 'schedule_not_cancellable' });
    return { status: 'CANCELLED' };
  });

  app.post('/api/admin/events/:id/communications/:batchId/retry', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = retrySchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const { id, batchId } = req.params as { id: string; batchId: string };
    const now = new Date();
    const placeholders = await deps.prisma.emailLog.findMany({
      where: {
        eventId: id, batchId, id: { in: parsed.data.deliveryIds }, kind: 'confirmation', status: 'PENDING',
        messagePayload: { equals: Prisma.DbNull },
      },
      include: { registration: { include: { event: true } } },
    });
    for (const delivery of placeholders) {
      if (!delivery.registration?.qrToken) continue;
      await sendConfirmation(
        { prisma: deps.prisma, mailer: deps.mailer },
        delivery.registration,
        delivery.registration.event,
        `${deps.env.WEB_ORIGIN}/ticket/${delivery.registration.qrToken}`,
        { batchId },
      );
    }
    const placeholderIds = new Set(placeholders.map((delivery) => delivery.id));
    const retryIds = parsed.data.deliveryIds.filter((deliveryId) => !placeholderIds.has(deliveryId));
    if (retryIds.length) {
      const before = await deps.prisma.emailLog.findMany({
        where: { eventId: id, batchId, id: { in: retryIds } }, select: { id: true, status: true, attempts: true },
      });
      const retry = await retryFailedDeliveries(
        { prisma: deps.prisma, mailer: deps.mailer }, id, batchId, retryIds, now,
        { includeAmbiguous: parsed.data.includeAmbiguous },
      );
      if (retry.sentThisRun + retry.simulatedThisRun + retry.failedThisRun + retry.ambiguousThisRun > 0) {
        await deps.prisma.auditEvent.create({ data: {
          eventId: id, actorType: 'ADMIN', actorUserId: req.adminUserId,
          action: parsed.data.includeAmbiguous ? 'AMBIGUOUS_DELIVERY_RETRY' : 'DELIVERY_RETRY',
          entityType: 'EmailBatch', entityId: batchId,
          reason: parsed.data.includeAmbiguous ? 'Admin accepted duplicate-send risk for ambiguous outcomes' : 'Failed delivery retry requested',
          beforeState: before, afterState: { deliveryIds: retry.deliveryIds, sent: retry.sent, failed: retry.failed, ambiguous: retry.ambiguous },
          createdAt: now,
        } });
      }
    }
    const summary = await getDeliverySummary(deps.prisma, batchId);
    if (summary.sent + summary.simulated > 0 && summary.failed === 0 && summary.ambiguous === 0 && summary.pending === 0) {
      await deps.prisma.scheduledMessage.updateMany({
        where: { eventId: id, batchId, status: 'FAILED' },
        data: { status: 'COMPLETED', completedAt: now, error: null },
      });
    }
    return summary;
  });

  app.get('/api/admin/events/:id/communications/deliveries', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = await deps.prisma.event.findUnique({ where: { id }, select: { id: true } });
    if (!event) return reply.code(404).send({ error: 'not_found' });
    await reconcileStaleDeliveries(deps.prisma, new Date());
    const rows = await deps.prisma.emailLog.findMany({ where: { eventId: id, siteCommunicationId: null }, orderBy: { createdAt: 'desc' } });
    return rows.map((row) => ({
      id: row.id, registrationId: row.registrationId, associationId: row.associationId,
      senderUserId: row.senderUserId, batchId: row.batchId, to: row.to, subject: row.subject,
      body: row.body, kind: row.kind, status: row.status, simulated: row.simulated, attempts: row.attempts,
      createdAt: row.createdAt.toISOString(), lastAttemptAt: row.lastAttemptAt?.toISOString() ?? null,
      sentAt: row.sentAt?.toISOString() ?? null, failedAt: row.failedAt?.toISOString() ?? null, error: row.error,
    }));
  });
}
