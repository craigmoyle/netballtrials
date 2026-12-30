import type { Prisma, PrismaClient, RoundPlanPlayer } from '@prisma/client';
import type { GamePlayerDTO, ManualRoundInputDTO, ManualSuffixInputDTO } from '@netball-trials/types';
import { createPublishedRevision, eventWindowMinutes, formatChange, inputFromSnapshot, lockEvent, type LoadedPlan, type PlanPlayerSnapshot } from './service';
import { verifyPlan } from './verify';
import { COURT_POSITIONS, type PlannerGap, type PlannerPlayer, type PlanSlot } from './types';

type EligibleRegistration = {
  id: string;
  playerFirstName: string;
  playerLastName: string;
  bibNumber: number | null;
  rank1Position: PlannerPlayer['rank1'];
  rank2Position: PlannerPlayer['rank2'];
  rank3Position: PlannerPlayer['rank3'];
  optInExtraPositions: boolean;
};
export type ManualRoundResult =
  | { ok: true; plan: LoadedPlan }
  | { ok: false; reason: 'invalid_plan' | 'warnings_required' | 'stale_plan'; errors: PlannerGap[]; warnings: PlannerGap[] };

function gap(message: string, detail?: Record<string, unknown>): PlannerGap {
  return { code: 'no_solution', message, ...(detail ? { detail } : {}) };
}

function placeKey(slot: { round: number; court: number; position: PlanSlot['position']; team: number }): string {
  return `${slot.round}:${slot.court}:${slot.position}:${slot.team}`;
}

function isPosition(value: string): value is PlanSlot['position'] {
  return COURT_POSITIONS.includes(value as PlanSlot['position']);
}

function toPlannerPlayer(registration: EligibleRegistration): PlannerPlayer {
  return {
    registrationId: registration.id,
    name: `${registration.playerFirstName} ${registration.playerLastName}`.trim(),
    bibNumber: registration.bibNumber ?? 0,
    rank1: registration.rank1Position,
    rank2: registration.rank2Position,
    rank3: registration.rank3Position,
    optInExtra: registration.optInExtraPositions,
  };
}

function toSnapshot(player: PlannerPlayer): PlanPlayerSnapshot {
  return {
    registrationId: player.registrationId,
    playerName: player.name,
    bibNumber: player.bibNumber || null,
    rank1Position: player.rank1,
    rank2Position: player.rank2,
    rank3Position: player.rank3,
    optInExtraPositions: player.optInExtra,
    active: true,
  };
}

function snapshotFromSource(player: RoundPlanPlayer): PlanPlayerSnapshot {
  return {
    registrationId: player.registrationId,
    playerName: player.playerName,
    bibNumber: player.bibNumber,
    rank1Position: player.rank1Position,
    rank2Position: player.rank2Position,
    rank3Position: player.rank3Position,
    optInExtraPositions: player.optInExtraPositions,
    active: false,
  };
}

function mergePlayers(source: LoadedPlan, registrations: EligibleRegistration[], inactiveRegistrationIds: string[] = []): PlanPlayerSnapshot[] {
  const eligible = new Map(registrations.map((registration) => [registration.id, toPlannerPlayer(registration)]));
  const inactive = new Set(inactiveRegistrationIds);
  const sourceIds = new Set(source.players.map((player) => player.registrationId));
  const snapshots = source.players.map((snapshot) => {
    const current = eligible.get(snapshot.registrationId);
    if (snapshot.active && current && !inactive.has(snapshot.registrationId)) return toSnapshot(current);
    return snapshotFromSource(snapshot);
  });
  for (const registration of registrations) {
    if (!sourceIds.has(registration.id)) snapshots.push(toSnapshot(toPlannerPlayer(registration)));
  }
  return snapshots;
}

