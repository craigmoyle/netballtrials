import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { requireAdmin } from '../auth/guard';

export function registerAuditRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get('/api/admin/audit-log', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = z.object({ eventId: z.string().min(1).optional(), before: z.string().min(1).optional(), limit: z.coerce.number().int().min(1).max(500).default(250) }).strict().safeParse(req.query ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const events = await deps.prisma.event.findMany({ select: { id: true, name: true }, orderBy: [{ competitionYear: 'desc' }, { eventDate: 'desc' }, { name: 'asc' }] });
    const eventNames = new Map(events.map((event) => [event.id, event.name]));
    const page = await deps.prisma.auditEvent.findMany({
      where: parsed.data.eventId ? { eventId: parsed.data.eventId } : undefined,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: parsed.data.limit + 1,
      ...(parsed.data.before ? { cursor: { id: parsed.data.before }, skip: 1 } : {}),
      omit: { beforeState: true, afterState: true, metadata: true },
    });
    const records = page.slice(0, parsed.data.limit);
    // actorEmailSnapshot is rarely written, so fall back to the staff account's current email.
    const actorIds = [...new Set(records.map((record) => record.actorUserId).filter((id): id is string => Boolean(id)))];
    const staff = actorIds.length ? await deps.prisma.staffUser.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true } }) : [];
    const staffEmails = new Map(staff.map((user) => [user.id, user.email]));
    return {
      events,
      hasMore: page.length > records.length,
      records: records.map((record) => ({
        id: record.id,
        eventId: record.eventId,
        eventName: record.eventId ? eventNames.get(record.eventId) ?? 'Former event' : 'Club administration',
        registrationId: record.registrationId,
        actorType: record.actorType,
        actorUserId: record.actorUserId,
        actorEmail: record.actorEmailSnapshot ?? (record.actorUserId ? staffEmails.get(record.actorUserId) ?? null : null),
        action: record.action,
        entityType: record.entityType,
        entityId: record.entityId,
        reason: record.reason,
        beforeState: null,
        afterState: null,
        metadata: null,
        createdAt: record.createdAt.toISOString(),
      })),
    };
  });
}
