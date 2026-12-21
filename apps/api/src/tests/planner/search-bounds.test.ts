import { describe, expect, it } from 'vitest';
import { generatePlan } from '../../planner/generate';
import { verifyPlan } from '../../planner/verify';
import { COURT_POSITIONS } from '../../planner/types';
import { player, plannerInput } from '../helpers/planner';

// Deterministic pseudo-random rosters found by fuzzing; see the review notes H2 and M4.
function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
}

function fuzzInput(c: number, shape: 'quota' | 'oneMinute') {
  const r = rng(c + 1);
  const courts = 1 + Math.floor(r() * 4);
  const n = courts * 14 + Math.floor(r() * 25);
  const optIn = r() < 0.5;
  const players = Array.from({ length: n }, (_, i) => {
    const p1 = COURT_POSITIONS[Math.floor(r() * 7)];
    const mode = r();
    const p2 = mode < 0.6 ? COURT_POSITIONS[Math.floor(r() * 7)] : null;
    const p3 = p2 && mode < 0.3 ? COURT_POSITIONS[Math.floor(r() * 7)] : null;
    return player(`p${i}`, p1, p2 === p1 ? null : p2, p3 && p3 !== p1 && p3 !== p2 ? p3 : null, { optInExtra: optIn || r() < 0.3, bib: i + 1 });
  });
  if (shape === 'oneMinute') {
    r(); // the original generator drew playMinutes here
    return plannerInput({ courts, players, rounds: Math.max(courts, Math.ceil(n / 14)), playMinutes: 1, changeoverMinutes: 0, windowMinutes: 150, rank1Min: 1, rank2Min: Math.floor(r() * 2) });
  }
  return plannerInput({ courts, players, rounds: Math.max(courts, Math.ceil(n / 14)), playMinutes: 8, changeoverMinutes: 2, windowMinutes: 300, rank1Min: 1 + Math.floor(r() * 3), rank2Min: Math.floor(r() * 3) });
}

describe('planner search bounds', () => {
  // The forbidden-seat penalty used to be weaker than one owed-quota bonus, so the global
  // assignment sometimes picked an illegal seat and the attempt was discarded.
  it.each([41, 437, 526])('finds a valid plan when quota bonuses compete with seat eligibility (roster %i)', (c) => {
    const input = fuzzInput(c, 'quota');
    const result = generatePlan(input, c);
    expect(result.ok, JSON.stringify(!result.ok && result.gaps)).toBe(true);
    if (result.ok) expect(verifyPlan(input, result.plan)).toEqual([]);
  });

  it('stops searching round counts once the time budget is spent', () => {
    const input = fuzzInput(339, 'oneMinute');
    const started = Date.now();
    const result = generatePlan(input, 339, { searchBudgetMs: 1_000 });
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(result.ok).toBe(false);
  }, 15_000);
});
