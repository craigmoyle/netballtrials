import { describe, it, expect } from 'vitest';
import { generatePlan, generatePlanFromPrefix } from '../../planner/generate';
import { repeatOpponentPairs, varyOpponents } from '../../planner/fairness';
import { verifyPlan } from '../../planner/verify';
import { COURT_POSITIONS } from '../../planner/types';
import { player, plannerInput } from '../helpers/planner';

const mixed = plannerInput({
  courts: 4, rank2Min: 1, windowMinutes: 150,
  players: Array.from({ length: 62 }, (_, index) => player(`p${String(index).padStart(2, '0')}`, COURT_POSITIONS[index % 7],
    index % 3 ? COURT_POSITIONS[(index * 3 + 1) % 7 === index % 7 ? (index + 1) % 7 : (index * 3 + 1) % 7] : null, null, { optInExtra: index % 5 === 0 })),
});

describe('opponent variety', () => {
  it('keeps repeat direct opponents rare for a mixed roster without breaking a rule', () => {
    const result = generatePlan(mixed, 1);
    if (!result.ok) throw new Error(JSON.stringify(result.gaps));
    expect(verifyPlan(mixed, result.plan)).toEqual([]);
    expect(repeatOpponentPairs(result.plan) / (result.plan.rounds * mixed.courts * 7)).toBeLessThan(0.1);
  });

  it('leaves frozen rounds, positions and the plan it was given alone', () => {
    const base = generatePlan(mixed, 1);
    if (!base.ok) throw new Error(JSON.stringify(base.gaps));
    const before = structuredClone(base.plan);
    const varied = varyOpponents(before, 2);
    expect(before).toEqual(base.plan);
    expect(varied.slots.filter((slot) => slot.round <= 2)).toEqual(base.plan.slots.filter((slot) => slot.round <= 2));
    const games = (plan: typeof before) => plan.slots.map((slot) => `${slot.round}:${slot.position}:${slot.registrationId}`).sort();
    expect(games(varied)).toEqual(games(base.plan));

    const frozen = base.plan.slots.filter((slot) => slot.round <= 2);
    const rebuilt = generatePlanFromPrefix(mixed, 9, frozen, 3, base.plan.rounds);
    if (!rebuilt.ok) throw new Error(JSON.stringify(rebuilt.gaps));
    expect(rebuilt.plan.slots.filter((slot) => slot.round <= 2)).toEqual(frozen);
    expect(verifyPlan({ ...mixed, frozenThroughRound: 2 }, rebuilt.plan)).toEqual([]);
  });

  it('gives fixed-position players new direct opponents too', () => {
    const input = plannerInput({ courts: 6, players: Array.from({ length: 100 }, (_, index) => player(`p${String(index).padStart(3, '0')}`, COURT_POSITIONS[index % 7], null, null, { optInExtra: false })), windowMinutes: 150 });
    const result = generatePlan(input, 1);
    if (!result.ok) throw new Error(JSON.stringify(result.gaps));
    expect(verifyPlan(input, result.plan)).toEqual([]);
    expect(repeatOpponentPairs(result.plan)).toBeLessThan(80);
  });
});
