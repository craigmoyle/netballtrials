import type { PlannerInput, PlannerPlan, Position } from './types';

export function repeatOpponentPairs(plan: PlannerPlan): number {
  const opposingPosition = { GS: 'GK', GA: 'GD', WA: 'WD', C: 'C', WD: 'WA', GD: 'GA', GK: 'GS' } as const;
  const seen = new Set<string>();
  const bySeat = new Map(plan.slots.map((slot) => [`${slot.round}:${slot.court}:${slot.team}:${slot.position}`, slot]));

  let repeats = 0;
  for (const slot of plan.slots.filter((candidate) => candidate.team === 0)) {
    const opponent = bySeat.get(`${slot.round}:${slot.court}:1:${opposingPosition[slot.position]}`);
    if (!opponent) continue;
    const a = slot.registrationId;
    const b = opponent.registrationId;
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(pair)) repeats += 1;
    seen.add(pair);
  }
  return repeats;
}

export function extraPositionSpread(plan: PlannerPlan, input: PlannerInput): number {
  const playersById = new Map(input.players.map((player) => [player.registrationId, player]));
  const counts = new Map<string, number>();

  for (const slot of plan.slots) {
    const player = playersById.get(slot.registrationId);
    if (!player || !player.optInExtra) {
      continue;
    }
    const selected = [player.rank1, player.rank2, player.rank3].filter(
      (position): position is Position => Boolean(position),
    );
    if (!selected.includes(slot.position)) {
      counts.set(slot.registrationId, (counts.get(slot.registrationId) ?? 0) + 1);
    }
  }

  return counts.size > 0 ? Math.max(...counts.values()) : 0;
}

export function restSpread(plan: PlannerPlan, input: PlannerInput): number {
  const appearances = new Map<string, number>();
  for (const slot of plan.slots) {
    appearances.set(slot.registrationId, (appearances.get(slot.registrationId) ?? 0) + 1);
  }
  const rests = input.players.map(
    (player) => plan.rounds - (appearances.get(player.registrationId) ?? 0),
  );
  if (rests.length === 0) {
    return 0;
  }
  return Math.max(...rests) - Math.min(...rests);
}
