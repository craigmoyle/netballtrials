import type { RoundSlotDTO } from '@netball-trials/types';

const OPPOSING_POSITION = { GS: 'GK', GA: 'GD', WA: 'WD', C: 'C', WD: 'WA', GD: 'GA', GK: 'GS' } as const;

export function measureOpponentVariety(slots: RoundSlotDTO[]) {
  const bySeat = new Map<string, RoundSlotDTO>();
  for (const slot of slots) bySeat.set(`${slot.round}:${slot.court}:${slot.team}:${slot.position}`, slot);

  const pairMeetings = new Map<string, { playerAId: string; playerBId: string; meetings: number }>();
  const meetingsByPlayer = new Map<string, Map<string, number>>();
  for (const slot of slots.filter((candidate) => candidate.team === 0)) {
    const opponent = bySeat.get(`${slot.round}:${slot.court}:1:${OPPOSING_POSITION[slot.position]}`);
    if (!opponent) continue;
    const playerId = slot.registrationId;
    const opponentId = opponent.registrationId;
    const [playerAId, playerBId] = playerId < opponentId ? [playerId, opponentId] : [opponentId, playerId];
    const pairKey = JSON.stringify([playerAId, playerBId]);
    const pair = pairMeetings.get(pairKey);
    pairMeetings.set(pairKey, { playerAId, playerBId, meetings: (pair?.meetings ?? 0) + 1 });
    const playerOpponents = meetingsByPlayer.get(playerId) ?? new Map<string, number>();
    playerOpponents.set(opponentId, (playerOpponents.get(opponentId) ?? 0) + 1);
    meetingsByPlayer.set(playerId, playerOpponents);
    const opponentPlayers = meetingsByPlayer.get(opponentId) ?? new Map<string, number>();
    opponentPlayers.set(playerId, (opponentPlayers.get(playerId) ?? 0) + 1);
    meetingsByPlayer.set(opponentId, opponentPlayers);
  }

  return {
    byPlayer: new Map([...meetingsByPlayer].map(([id, meetings]) => [id, {
      uniqueOpponents: [...meetings.values()].filter((count) => count === 1).length,
      repeatMeetings: [...meetings.values()].filter((count) => count > 1).reduce((total, count) => total + count, 0),
    }])),
    repeatedPairs: [...pairMeetings.values()].filter((pair) => pair.meetings > 1).length,
    repeatedPairings: [...pairMeetings.values()].filter((pair) => pair.meetings > 1),
  };
}
