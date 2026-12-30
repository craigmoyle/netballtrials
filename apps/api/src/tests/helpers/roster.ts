import { prisma } from '../../db';
import { removeFromRoster } from '../../roster/service';

/** Removes a player the way an Admin does. */
export async function withdrawPlayer(eventId: string, registrationId: string) {
  const email = 'withdrawals@example.test';
  const admin = await prisma.staffUser.upsert({ where: { email }, create: { email }, update: {} });
  return removeFromRoster(prisma, eventId, registrationId, { reason: 'Late withdrawal', note: null }, admin.id);
}
