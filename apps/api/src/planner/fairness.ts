import { measureOpponentVariety, OPPOSING_POSITION } from '@netball-trials/types';
import type { PlannerPlan, PlanSlot } from './types';

/** Meetings beyond each pair's first. */
export function repeatOpponentPairs(plan: PlannerPlan): number {
  return measureOpponentVariety(plan.slots).repeatedPairings.reduce((total, pair) => total + pair.meetings - 1, 0);
}

/**
 * Swaps players between seats of the same position in the same round while that reduces repeat opponents.
 * Positions, game counts and rests can't change, so only court visits need protecting.
 */
export function varyOpponents(plan: PlannerPlan, frozenThroughRound = 0): PlannerPlan {
  const slots = plan.slots.map((slot) => ({ ...slot }));
  const seatKey = (round: number, court: number, team: number, position: string) => `${round}:${court}:${team}:${position}`;
  const seats = new Map(slots.map((slot) => [seatKey(slot.round, slot.court, slot.team, slot.position), slot]));
  const opponentOf = (slot: PlanSlot) => seats.get(seatKey(slot.round, slot.court, 1 - slot.team, OPPOSING_POSITION[slot.position]));
  const pairKey = (a: string, b: string) => a < b ? `${a}|${b}` : `${b}|${a}`;
  const meetings = new Map<string, number>();
  const visits = new Map<string, number>();
  const add = (counts: Map<string, number>, key: string, by: number) => counts.set(key, (counts.get(key) ?? 0) + by);
  const met = (a: string, b: string) => meetings.get(pairKey(a, b)) ?? 0;
  for (const slot of slots) {
    add(visits, `${slot.registrationId}:${slot.court}`, 1);
    const opponent = slot.team === 0 ? opponentOf(slot) : undefined;
    if (opponent) add(meetings, pairKey(slot.registrationId, opponent.registrationId), 1);
  }

  const groups = new Map<string, PlanSlot[]>();
  for (const slot of slots) {
    if (slot.round <= frozenThroughRound) continue;
    const key = `${slot.round}:${slot.position}`;
    groups.set(key, [...(groups.get(key) ?? []), slot]);
  }
  const trySwap = (first: PlanSlot, second: PlanSlot): boolean => {
    const a = first.registrationId;
    const b = second.registrationId;
    const facesA = opponentOf(first)?.registrationId;
    const facesB = opponentOf(second)?.registrationId;
    if (!facesA || !facesB || facesA === b) return false;
    // Each swap lowers the sum of squared meetings, so the search always ends.
    if (met(b, facesA) + met(a, facesB) >= met(a, facesA) + met(b, facesB) - 2) return false;
    if (first.court !== second.court) {
      if (visits.get(`${a}:${first.court}`)! < 2 || visits.get(`${b}:${second.court}`)! < 2) return false;
      add(visits, `${a}:${first.court}`, -1);
      add(visits, `${b}:${second.court}`, -1);
      add(visits, `${a}:${second.court}`, 1);
      add(visits, `${b}:${first.court}`, 1);
    }
    add(meetings, pairKey(a, facesA), -1);
    add(meetings, pairKey(b, facesB), -1);
    add(meetings, pairKey(b, facesA), 1);
    add(meetings, pairKey(a, facesB), 1);
    first.registrationId = b;
    second.registrationId = a;
    return true;
  };

  let improved = true;
  while (improved) {
    improved = false;
    for (const group of groups.values()) {
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) improved = trySwap(group[i], group[j]) || improved;
      }
    }
  }
  return { rounds: plan.rounds, slots };
}
