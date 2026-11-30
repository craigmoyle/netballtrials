import { describe, expect, it } from 'vitest';
import type { RoundSlotDTO } from '@netball-trials/types';
import { measureOpponentVariety } from './opponent-variety';

function matchup(round: number, position: 'GS' | 'GA' | 'WA' | 'C' | 'WD' | 'GD' | 'GK', team0: string, team1: string, opponentPosition = position): RoundSlotDTO[] {
  const opposing = { GS: 'GK', GA: 'GD', WA: 'WD', C: 'C', WD: 'WA', GD: 'GA', GK: 'GS' } as const;
  return [
    { id: `${round}-0`, round, court: 1, position, team: 0, registrationId: team0, playerName: team0, bibNumber: 1 },
    { id: `${round}-1`, round, court: 1, position: opponentPosition === position ? opposing[position] : opponentPosition, team: 1, registrationId: team1, playerName: team1, bibNumber: 2 },
  ];
}

describe('measureOpponentVariety', () => {
  it('counts only the direct opposing position', () => {
    const result = measureOpponentVariety([
      ...matchup(1, 'WA', 'ada', 'keeper'),
      { id: 'other-team-player', round: 1, court: 1, position: 'GS', team: 1, registrationId: 'other', playerName: 'other', bibNumber: 3 },
    ]);
    expect(result.byPlayer.get('ada')).toEqual({ uniqueOpponents: 1, repeatMeetings: 0 });
    expect(result.byPlayer.get('keeper')).toEqual({ uniqueOpponents: 1, repeatMeetings: 0 });
    expect(result.byPlayer.get('other')).toBeUndefined();
  });

  it('uses GS-GK, GA-GD and WA-WD pairings', () => {
    const result = measureOpponentVariety([
      ...matchup(1, 'GS', 'a', 'b'),
      ...matchup(2, 'GA', 'a', 'c'),
      ...matchup(3, 'WA', 'a', 'd'),
      ...matchup(4, 'C', 'a', 'a-opponent'),
    ]);
    expect(result.byPlayer.get('a')).toEqual({ uniqueOpponents: 4, repeatMeetings: 0 });
  });

  it('counts how many direct opponents were faced repeatedly', () => {
    const result = measureOpponentVariety([
      ...matchup(1, 'C', 'ada', 'b'),
      ...matchup(2, 'C', 'ada', 'c'),
      ...matchup(3, 'C', 'ada', 'b'),
      ...matchup(4, 'C', 'ada', 'b'),
    ]);
    expect(result.byPlayer.get('ada')).toEqual({ uniqueOpponents: 1, repeatMeetings: 3 });
    expect(result.byPlayer.get('b')).toEqual({ uniqueOpponents: 0, repeatMeetings: 3 });
    expect(result.repeatedPairs).toBe(1);
    expect(result.repeatedPairings).toEqual([{ playerAId: 'ada', playerBId: 'b', meetings: 3 }]);
  });

  it('does not report unfilled direct-opponent seats', () => {
    const result = measureOpponentVariety([
      { id: 'solo', round: 1, court: 1, position: 'GS', team: 0, registrationId: 'a', playerName: 'a', bibNumber: 1 },
    ]);
    expect(result.byPlayer.has('a')).toBe(false);
    expect(result.repeatedPairings).toEqual([]);
  });
});
