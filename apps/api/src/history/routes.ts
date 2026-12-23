import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { requireAdmin } from '../auth/guard';
import { isCalendarDate } from '../validation/date';
import { searchPlayerHistory } from './service';

const searchSchema = z.object({
  playerName: z.string().trim().min(2).max(160),
  dateOfBirth: z.string().refine(isCalendarDate, 'must be a real YYYY-MM-DD date'),
});

export function registerPlayerHistoryRoutes(app: FastifyInstance, deps: AppDeps): void {
  // A search, sent as POST so that a child's name and date of birth stay out of URLs, which proxies log.
  app.post('/api/admin/player-history', { preHandler: requireAdmin(deps) }, async (request, reply) => {
    const parsed = searchSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'validation_failed' });
    const matches = await searchPlayerHistory(deps.prisma, parsed.data.playerName, parsed.data.dateOfBirth, new Date());
    return { entries: matches.slice(0, 50).reverse(), truncated: matches.length > 50 };
  });
}