function slotsForRound(source: LoadedPlan, round: number, input: ManualRoundInputDTO): { slots: PlanSlot[]; errors: PlannerGap[] } {
  const errors: PlannerGap[] = [];
  const byPlace = new Map<string, PlanSlot>(source.slots.map((slot) => [placeKey(slot), {
    round: slot.round,
    court: slot.court,
    position: slot.position,
    team: slot.team === 0 ? 0 : 1,
    registrationId: slot.registrationId,
  }]));
  const submittedPlaces = new Set<string>();

  for (const submitted of input.slots) {
    if (submitted.round !== round) {
      errors.push(gap(`Every position you save must be in round ${round}.`, { round: submitted.round }));
      continue;
    }
    if (!Number.isInteger(submitted.court) || submitted.court < 1 || submitted.court > source.courts ||
      !isPosition(submitted.position) || (submitted.team !== 0 && submitted.team !== 1)) {
      errors.push(gap('One entry has an invalid court, team or position.', { court: submitted.court, team: submitted.team, position: submitted.position }));
      continue;
    }
    const slot: PlanSlot = { ...submitted, team: submitted.team };
    const key = placeKey(slot);
    if (submittedPlaces.has(key)) {
      errors.push(gap(`Round ${round} contains the same court position more than once.`, { place: key }));
      continue;
    }
    submittedPlaces.add(key);
    byPlace.set(key, slot);
  }

  for (let court = 1; court <= source.courts; court += 1) {
    for (const position of COURT_POSITIONS) {
      for (const team of [0, 1]) {
        const key = `${round}:${court}:${position}:${team}`;
        if (!submittedPlaces.has(key)) errors.push(gap(`Round ${round} is missing court ${court}, ${position}, Team ${team === 0 ? 'A' : 'B'}.`));
      }
    }
  }
  return { slots: [...byPlace.values()], errors };
}

function slotsForSuffix(source: LoadedPlan, input: ManualSuffixInputDTO): { slots: PlanSlot[]; errors: PlannerGap[] } {
  const errors: PlannerGap[] = [];
  const prefix: PlanSlot[] = source.slots.filter((slot) => slot.round < input.fromRound).map((slot) => ({
    round: slot.round, court: slot.court, position: slot.position, team: slot.team === 0 ? 0 : 1, registrationId: slot.registrationId,
  }));
  const suffix: PlanSlot[] = [];
  const submittedPlaces = new Set<string>();

  for (const submitted of input.slots) {
    if (submitted.round < input.fromRound || submitted.round > source.rounds ||
      !Number.isInteger(submitted.court) || submitted.court < 1 || submitted.court > source.courts ||
      !isPosition(submitted.position) || (submitted.team !== 0 && submitted.team !== 1)) {
      errors.push(gap('One entry in the later rounds has an invalid round, court, team or position.', { round: submitted.round, court: submitted.court, team: submitted.team, position: submitted.position }));
      continue;
    }
    const key = placeKey(submitted);
    if (submittedPlaces.has(key)) {
      errors.push(gap(`A court position in the later rounds is filled twice (${key}).`));
      continue;
    }
    submittedPlaces.add(key);
    suffix.push({ ...submitted, team: submitted.team });
  }
  return { slots: [...prefix, ...suffix], errors };
}

/** Rules an Admin may knowingly break by hand. Anything else the planner checks still blocks the save. */
const OVERRIDABLE = new Set<PlannerGap['code']>([
  'position_preference_warning', 'missing_court_visit', 'unmet_position_minimum', 'game_count_fairness_warning', 'time_window',
]);

function checkManualPlan(source: LoadedPlan, slots: PlanSlot[], snapshots: PlanPlayerSnapshot[]): { errors: PlannerGap[]; warnings: PlannerGap[] } {
  const gaps = verifyPlan(inputFromSnapshot({ ...source, players: snapshots }), { rounds: source.rounds, slots })
    .map((item) => ({ ...item, message: `${item.message}.` }));
  return { errors: gaps.filter((item) => !OVERRIDABLE.has(item.code)), warnings: gaps.filter((item) => OVERRIDABLE.has(item.code)) };
}

/** Locks the event and loads the live plan with the event's current finish time and minimum games, so edits are checked against those. */
async function loadLivePlan(
  tx: Prisma.TransactionClient,
  eventId: string,
  sourcePlanId: string,
): Promise<{ source: LoadedPlan } | Extract<ManualRoundResult, { ok: false }>> {
  const stale: Extract<ManualRoundResult, { ok: false }> = { ok: false, reason: 'stale_plan', errors: [], warnings: [] };
  if (!(await lockEvent(tx, eventId))) return stale;
  const event = await tx.event.findUnique({ where: { id: eventId } });
  const source = await tx.roundPlan.findFirst({
    where: { id: sourcePlanId, eventId, status: 'PUBLISHED' },
    include: { slots: true, players: true },
  });
  if (!event || !source || event.publishedPlanId !== source.id) return stale;
  const changed = formatChange(source, event);
  if (changed) return { ok: false, reason: 'invalid_plan', errors: [gap(changed)], warnings: [] };
  const { rank1Min, rank2Min, rank3Min } = event;
  return { source: { ...source, windowMinutes: eventWindowMinutes(event), rank1Min, rank2Min, rank3Min } };
}

