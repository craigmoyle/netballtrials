import { createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';
import { rateLimitClientKey, reserveRateLimit } from './rate-limit';

type SecurityEvent = {
  reason: 'invalid_login_token' | 'wrong_pin' | 'pin_client_lockout' | 'pin_event_lockout';
  clientKey: string;
  eventId: string | null;
  reqId: string | null;
};

/** Allowlisted fields only; never log a credential, address, body or error. */
export async function logSecurityEvent(
  deps: { prisma: PrismaClient; log?: Pick<FastifyBaseLogger, 'warn'> },
  event: SecurityEvent,
  now: Date,
  lockout?: { key: string; limit: number; windowMs: number },
): Promise<void> {
  if (!deps.log) return;
  const clientKey = createHash('sha256').update(rateLimitClientKey(event.clientKey)).digest('hex');
  try {
    if (lockout) {
      // Claim the source bucket's window atomically, not once per request or worker.
      const claimed = await deps.prisma.$queryRaw<{ key: string }[]>(Prisma.sql`
        INSERT INTO "RequestRateLimitBucket" ("key", "windowStartedAt", "hits", "updatedAt")
        SELECT ${`${lockout.key}:lock-log`}, "windowStartedAt", 1, ${now}
        FROM "RequestRateLimitBucket"
        WHERE "key" = ${lockout.key} AND "hits" >= ${lockout.limit}
          AND "windowStartedAt" > ${new Date(now.getTime() - lockout.windowMs)}
        ON CONFLICT ("key") DO UPDATE SET
          "windowStartedAt" = EXCLUDED."windowStartedAt", "hits" = 1, "updatedAt" = EXCLUDED."updatedAt"
        WHERE "RequestRateLimitBucket"."windowStartedAt" < EXCLUDED."windowStartedAt"
        RETURNING "key"
      `);
      if (!claimed.length) return;
    } else {
      const key = createHash('sha256').update(`security-log:${event.reason}:${clientKey}`).digest('hex');
      if (!await reserveRateLimit(deps.prisma, key, now, 5, 60_000)) return;
    }
    deps.log.warn({ securityEvent: true, reason: event.reason, clientKey, eventId: event.eventId, reqId: event.reqId }, 'security_event');
  } catch {
    // Telemetry must not change an authentication decision or expose a database error.
  }
}
