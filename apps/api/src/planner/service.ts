import { Prisma, type PrismaClient, type RoundPlan } from '@prisma/client';
import { playsInRound, type PlanningChangeDTO } from '@netball-trials/types';
import { computeMinimumRounds, totalTimeMinutes } from './minimum';
import { runGeneration } from './worker';
import { verifyPlan } from './verify';
import { frozenExceptions, slotKey } from './frozen-exceptions';
import type { PlannerGap, PlannerInput, PlannerPlayer, PlannerPlan, PlanSlot } from './types';
import { clockMinutes } from '../time/melbourne';

type Database = PrismaClient | Prisma.TransactionClient;
type BuiltInput = { event: Prisma.EventGetPayload<{}>; input: PlannerInput };
export type GenerateResult = { ok: true; plan: RoundPlan } | { ok: false; gaps: PlannerGap[] };
export type CompleteRoundResult =
  | { ok: true; plan: RoundPlan }
  | { ok: false; reason: 'stale_plan' | 'invalid_round'; message: string };

export function eventWindowMinutes(event: { gameStartTime: string; endTime: string }): number {
  return Math.max(1, clockMinutes(event.endTime) - clockMinutes(event.gameStartTime));
}

export async function lockEvent(tx: Prisma.TransactionClient, eventId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "Event" WHERE "id" = ${eventId} FOR UPDATE`);
  return rows.length === 1;
}

export type LoadedPlan = Prisma.RoundPlanGetPayload<{ include: { slots: true; players: true } }>;
export type PlanPlayerSnapshot = {
  registrationId: string;
  playerName: string;
  bibNumber: number | null;
  rank1Position: PlannerPlayer['rank1'];
  rank2Position: PlannerPlayer['rank2'];
  rank3Position: PlannerPlayer['rank3'];
  optInExtraPositions: boolean;
  active: boolean;
  leavesAfterRound: number | null;
};

type EventSettings = Prisma.EventGetPayload<{}>;

/** Played rounds are laid out by courts and game length, so later rounds must keep both. Null when they do. */
export function formatChange(plan: RoundPlan, event: EventSettings): string | null {
  if (plan.courts === event.courts && plan.playMinutes === event.playMinutes && plan.changeoverMinutes === event.changeoverMinutes) return null;
  return `The live plan uses ${plan.courts} courts, ${plan.playMinutes}-minute games and ${plan.changeoverMinutes}-minute changeovers, but the event settings are now different. ` +
    (plan.frozenThroughRound > 0 ? 'Rounds have already been played, so change the settings back.' : 'Generate a new draft, or change the settings back.');
}

// True when a plan still meets the event's scheduling settings. Name, venue and date don't affect the schedule.
function settingsMatch(plan: RoundPlan, event: EventSettings): boolean {
  return formatChange(plan, event) === null &&
    plan.rank1Min === event.rank1Min && plan.rank2Min === event.rank2Min && plan.rank3Min === event.rank3Min &&
    totalTimeMinutes(plan.rounds, plan.playMinutes, plan.changeoverMinutes) <= eventWindowMinutes(event);
}

async function buildInput(prisma: Database, eventId: string): Promise<BuiltInput | null> {
  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) return null;

  const registrations = await prisma.registration.findMany({
    where: { eventId, status: 'PAID', ageFlagged: false, checkedInAt: { not: null } },
    orderBy: { bibNumber: 'asc' },
  });
  const players: PlannerPlayer[] = registrations.map((registration) => ({
    registrationId: registration.id,
    name: `${registration.playerFirstName} ${registration.playerLastName}`.trim(),
    bibNumber: registration.bibNumber ?? 0,
    rank1: registration.rank1Position,
    rank2: registration.rank2Position,
    rank3: registration.rank3Position,
    optInExtra: registration.optInExtraPositions,
  }));
  const windowMinutes = eventWindowMinutes(event);
  const input = {
    courts: event.courts,
    rounds: 1,
    playMinutes: event.playMinutes,
    changeoverMinutes: event.changeoverMinutes,
    windowMinutes,
    rank1Min: event.rank1Min,
    rank2Min: event.rank2Min,
    rank3Min: event.rank3Min,
    players,
  } satisfies PlannerInput;
  input.rounds = computeMinimumRounds(input);
  return { event, input };
}

export async function getPlanPreview(
  prisma: PrismaClient,
  eventId: string,
): Promise<{ checkedInPlayers: number; minimumRounds: number; requiredMinutes: number; windowMinutes: number; fitsTimeWindow: boolean; rosterChanged: boolean } | null> {
  const built = await buildInput(prisma, eventId);
  if (!built) return null;
  const live = built.event.publishedPlanId
    ? await prisma.roundPlan.findUnique({ where: { id: built.event.publishedPlanId }, include: { players: true } })
    : null;
  const minimumRounds = computeMinimumRounds({
    ...built.input,
    inactiveRegistrationIds: live?.players.filter((player) => !player.active).map((player) => player.registrationId),
  });
  const requiredMinutes = totalTimeMinutes(minimumRounds, built.input.playMinutes, built.input.changeoverMinutes);
  return {
    checkedInPlayers: built.input.players.length,
    minimumRounds,
    requiredMinutes,
    windowMinutes: built.input.windowMinutes,
    fitsTimeWindow: requiredMinutes <= built.input.windowMinutes,
    rosterChanged: live !== null && live.frozenThroughRound < live.rounds && !rosterMatches(live, built.input.players),
  };
}

function planSlots(plan: PlannerPlan) {
  return plan.slots.map((slot) => ({
    round: slot.round,
    court: slot.court,
    position: slot.position,
    team: slot.team,
    registrationId: slot.registrationId,
  }));
}

function playerSnapshots(input: PlannerInput) {
  const inactive = new Set(input.inactiveRegistrationIds ?? []);
  return input.players.map((player) => ({
    registrationId: player.registrationId,
    playerName: player.name,
    bibNumber: player.bibNumber || null,
    rank1Position: player.rank1,
    rank2Position: player.rank2,
    rank3Position: player.rank3,
    optInExtraPositions: player.optInExtra,
    active: !inactive.has(player.registrationId),
    leavesAfterRound: inactive.has(player.registrationId) ? input.leavesAfter?.[player.registrationId] ?? 0 : null,
  }));
}

export function inputFromSnapshot(plan: Omit<RoundPlan, 'id'> & { players: PlanPlayerSnapshot[] }): PlannerInput {
  return {
    courts: plan.courts,
    rounds: plan.rounds,
    playMinutes: plan.playMinutes,
    changeoverMinutes: plan.changeoverMinutes,
    windowMinutes: plan.windowMinutes,
    rank1Min: plan.rank1Min,
    rank2Min: plan.rank2Min,
    rank3Min: plan.rank3Min,
    frozenThroughRound: plan.frozenThroughRound,
    inactiveRegistrationIds: plan.players.filter((player) => !player.active).map((player) => player.registrationId),
    leavesAfter: Object.fromEntries(plan.players.filter((player) => !player.active).map((player) => [player.registrationId, player.leavesAfterRound ?? 0])),
    players: plan.players.map((player) => ({
      registrationId: player.registrationId,
      name: player.playerName,
      bibNumber: player.bibNumber ?? 0,
      rank1: player.rank1Position,
      rank2: player.rank2Position,
      rank3: player.rank3Position,
      optInExtra: player.optInExtraPositions,
    })),
  };
}

async function nextRevision(tx: Prisma.TransactionClient, eventId: string): Promise<number> {
  const latest = await tx.roundPlan.findFirst({
    where: { eventId },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  return (latest?.revision ?? 0) + 1;
}

/** Copies the live plan into a new published revision and makes it live. */
export async function createPublishedRevision(
  tx: Prisma.TransactionClient,
  eventId: string,
  source: LoadedPlan,
  slots: PlanSlot[],
  snapshots: PlanPlayerSnapshot[],
  warnings: PlannerGap[],
  now: Date,
  frozenThroughRound = source.frozenThroughRound,
): Promise<LoadedPlan> {
  const created = await tx.roundPlan.create({
    data: {
      eventId,
      revision: await nextRevision(tx, eventId),
      sourcePlanId: source.id,
      frozenThroughRound,
      seed: source.seed,
      status: 'PUBLISHED',
      rounds: source.rounds,
      courts: source.courts,
      playMinutes: source.playMinutes,
      changeoverMinutes: source.changeoverMinutes,
      windowMinutes: source.windowMinutes,
      rank1Min: source.rank1Min,
      rank2Min: source.rank2Min,
      rank3Min: source.rank3Min,
      selectorPositionOrder: source.selectorPositionOrder,
      eventName: source.eventName,
      eventDate: source.eventDate,
      venue: source.venue,
      gameStartTime: source.gameStartTime,
      publishedAt: now,
      validationWarnings: warnings as unknown as Prisma.InputJsonValue,
    },
  });
  await tx.roundPlanPlayer.createMany({ data: snapshots.map((player) => ({ planId: created.id, ...player })) });
  await tx.roundSlot.createMany({ data: slots.map((slot) => ({ planId: created.id, ...slot })) });
  await tx.event.update({ where: { id: eventId }, data: { publishedPlanId: created.id } });
  return tx.roundPlan.findUniqueOrThrow({ where: { id: created.id }, include: { slots: true, players: true } });
}

async function saveDraftRevision(
  tx: Prisma.TransactionClient,
  built: BuiltInput,
  plan: PlannerPlan,
  seed: number,
  options: { sourcePlanId?: string; frozenThroughRound?: number; players?: PlannerPlayer[]; inactiveRegistrationIds?: string[]; leavesAfter?: Record<string, number>; warnings?: PlannerGap[]; selectorPositionOrder?: 'MIRRORED' | 'REVERSED' | 'SAME' } = {},
): Promise<RoundPlan> {
  if (!(await lockEvent(tx, built.event.id))) throw new Error('event not found');
  const revision = await nextRevision(tx, built.event.id);
  const input = {
    ...built.input,
    players: options.players ?? built.input.players,
    inactiveRegistrationIds: options.inactiveRegistrationIds ?? [],
    leavesAfter: options.leavesAfter,
    frozenThroughRound: options.frozenThroughRound ?? 0,
  };
  const created = await tx.roundPlan.create({
    data: {
      eventId: built.event.id,
      revision,
      sourcePlanId: options.sourcePlanId ?? null,
      frozenThroughRound: input.frozenThroughRound ?? 0,
      validationWarnings: (options.warnings ?? []) as unknown as Prisma.InputJsonValue,
      seed,
      status: 'DRAFT',
      rounds: plan.rounds,
      courts: built.event.courts,
      playMinutes: built.event.playMinutes,
      changeoverMinutes: built.event.changeoverMinutes,
      windowMinutes: built.input.windowMinutes,
      rank1Min: built.event.rank1Min,
      rank2Min: built.event.rank2Min,
      rank3Min: built.event.rank3Min,
      selectorPositionOrder: options.selectorPositionOrder ?? 'MIRRORED',
      eventName: built.event.name,
      eventDate: built.event.eventDate,
      venue: built.event.venue,
      gameStartTime: built.event.gameStartTime,
    },
  });
  await tx.roundPlanPlayer.createMany({
    data: playerSnapshots(input).map((player) => ({ planId: created.id, ...player })),
  });
  await tx.roundSlot.createMany({ data: planSlots(plan).map((slot) => ({ planId: created.id, ...slot })) });
  return created;
}

/** The last round each taken-out player still plays: the round they chose, or none if they've already gone. */
function remainingRounds(source: { players: PlanPlayerSnapshot[]; frozenThroughRound: number } | null, currentPlayers: PlannerPlayer[]): Record<string, number> {
  const here = new Set(currentPlayers.map((player) => player.registrationId));
  return Object.fromEntries((source?.players ?? []).filter((player) => !player.active).map((player) =>
    [player.registrationId, here.has(player.registrationId) ? player.leavesAfterRound ?? 0 : 0]));
}

/** True when everyone still to play in the plan is checked in with the same details, and nobody else is. */
function rosterMatches(plan: { players: PlanPlayerSnapshot[]; frozenThroughRound: number }, currentPlayers: PlannerPlayer[]): boolean {
  const stillToPlay = (player: PlanPlayerSnapshot) => playsInRound(player, plan.frozenThroughRound + 1);
  const expected = plan.players.filter(stillToPlay);
  const finished = new Set(plan.players.filter((player) => !stillToPlay(player)).map((player) => player.registrationId));
  const current = new Map(currentPlayers.filter((player) => !finished.has(player.registrationId)).map((player) => [player.registrationId, player]));
  if (expected.length !== current.size) return false;
  return expected.every((snapshot) => {
    const player = current.get(snapshot.registrationId);
    return Boolean(player && snapshot.playerName === player.name && snapshot.bibNumber === (player.bibNumber || null) &&
      snapshot.rank1Position === player.rank1 && snapshot.rank2Position === player.rank2 &&
      snapshot.rank3Position === player.rank3 && snapshot.optInExtraPositions === player.optInExtra);
  });
}

function stalePlanGap(): PlannerGap {
  return { code: 'no_solution', message: 'The checked-in roster or event settings changed. Generate a new draft for review.' };
}

function failure(message: string): GenerateResult {
  return { ok: false, gaps: [{ code: 'no_solution', message }] };
}

function sameRoster(a: PlannerInput, b: PlannerInput): boolean {
  if (a.players.length !== b.players.length) return false;
  const current = new Map(b.players.map((player) => [player.registrationId, player]));
  return a.players.every((player) => {
    const other = current.get(player.registrationId);
    return Boolean(other && player.name === other.name && player.bibNumber === other.bibNumber &&
      player.rank1 === other.rank1 && player.rank2 === other.rank2 &&
      player.rank3 === other.rank3 && player.optInExtra === other.optInExtra);
  });
}

function sameEvent(a: BuiltInput, b: BuiltInput): boolean {
  return a.event.id === b.event.id && a.event.name === b.event.name &&
    a.event.eventDate.getTime() === b.event.eventDate.getTime() && a.event.venue === b.event.venue &&
    a.event.gameStartTime === b.event.gameStartTime && a.event.endTime === b.event.endTime &&
    a.event.courts === b.event.courts && a.event.playMinutes === b.event.playMinutes &&
    a.event.changeoverMinutes === b.event.changeoverMinutes && a.event.rank1Min === b.event.rank1Min &&
    a.event.rank2Min === b.event.rank2Min && a.event.rank3Min === b.event.rank3Min;
}

export async function generateDraftPlan(
  prisma: PrismaClient,
  eventId: string,
  seed = 1,
  selectorPositionOrder: 'MIRRORED' | 'REVERSED' | 'SAME' = 'MIRRORED',
): Promise<GenerateResult> {
  const built = await buildInput(prisma, eventId);
  if (!built) throw new Error('event not found');
  const source = built.event.publishedPlanId
    ? await prisma.roundPlan.findUnique({ where: { id: built.event.publishedPlanId }, include: { players: true } })
    : null;
  if (source?.frozenThroughRound) {
    return failure('Played rounds are frozen. Regenerate the remaining rounds from the live schedule.');
  }
  const inactivePlayers = source ? inputFromSnapshot(source).players.filter((player) =>
    source.players.some((snapshot) => snapshot.registrationId === player.registrationId && !snapshot.active)) : [];
  const inactiveRegistrationIds = inactivePlayers.map((player) => player.registrationId);
  const players = [...built.input.players.filter((player) => !inactiveRegistrationIds.includes(player.registrationId)), ...inactivePlayers];
  const leavesAfter = remainingRounds(source, built.input.players);
  const input = { ...built.input, players, inactiveRegistrationIds, leavesAfter };
  input.rounds = computeMinimumRounds(input);
  const result = await runGeneration({ input, seed });
  if (!result.ok) return { ok: false, gaps: result.gaps };

  const plan = await prisma.$transaction(async (tx) => {
    if (!(await lockEvent(tx, eventId))) return null;
    const current = await buildInput(tx, eventId);
    if (!current || current.event.publishedPlanId !== built.event.publishedPlanId ||
      !sameEvent(built, current) || !sameRoster(built.input, current.input)) return null;
    return saveDraftRevision(tx, built, result.plan, seed, { sourcePlanId: source?.id, players, inactiveRegistrationIds, leavesAfter, selectorPositionOrder });
  });
  return plan ? { ok: true, plan } : { ok: false, gaps: [stalePlanGap()] };
}

export async function completeRound(
  prisma: PrismaClient,
  eventId: string,
  sourcePlanId: string,
  round: number,
  now = new Date(),
  audit: { actorUserId?: string; reason?: string } = {},
): Promise<CompleteRoundResult> {
  return prisma.$transaction(async (tx): Promise<CompleteRoundResult> => {
    if (!(await lockEvent(tx, eventId))) return { ok: false, reason: 'stale_plan', message: 'The active plan changed. Reload and try again.' };
    const event = await tx.event.findUnique({ where: { id: eventId } });
    const source = await tx.roundPlan.findFirst({
      where: { id: sourcePlanId, eventId, status: 'PUBLISHED' },
      include: { slots: true, players: true },
    });
    // The round was played as published, so later roster or settings changes can't stop it being recorded.
    if (!event || !source || event.publishedPlanId !== source.id) {
      return { ok: false, reason: 'stale_plan', message: 'The active plan changed. Reload and try again.' };
    }
    const nextRound = source.frozenThroughRound + 1;
    if (!Number.isInteger(round) || round !== nextRound || round > source.rounds) {
      return { ok: false, reason: 'invalid_round', message: `Only round ${nextRound} can be completed next.` };
    }
    const created = await createPublishedRevision(tx, eventId, source,
      source.slots.map(({ id: _id, planId: _planId, team, ...slot }) => ({ ...slot, team: team as PlanSlot['team'] })),
      source.players.map(({ planId: _planId, ...player }) => player),
      source.validationWarnings as unknown as PlannerGap[], now, round);
    await tx.auditEvent.create({ data: {
      eventId, actorType: 'ADMIN', actorUserId: audit.actorUserId, action: 'PLAN_ROUND_FROZEN',
      entityType: 'RoundPlan', entityId: created.id, reason: audit.reason ?? `Completed and froze round ${round}`,
      beforeState: { frozenThroughRound: source.frozenThroughRound }, afterState: { frozenThroughRound: round },
      metadata: { sourcePlanId: source.id }, createdAt: now,
    } });
    return { ok: true, plan: created };
  });
}

export async function publishPlan(
  prisma: PrismaClient,
  eventId: string,
  planId?: string,
  audit: { actorUserId?: string; reason?: string; now?: Date } = {},
): Promise<GenerateResult> {
  return prisma.$transaction(async (tx): Promise<GenerateResult> => {
    if (!(await lockEvent(tx, eventId))) return failure('Event not found.');
    const built = await buildInput(tx, eventId);
    if (!built) return failure('Event not found.');
    const { publishedPlanId } = built.event;
    const include = { slots: true, players: true } as const;
    const candidate = planId
      ? await tx.roundPlan.findFirst({ where: { id: planId, eventId }, include })
      : await tx.roundPlan.findFirst({ where: { eventId, status: 'DRAFT' }, orderBy: { revision: 'desc' }, include }) ??
        (publishedPlanId ? await tx.roundPlan.findUnique({ where: { id: publishedPlanId }, include }) : null);
    if (!candidate) return failure('No plan is available to publish.');
    // Already published (repeat click or a concurrent publish of the same draft).
    if (candidate.id === publishedPlanId) return { ok: true, plan: candidate };
    if (candidate.status !== 'DRAFT') return failure('Only a draft revision can be published.');
    const newerPublished = await tx.roundPlan.count({ where: { eventId, status: 'PUBLISHED', revision: { gt: candidate.revision } } });
    if (candidate.sourcePlanId !== publishedPlanId || newerPublished > 0) {
      return failure('A newer revision has been published since this draft was created. Review the current plan and regenerate if needed.');
    }
    if (!settingsMatch(candidate, built.event) || !rosterMatches(candidate, built.input.players)) {
      return { ok: false, gaps: [stalePlanGap()] };
    }
    const source = publishedPlanId ? await tx.roundPlan.findUnique({ where: { id: publishedPlanId }, include }) : null;
    const candidateSlots = candidate.slots.map((slot) => ({ ...slot, team: slot.team as PlanSlot['team'] }));
    if (source) {
      if (candidate.frozenThroughRound !== source.frozenThroughRound) {
        return failure('This draft doesn’t match the rounds completed in the live schedule. Regenerate the remaining rounds, then publish the new draft.');
      }
      const sourcePrefix = new Set(source.slots.filter((slot) => slot.round <= candidate.frozenThroughRound).map(slotKey));
      const candidatePrefix = candidateSlots.filter((slot) => slot.round <= candidate.frozenThroughRound);
      if (candidatePrefix.length !== sourcePrefix.size || candidatePrefix.some((slot) => !sourcePrefix.has(slotKey(slot))) ||
        source.players.some((player) => !player.active && !candidate.players.some((next) => next.registrationId === player.registrationId && !next.active))) {
        return failure('The draft changes frozen rounds or brings back a player who was taken out. Regenerate the remaining rounds from the live schedule.');
      }
    }
    const exceptions = source ? frozenExceptions(source, candidateSlots) : { slots: [], warnings: [] };
    const gaps = verifyPlan({ ...inputFromSnapshot(candidate), approvedFrozenSlots: exceptions.slots }, {
      rounds: candidate.rounds,
      slots: candidateSlots,
    });
    if (gaps.length) return { ok: false, gaps };

    const plan = await tx.roundPlan.update({
      where: { id: candidate.id },
      data: { status: 'PUBLISHED', publishedAt: new Date(), validationWarnings: exceptions.warnings as unknown as Prisma.InputJsonValue },
    });
    await tx.event.update({ where: { id: eventId }, data: { publishedPlanId: plan.id } });
    await tx.auditEvent.create({ data: {
      eventId, actorType: 'ADMIN', actorUserId: audit.actorUserId, action: 'PLAN_PUBLISHED',
      entityType: 'RoundPlan', entityId: plan.id, reason: audit.reason ?? 'Published planner revision',
      beforeState: { publishedPlanId: publishedPlanId ?? null }, afterState: { publishedPlanId: plan.id }, createdAt: audit.now,
    } });
    return { ok: true, plan };
  });
}

export async function regenerateFromRound(
  prisma: PrismaClient,
  eventId: string,
  fromRound: number,
  now: Date,
  sourcePlanId?: string,
  removedRegistrationIds: string[] = [],
  audit: { actorUserId?: string; reason?: string; action?: string } = {},
  selectorPositionOrder?: 'MIRRORED' | 'REVERSED' | 'SAME',
): Promise<GenerateResult> {
  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) throw new Error('event not found');
  const sourceId = sourcePlanId ?? event.publishedPlanId;
  const source = sourceId
    ? await prisma.roundPlan.findFirst({ where: { id: sourceId, eventId }, include: { slots: true, players: true } })
    : null;
  if (!source || source.status !== 'PUBLISHED' || event.publishedPlanId !== source.id) {
    return failure('The source plan is not the active published revision.');
  }
  if (!Number.isInteger(fromRound) || fromRound < 1 || fromRound > source.rounds) {
    return failure(`Choose a round from 1 to ${source.rounds}.`);
  }
  if (fromRound <= source.frozenThroughRound) {
    const played = source.frozenThroughRound === 1 ? 'Round 1 is' : `Rounds 1-${source.frozenThroughRound} are`;
    return failure(`${played} already played and frozen. Regenerate from round ${source.frozenThroughRound + 1} or later.`);
  }

  const built = await buildInput(prisma, eventId);
  if (!built) throw new Error('event not found');
  const changed = fromRound > 1 ? formatChange(source, built.event) : null;
  if (changed) return failure(changed);
  const uniqueRemovedIds = new Set(removedRegistrationIds);
  if (uniqueRemovedIds.size !== removedRegistrationIds.length) {
    return failure('Choose each early leaver only once.');
  }
  const currentPlayers = new Map(built.input.players.map((player) => [player.registrationId, player]));
  const sourcePlayers = new Map(source.players.map((player) => [player.registrationId, player]));
  const removedIds = [...uniqueRemovedIds];
  if (removedIds.some((id) => !currentPlayers.has(id) || !sourcePlayers.has(id) || !playsInRound(sourcePlayers.get(id)!, fromRound))) {
    return failure('Each early leaver must be in the live plan, paid, checked in and still available from the round you chose.');
  }

  const frozenRows = source.slots.filter((slot) => slot.round < fromRound);
  const currentIds = new Set(currentPlayers.keys());
  const frozenIds = new Set(frozenRows.map((slot) => slot.registrationId));
  const retiredIds = [...frozenIds].filter((registrationId) => !currentIds.has(registrationId));
  const played = source.frozenThroughRound;
  const gone = [...new Set(frozenRows.filter((slot) => slot.round > played && !currentIds.has(slot.registrationId)).map((slot) => slot.registrationId))];
  if (gone.length) {
    const names = gone.map((id) => sourcePlayers.get(id)?.playerName ?? 'A former player').join(', ');
    return failure(`${names} can’t stay in the rounds before round ${fromRound}, because they’re no longer checked in. If those rounds have been played, complete them first. Otherwise, update the plan from round ${played + 1}.`);
  }
  const leavesAfter = { ...remainingRounds(source, built.input.players), ...Object.fromEntries(removedIds.map((id) => [id, fromRound - 1])) };
  const inactiveRegistrationIds = [...new Set([
    ...source.players.filter((player) => !player.active).map((player) => player.registrationId),
    ...removedIds,
    ...retiredIds,
  ])];
  const inactiveSnapshots = inactiveRegistrationIds.map((registrationId) => sourcePlayers.get(registrationId));
  if (inactiveSnapshots.some((player) => !player)) {
    return failure('The plan has no saved details for a player who is in a frozen round or was taken out.');
  }
  for (const player of inactiveSnapshots) {
    currentPlayers.set(player!.registrationId, {
      registrationId: player!.registrationId,
      name: player!.playerName,
      bibNumber: player!.bibNumber ?? 0,
      rank1: player!.rank1Position,
      rank2: player!.rank2Position,
      rank3: player!.rank3Position,
      optInExtra: player!.optInExtraPositions,
    });
  }
  const players = [...currentPlayers.values()];
  const input: PlannerInput = {
    ...built.input,
    rounds: source.rounds,
    players,
    inactiveRegistrationIds,
    leavesAfter,
    // Kept as they are while planning. Only completed rounds are saved as frozen.
    frozenThroughRound: fromRound - 1,
  };
  const frozenSlots: PlanSlot[] = frozenRows.map((slot) => ({
    round: slot.round,
    court: slot.court,
    position: slot.position,
    team: slot.team as PlanSlot['team'],
    registrationId: slot.registrationId,
  }));
  const exceptions = frozenExceptions(source, frozenSlots);
  input.approvedFrozenSlots = exceptions.slots;
  const seed = Math.floor(now.getTime() / 1000) % 1_000_000;
  const result = await runGeneration({ input, seed, frozenSlots, fromRound, minimumTotalRounds: source.rounds });
  if (!result.ok) return { ok: false, gaps: result.gaps };

  const plan = await prisma.$transaction(async (tx) => {
    if (!(await lockEvent(tx, eventId))) return null;
    const currentEvent = await tx.event.findUnique({ where: { id: eventId } });
    const currentSource = await tx.roundPlan.findFirst({ where: { id: source.id, status: 'PUBLISHED' } });
    const currentBuilt = await buildInput(tx, eventId);
    if (!currentEvent || currentEvent.publishedPlanId !== source.id || !currentSource ||
      !currentBuilt || !sameEvent(built, currentBuilt) || !sameRoster(built.input, currentBuilt.input)) return null;
    const draft = await saveDraftRevision(
      tx,
      built,
      result.plan,
      seed,
      { sourcePlanId: source.id, frozenThroughRound: played, players, inactiveRegistrationIds, leavesAfter, warnings: exceptions.warnings, selectorPositionOrder: selectorPositionOrder ?? (['REVERSED', 'SAME'].includes(source.selectorPositionOrder) ? source.selectorPositionOrder as 'REVERSED' | 'SAME' : 'MIRRORED') },
    );
    if (audit.actorUserId) await tx.auditEvent.create({ data: {
      eventId, actorType: 'ADMIN', actorUserId: audit.actorUserId, action: audit.action ?? 'PLAN_SUFFIX_REGENERATED',
      entityType: 'RoundPlan', entityId: draft.id, reason: audit.reason ?? `Regenerated rounds from ${fromRound}`,
      beforeState: { sourcePlanId: source.id, fromRound },
      afterState: { planId: draft.id, ...(removedIds.length ? { removedRegistrationIds: removedIds, leaveAfterRound: fromRound - 1 } : {}) }, createdAt: now,
    } });
    return draft;
  });
  if (!plan) return { ok: false, gaps: [stalePlanGap()] };
  return { ok: true, plan };
}

export type RosterReconcileResult =
  | { ok: true; plan: RoundPlan | null }
  | { ok: false; gaps: PlannerGap[] };

export async function reconcileRosterChanges(
  prisma: PrismaClient,
  eventId: string,
  now = new Date(),
  actorUserId?: string,
): Promise<RosterReconcileResult> {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { publishedPlanId: true },
  });
  if (!event?.publishedPlanId) return { ok: true, plan: null };
  const source = await prisma.roundPlan.findUnique({
    where: { id: event.publishedPlanId },
    select: { id: true, rounds: true, frozenThroughRound: true },
  });
  if (!source) return failure('The live schedule no longer exists.');
  if (source.frozenThroughRound >= source.rounds) {
    return failure('Every round is already frozen, so there are no later rounds to update.');
  }
  const fromRound = source.frozenThroughRound + 1;
  return regenerateFromRound(prisma, eventId, fromRound, now, source.id, [], {
    actorUserId, action: 'PLAN_SUFFIX_RECONCILED', reason: `Updated rounds from ${fromRound} for roster changes`,
  });
}

/** After an attendance change is saved: drafts later rounds, but only if who is playing changed. */
export async function updatePlanForRoster(
  prisma: PrismaClient,
  eventId: string,
  actorUserId: string,
  now: Date,
): Promise<PlanningChangeDTO> {
  try {
    const built = await buildInput(prisma, eventId);
    const live = built?.event.publishedPlanId
      ? await prisma.roundPlan.findUnique({ where: { id: built.event.publishedPlanId }, include: { players: true } })
      : null;
    if (!built || !live || rosterMatches(live, built.input.players)) return { draftPlanId: null, gaps: [] };
    const result = await reconcileRosterChanges(prisma, eventId, now, actorUserId);
    return result.ok ? { draftPlanId: result.plan?.id ?? null, gaps: [] } : { draftPlanId: null, gaps: result.gaps };
  } catch {
    return {
      draftPlanId: null,
      gaps: [{ code: 'reconciliation_failed', message: 'The change was saved, but we couldn’t update the plan for later rounds. Update the plan before play continues.' }],
    };
  }
}