export async function saveManualRoundRevision(
  prisma: PrismaClient,
  eventId: string,
  round: number,
  input: ManualRoundInputDTO,
  now: Date,
  audit: { actorUserId?: string; reason?: string } = {},
): Promise<ManualRoundResult> {
  return prisma.$transaction(async (tx) => {
    const live = await loadLivePlan(tx, eventId, input.sourcePlanId);
    if ('ok' in live) return live;
    const { source } = live;
    if (!Number.isInteger(round) || round <= source.frozenThroughRound || round > source.rounds) {
      return { ok: false, reason: 'invalid_plan', errors: [gap(`Round must be after frozen round ${source.frozenThroughRound} and no later than round ${source.rounds}.`)], warnings: [] };
    }

    const registrations = await tx.registration.findMany({
      where: { eventId, status: 'PAID', ageFlagged: false, checkedInAt: { not: null } },
      orderBy: { bibNumber: 'asc' },
      select: {
        id: true,
        playerFirstName: true,
        playerLastName: true,
        bibNumber: true,
        rank1Position: true,
        rank2Position: true,
        rank3Position: true,
        optInExtraPositions: true,
      },
    });
    const roundResult = slotsForRound(source, round, input);
    const snapshots = mergePlayers(source, registrations);
    const { errors: ruleErrors, warnings } = checkManualPlan(source, roundResult.slots, snapshots);
    const errors = [...roundResult.errors, ...ruleErrors];
    if (errors.length > 0) return { ok: false, reason: 'invalid_plan', errors, warnings: [] };

    if (warnings.length > 0 && !input.overrideWarnings) {
      return { ok: false, reason: 'warnings_required', errors: [], warnings };
    }

    const plan = await createPublishedRevision(tx, eventId, source, roundResult.slots, snapshots, warnings, now);
    await tx.auditEvent.create({ data: {
      eventId, actorType: 'ADMIN', actorUserId: audit.actorUserId, action: 'PLAN_ROUND_MANUALLY_EDITED',
      entityType: 'RoundPlan', entityId: plan.id, reason: audit.reason ?? `Manually changed round ${round}`,
      beforeState: { sourcePlanId: source.id, round }, afterState: { planId: plan.id, round }, createdAt: now,
    } });
    return { ok: true, plan };
  });
}

export async function saveManualSuffixRevision(
  prisma: PrismaClient,
  eventId: string,
  input: ManualSuffixInputDTO,
  now: Date,
  audit: { actorUserId?: string; reason?: string } = {},
): Promise<ManualRoundResult> {
  return prisma.$transaction(async (tx) => {
    const live = await loadLivePlan(tx, eventId, input.sourcePlanId);
    if ('ok' in live) return live;
    const { source } = live;
    if (!Number.isInteger(input.fromRound) || input.fromRound <= source.frozenThroughRound || input.fromRound > source.rounds) {
      return { ok: false, reason: 'invalid_plan', errors: [gap(`Later rounds must start after round ${source.frozenThroughRound} and no later than round ${source.rounds}.`)], warnings: [] };
    }
    const removedIds = new Set(input.removedRegistrationIds);
    if (removedIds.size !== input.removedRegistrationIds.length) {
      return { ok: false, reason: 'invalid_plan', errors: [gap('Choose each early leaver only once.')], warnings: [] };
    }

    const registrations = await tx.registration.findMany({
      where: { eventId, status: 'PAID', ageFlagged: false, checkedInAt: { not: null } },
      orderBy: { bibNumber: 'asc' },
      select: {
        id: true,
        playerFirstName: true,
        playerLastName: true,
        bibNumber: true,
        rank1Position: true,
        rank2Position: true,
        rank3Position: true,
        optInExtraPositions: true,
      },
    });
    const eligibleIds = new Set(registrations.map((registration) => registration.id));
    const sourcePlayers = new Map(source.players.map((player) => [player.registrationId, player]));
    const errors: PlannerGap[] = [];
    for (const id of removedIds) {
      const hasSuffixAssignment = source.slots.some((slot) => slot.round >= input.fromRound && slot.registrationId === id);
      if (!eligibleIds.has(id) || !sourcePlayers.get(id)?.active || !hasSuffixAssignment) {
        errors.push(gap('Each early leaver must be playing, paid, checked in and in one of the later rounds you chose.', { registrationId: id }));
      }
    }

    const suffix = slotsForSuffix(source, input);
    const inactiveIds = [
      ...source.players.filter((player) => !player.active).map((player) => player.registrationId),
      ...removedIds,
    ];
    const snapshots = mergePlayers(source, registrations, inactiveIds);
    const { errors: ruleErrors, warnings } = checkManualPlan({ ...source, frozenThroughRound: input.fromRound - 1 }, suffix.slots, snapshots);
    errors.push(...suffix.errors, ...ruleErrors);
    if (errors.length > 0) return { ok: false, reason: 'invalid_plan', errors, warnings: [] };

    if (warnings.length > 0 && !input.overrideWarnings) {
      return { ok: false, reason: 'warnings_required', errors: [], warnings };
    }
    const plan = await createPublishedRevision(tx, eventId, source, suffix.slots, snapshots, warnings, now, input.fromRound - 1);
    await tx.auditEvent.create({ data: {
      eventId, actorType: 'ADMIN', actorUserId: audit.actorUserId, action: 'PLAN_SUFFIX_MANUALLY_EDITED',
      entityType: 'RoundPlan', entityId: plan.id, reason: audit.reason ?? `Manually changed rounds from ${input.fromRound}`,
      beforeState: { sourcePlanId: source.id, fromRound: input.fromRound },
      afterState: { planId: plan.id, removedRegistrationIds: input.removedRegistrationIds }, createdAt: now,
    } });
    return { ok: true, plan };
  });
}

