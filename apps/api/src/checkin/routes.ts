import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { requireAdmin } from '../auth/guard';
import { isGuessablePin, isValidPinFormat } from './pin';
import { rateLimitClientKey } from '../security/rate-limit';
import { requestNow } from '../http-time';
import {
  CheckInClosedError,
  CheckInUnavailableError,
  CheckInSessionRevokedError,
  PinInvalidError,
  PinLockedError,
  closeCheckIn,
  getCheckInSummary,
  lookupRegistrations,
  manualCheckIn,
  checkInByToken,
  openCheckInSession,
  openAdminCheckInSession,
  resolveCheckInEvent,
  reopenCheckIn,
  setCheckInPin,
  undoCheckIn,
  endCheckInSession,
} from './service';

const pinSchema = z.object({ pin: z.string() });

function labelFrom(request: FastifyRequest): string {
  const raw = request.headers['x-checkin-label'];
  const label = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40).trim() : '';
  return label || 'Volunteer';
}

export function registerCheckInRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get('/api/admin/events/:id/check-in-settings', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = await deps.prisma.event.findUnique({
      where: { id },
      select: { checkInPinHash: true, checkInClosedAt: true },
    });
    if (!event) return reply.code(404).send({ error: 'not_found' });
    return {
      pinConfigured: event.checkInPinHash !== null,
      checkInClosedAt: event.checkInClosedAt?.toISOString() ?? null,
    };
  });

  app.put('/api/admin/events/:id/check-in-pin', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = pinSchema.safeParse(req.body ?? {});
    if (!parsed.success || !isValidPinFormat(parsed.data.pin)) {
      return reply.code(400).send({ error: 'validation_failed' });
    }
    if (isGuessablePin(parsed.data.pin)) return reply.code(400).send({ error: 'pin_too_simple' });

    const { id } = req.params as { id: string };
    const ok = await setCheckInPin(deps.prisma, id, parsed.data.pin, new Date(), req.adminUserId);
    if (!ok) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return reply.code(204).send();
  });

  app.delete('/api/admin/events/:id/check-in-pin', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = await setCheckInPin(deps.prisma, id, null, new Date(), req.adminUserId);
    if (!ok) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return reply.code(204).send();
  });

  app.post('/api/admin/events/:id/check-in/close', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = await closeCheckIn(deps.prisma, id, requestNow(req), req.adminUserId);
    if (!ok) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return reply.code(204).send();
  });

  app.post('/api/admin/events/:id/check-in/reopen', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const parsed = z.object({ confirmReopen: z.literal(true) }).strict().safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const { id } = req.params as { id: string };
    const ok = await reopenCheckIn(deps.prisma, id, requestNow(req), req.adminUserId!);
    if (!ok) return reply.code(404).send({ error: 'not_found' });
    return reply.code(204).send();
  });

  app.post('/api/admin/events/:id/check-in/session', { preHandler: requireAdmin(deps) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const now = requestNow(req);
    try {
      const session = await openAdminCheckInSession(deps.prisma, id, req.adminSessionId!, now);
      reply.setCookie('nt_checkin', session.token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: deps.env.SESSION_COOKIE_SECURE,
        maxAge: Math.max(60, Math.floor((session.expiresAt.getTime() - now.getTime()) / 1000)),
      });
      return reply.code(200).send({ eventName: session.eventName });
    } catch (error) {
      if (error instanceof CheckInClosedError) return reply.code(409).send({ error: 'check_in_closed' });
      if (error instanceof CheckInUnavailableError) return reply.code(404).send({ error: 'not_found' });
      if (error instanceof CheckInSessionRevokedError) return reply.code(401).send({ error: 'unauthorized' });
      throw error;
    }
  });

  app.post('/api/check-in/session', async (req, reply) => {
    const parsed = z
      .object({ eventId: z.string().min(1), pin: z.string() })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation_failed' });
    }

    const now = requestNow(req);
    const clientKey = rateLimitClientKey(req.ip);

    try {
      const session = await openCheckInSession(
        { prisma: deps.prisma, log: req.log },
        { ...parsed.data, clientKey, reqId: req.id },
        now,
      );

      reply.setCookie('nt_checkin', session.token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: deps.env.SESSION_COOKIE_SECURE,
        maxAge: Math.max(60, Math.floor((session.expiresAt.getTime() - now.getTime()) / 1000)),
      });

      return reply.code(200).send({ eventName: session.eventName });
    } catch (err) {
      if (err instanceof PinInvalidError) {
        return reply.code(401).send({ error: 'pin_invalid' });
      }
      if (err instanceof PinLockedError) {
        return reply.code(429).send({ error: 'pin_locked' });
      }
      if (err instanceof CheckInClosedError) {
        return reply.code(409).send({ error: 'check_in_closed' });
      }
      if (err instanceof CheckInUnavailableError) {
        return reply.code(404).send({ error: 'not_found' });
      }
      throw err;
    }
  });

  app.get('/api/check-in/session', async (req, reply) => {
    const token = req.cookies?.nt_checkin;
    if (!token) {
      return reply.code(401).send({ error: 'unauthorized' });
    }

    const summary = await getCheckInSummary(deps.prisma, token, requestNow(req));
    if (!summary) {
      return reply.code(401).send({ error: 'unauthorized' });
    }

    return summary;
  });

  app.delete('/api/check-in/session', async (req, reply) => {
    const token = req.cookies?.nt_checkin;
    if (token) await endCheckInSession(deps.prisma, token);
    reply.clearCookie('nt_checkin', { path: '/' });
    return reply.code(204).send();
  });

  // POST so that a child's name is not written into URLs, which proxies log.
  app.post('/api/check-in/lookup', async (req, reply) => {
    const eventId = await resolveCheckInEvent(deps.prisma, req.cookies?.nt_checkin, requestNow(req));
    if (!eventId) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const query = String((req.body as { q?: unknown } | null)?.q ?? '').trim();
    // Too short to identify anyone, and it would list the event's first players.
    if (query.length < 2) return [];
    return lookupRegistrations(deps.prisma, eventId, query);
  });

  app.post('/api/check-in/scan', async (req, reply) => {
    const eventId = await resolveCheckInEvent(deps.prisma, req.cookies?.nt_checkin, requestNow(req));
    if (!eventId) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const parsed = z.object({ token: z.string().min(10) }).safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation_failed' });
    }
    const result = await checkInByToken(
      deps.prisma, eventId, parsed.data.token, labelFrom(req), requestNow(req), req.cookies!.nt_checkin!,
    );
    if (!result) return reply.code(401).send({ error: 'unauthorized' });
    return result;
  });

  app.post('/api/check-in/registrations/:id', async (req, reply) => {
    const eventId = await resolveCheckInEvent(deps.prisma, req.cookies?.nt_checkin, requestNow(req));
    if (!eventId) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const { id } = req.params as { id: string };
    const result = await manualCheckIn(
      deps.prisma, eventId, id, labelFrom(req), requestNow(req), req.cookies!.nt_checkin!,
    );
    if (!result) return reply.code(401).send({ error: 'unauthorized' });
    return result;
  });

  app.post('/api/check-in/registrations/:id/undo', async (req, reply) => {
    const eventId = await resolveCheckInEvent(deps.prisma, req.cookies?.nt_checkin, requestNow(req));
    if (!eventId) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const { id } = req.params as { id: string };
    const undone = await undoCheckIn(deps.prisma, eventId, id, req.cookies!.nt_checkin!, requestNow(req));
    if (undone === null) return reply.code(401).send({ error: 'unauthorized' });
    if (!undone) return reply.code(404).send({ error: 'not_found' });
    return reply.code(204).send();
  });
}
