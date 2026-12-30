import type { PrismaClient, Position } from '@prisma/client';
import { measureOpponentVariety, type PlayerHistoryEntryDTO } from '@netball-trials/types';
import { normalizePlayerName } from '../registrations/eligibility';
import { earliestRetainedEventDate } from '../retention/service';

type HistorySlot = { round: number; court: number; position: Position; team: number; registrationId: string };

export async function searchPlayerHistory(
  prisma: PrismaClient,
  playerName: string,
  dateOfBirth: string,
  now = new Date(),
): Promise<PlayerHistoryEntryDTO[]> {
  const normalized = normalizePlayerName(playerName, '');
  const registrations = await prisma.registration.findMany({
    where: {
      playerNameNormalized: normalized,
      dateOfBirth: new Date(`${dateOfBirth}T00:00:00.000Z`),
      anonymizedAt: null,
      event: { is: { eventDate: { gte: earliestRetainedEventDate(now) } } },
    },
    orderBy: [{ event: { eventDate: 'desc' } }, { createdAt: 'desc' }],
    take: 51,
    select: {
      id: true,
      playerFirstName: true,
      playerLastName: true,
      memberAssociation: true,
      rank1Position: true,
      rank2Position: true,
      rank3Position: true,
      status: true,
      checkedInAt: true,
      bibNumber: true,
      ageFlagged: true,
      event: {
        select: {
          id: true,
          name: true,
          eventDate: true,
          competitionYear: true,
          division: true,
          section: true,
          publishedPlan: { select: { slots: { select: { round: true, court: true, position: true, team: true, registrationId: true } } } },
        },
      },
    },
  });

  const plansByEvent = new Map<string, { slotsByPlayer: Map<string, HistorySlot[]>; opponents: ReturnType<typeof measureOpponentVariety> }>();
  for (const { event } of registrations) {
    if (plansByEvent.has(event.id)) continue;
    const slots = event.publishedPlan?.slots ?? [];
    const slotsByPlayer = new Map<string, HistorySlot[]>();
    for (const slot of slots) slotsByPlayer.set(slot.registrationId, [...(slotsByPlayer.get(slot.registrationId) ?? []), slot]);
    plansByEvent.set(event.id, { slotsByPlayer, opponents: measureOpponentVariety(slots) });
  }

  return registrations.map((registration) => {
    const { slotsByPlayer, opponents } = plansByEvent.get(registration.event.id)!;
    const slots = slotsByPlayer.get(registration.id) ?? [];
    const variety = opponents.byPlayer.get(registration.id);
    const courtsSeen = [...new Set(slots.map((slot) => slot.court))].sort((a, b) => a - b);
    const positionsPlayed: Partial<Record<Position, number>> = {};
    for (const slot of slots) positionsPlayed[slot.position] = (positionsPlayed[slot.position] ?? 0) + 1;
    return {
      registrationId: registration.id,
      playerName: `${registration.playerFirstName} ${registration.playerLastName}`.trim(),
      eventId: registration.event.id,
      eventName: registration.event.name,
      eventDate: registration.event.eventDate.toISOString().slice(0, 10),
      competitionYear: registration.event.competitionYear,
      division: registration.event.division,
      section: registration.event.section,
      association: registration.memberAssociation,
      rank1Position: registration.rank1Position,
      rank2Position: registration.rank2Position,
      rank3Position: registration.rank3Position,
      registrationStatus: registration.status,
      checkedIn: registration.checkedInAt !== null,
      number: registration.bibNumber,
      ageFlagged: registration.ageFlagged,
      games: slots.length,
      courtsSeen,
      positionsPlayed,
      appearances: slots
        .map((slot) => ({ round: slot.round, court: slot.court, team: slot.team === 0 ? 0 as const : 1 as const, position: slot.position }))
        .sort((a, b) => a.round - b.round || a.court - b.court || a.team - b.team),
      uniqueOpponents: variety?.uniqueOpponents ?? 0,
      repeatOpponentMeetings: variety?.repeatMeetings ?? 0,
    };
  });
}