/** Puts a taken-out player back in the live plan. Assignments don't change, so what they still need is saved as warnings. */
export async function returnPlayerToPlan(
  prisma: PrismaClient,
  eventId: string,
  sourcePlanId: string,
  registrationId: string,
  now: Date,
  audit: { actorUserId?: string } = {},
): Promise<ManualRoundResult> {
  return prisma.$transaction(async (tx) => {
    const refuse = (message: string): ManualRoundResult => ({ ok: false, reason: 'invalid_plan', errors: [gap(message, { registrationId })], warnings: [] });
    const live = await loadLivePlan(tx, eventId, sourcePlanId);
    if ('ok' in live) return live;
    const { source } = live;
    if (source.frozenThroughRound >= source.rounds) return refuse('Every round is complete, so there are no later rounds to play.');
    if (!source.players.some((player) => player.registrationId === registrationId && !player.active)) {
      return refuse('This player hasn’t been taken out of the plan.');
    }
    const registration = await tx.registration.findFirst({
      where: { id: registrationId, eventId, status: 'PAID', ageFlagged: false, checkedInAt: { not: null } },
    });
    if (!registration) return refuse('To return, the player must have paid and be checked in.');

    const snapshots = source.players.map(({ planId: _planId, ...player }): PlanPlayerSnapshot =>
      player.registrationId === registrationId ? toSnapshot(toPlannerPlayer(registration)) : player);
    const slots = source.slots.map(({ round, court, position, team, registrationId: assigned }): PlanSlot =>
      ({ round, court, position, team: team === 0 ? 0 : 1, registrationId: assigned }));
    const plan = await createPublishedRevision(tx, eventId, source, slots, snapshots, checkManualPlan(source, slots, snapshots).warnings, now);
    await tx.auditEvent.create({ data: {
      eventId, registrationId, actorType: 'ADMIN', actorUserId: audit.actorUserId, action: 'PLAN_PLAYER_RETURNED',
      entityType: 'RoundPlan', entityId: plan.id, reason: `Returned a player to play from round ${source.frozenThroughRound + 1}`,
      beforeState: { sourcePlanId: source.id, active: false }, afterState: { planId: plan.id, active: true }, createdAt: now,
    } });
    return { ok: true, plan };
  });
}

/** Everyone paid and checked in, including players taken out of the plan: the page offers those a way back. */
export async function getGameRoster(prisma: PrismaClient, eventId: string): Promise<GamePlayerDTO[] | null> {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true } });
  if (!event) return null;
  const registrations = await prisma.registration.findMany({
    where: { eventId, status: 'PAID', ageFlagged: false, checkedInAt: { not: null }, bibNumber: { not: null } },
    orderBy: { bibNumber: 'asc' },
    select: {
      id: true,
      playerFirstName: true,
      playerLastName: true,
      bibNumber: true,
      rank1Position: true,
      rank2Position: true,
      rank3Position: true,
      optInExtraPositions: true,
    },
  });
  return registrations.map((registration) => ({
    registrationId: registration.id,
    playerName: `${registration.playerFirstName} ${registration.playerLastName}`.trim(),
    bibNumber: registration.bibNumber!,
    rank1Position: registration.rank1Position,
    rank2Position: registration.rank2Position,
    rank3Position: registration.rank3Position,
    optInExtraPositions: registration.optInExtraPositions,
  }));
}
