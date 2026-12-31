import { COURT_POSITIONS, type PlannerInput, type PlannerPlayer, type Position } from '../../planner/types';
import { prisma } from '../../db';
import { completeRound } from '../../planner/service';
import { eventFixture, registrationFixture } from './fixtures';

export function player(
  id: string,
  rank1: Position,
  rank2: Position | null,
  rank3: Position | null,
  opts: { optInExtra?: boolean; bib?: number } = {},
): PlannerPlayer {
  return {
    registrationId: id,
    name: `Player ${id}`,
    bibNumber: opts.bib ?? 0,
    rank1,
    rank2,
    rank3,
    optInExtra: opts.optInExtra ?? true,
  };
}

export function plannerInput(input: {
  courts: number;
  players: number | PlannerPlayer[];
  rounds?: number;
  playMinutes?: number;
  changeoverMinutes?: number;
  windowMinutes?: number;
  rank1?: Position;
  rank2?: Position | null;
  rank3?: Position | null;
  rank1Min?: number;
  rank2Min?: number;
  rank3Min?: number;
}): PlannerInput {
  const players =
    typeof input.players === 'number'
      ? Array.from({ length: input.players }, (_, index) =>
          player(
            `p${index}`,
            input.rank1 ?? COURT_POSITIONS[index % COURT_POSITIONS.length],
            input.rank2 ?? null,
            input.rank3 ?? null,
            { bib: index + 1 },
          ),
        )
      : input.players;

  const courts = input.courts;

  return {
    courts,
    rounds: input.rounds ?? Math.max(courts, Math.ceil(players.length / 14)),
    playMinutes: input.playMinutes ?? 8,
    changeoverMinutes: input.changeoverMinutes ?? 2,
    windowMinutes: input.windowMinutes ?? 600,
    rank1Min: input.rank1Min ?? 1,
    rank2Min: input.rank2Min ?? 0,
    rank3Min: input.rank3Min ?? 0,
    players,
  };
}

export async function seedEventWithPlayers(
  count: number,
  options: {
    courts?: number;
    checkedIn?: number;
    rank1Min?: number;
    rank2Min?: number;
    rank3Min?: number;
  } = {},
) {
  const event = await prisma.event.create({
    data: {
      ...eventFixture({
        courts: options.courts ?? 2,
        rank1Min: options.rank1Min ?? 1,
        rank2Min: options.rank2Min ?? 0,
        rank3Min: options.rank3Min ?? 0,
      }),
      status: 'OPEN',
    },
  });

  const checkedIn = options.checkedIn ?? count;
  for (let index = 0; index < count; index += 1) {
    await prisma.registration.create({
      data: registrationFixture(event.id, {
        playerFirstName: `Player${index}`,
        playerLastName: 'Test',
        playerNameNormalized: `player${index} test`,
        rank1Position: COURT_POSITIONS[index % COURT_POSITIONS.length],
        status: 'PAID',
        qrToken: `token-${index}-${event.id}`,
        bibNumber: index < checkedIn ? index + 1 : null,
        checkedInAt: index < checkedIn ? new Date('2026-09-12T08:00:00.000Z') : null,
      }),
    });
  }

  return event;
}

/** Completes rounds in order on the live plan and returns the resulting live plan's id. */
export async function completeRoundsThrough(eventId: string, round: number): Promise<string> {
  let planId = (await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).publishedPlanId!;
  for (let next = 1; next <= round; next += 1) {
    const completed = await completeRound(prisma, eventId, planId, next);
    if (!completed.ok) throw new Error(completed.message);
    planId = completed.plan.id;
  }
  return planId;
}
