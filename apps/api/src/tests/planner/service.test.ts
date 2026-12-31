import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';
import { completeRound, generateDraftPlan, getPlanPreview, publishPlan, reconcileRosterChanges, regenerateFromRound, updatePlanForRoster } from '../../planner/service';
import { saveManualRoundRevision } from '../../planner/games';
import { removeFromRoster } from '../../roster/service';
import { verifyPlan } from '../../planner/verify';
import { completeRoundsThrough, seedEventWithPlayers } from '../helpers/planner';
import { withdrawPlayer } from '../helpers/roster';

beforeEach(resetDb);

async function inputForEvent(eventId: string, rounds: number) {
  const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
  const registrations = await prisma.registration.findMany({
    where: { eventId, status: 'PAID', checkedInAt: { not: null } },
    orderBy: { bibNumber: 'asc' },
  });
  const [startHour, startMinute] = event.gameStartTime.split(':').map(Number);
  const [endHour, endMinute] = event.endTime.split(':').map(Number);
  return {
    courts: event.courts,
    rounds,
    playMinutes: event.playMinutes,
    changeoverMinutes: event.changeoverMinutes,
    windowMinutes: endHour * 60 + endMinute - startHour * 60 - startMinute,
    rank1Min: event.rank1Min,
    rank2Min: event.rank2Min,
    rank3Min: event.rank3Min,
    players: registrations.map((registration) => ({
      registrationId: registration.id,
      name: `${registration.playerFirstName} ${registration.playerLastName}`,
      bibNumber: registration.bibNumber ?? 0,
      rank1: registration.rank1Position,
      rank2: registration.rank2Position,
      rank3: registration.rank3Position,
      optInExtra: registration.optInExtraPositions,
    })),
  };
}

function orderedSlots(slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }>) {
  return [...slots]
    .sort((a, b) => a.round - b.round || a.court - b.court || a.team - b.team || a.position.localeCompare(b.position) || a.registrationId.localeCompare(b.registrationId))
    .map(({ round, court, position, team, registrationId }) => ({ round, court, position, team, registrationId }));
}

describe('plan service', () => {
  it('generates a draft from checked-in players only and snapshots display fields', async () => {
    const event = await seedEventWithPlayers(29, { courts: 2, checkedIn: 28 });
    const result = await generateDraftPlan(prisma, event.id, 1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.status).toBe('DRAFT');
    expect(await prisma.roundSlot.count({ where: { planId: result.plan.id } })).toBe(2 * 2 * 14);
    const players = await prisma.roundPlanPlayer.findMany({ where: { planId: result.plan.id } });
    expect(players).toHaveLength(28);
    const noShow = await prisma.registration.findFirstOrThrow({ where: { eventId: event.id, checkedInAt: null } });
    expect(players.some((player) => player.registrationId === noShow.id)).toBe(false);
  });

  it('excludes paid legacy age-flagged players from planner selection', async () => {
    const event = await seedEventWithPlayers(29, { courts: 2, checkedIn: 29 });
    await prisma.registration.update({ where: { id: (await prisma.registration.findFirstOrThrow({ where: { eventId: event.id, bibNumber: 1 } })).id }, data: { ageFlagged: true } });

    expect(await getPlanPreview(prisma, event.id)).toMatchObject({ checkedInPlayers: 28 });
    const result = await generateDraftPlan(prisma, event.id, 1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(await prisma.roundPlanPlayer.count({ where: { planId: result.plan.id } })).toBe(28);
  });

  it('does not save a plan when a check-in gap exists', async () => {
    const event = await seedEventWithPlayers(20, { courts: 2, checkedIn: 20 });
    const result = await generateDraftPlan(prisma, event.id, 1);
    expect(result.ok).toBe(false);
    expect(await prisma.roundPlan.count()).toBe(0);
  });

  it('reconciles a paid late arrival only after the frozen prefix and returns exact gaps without changing attendance when infeasible', async () => {
    const event = await seedEventWithPlayers(30, { courts: 2, checkedIn: 30, rank1Min: 1, rank2Min: 0, rank3Min: 0 });
    const first = await generateDraftPlan(prisma, event.id, 1);
    if (!first.ok) throw new Error('setup failed');
    if (!(await publishPlan(prisma, event.id, first.plan.id)).ok) throw new Error('publish failed');
    const completed = await completeRound(prisma, event.id, first.plan.id, 1, new Date());
    if (!completed.ok) throw new Error('complete failed');
    const prefix = await prisma.roundSlot.findMany({ where: { planId: completed.plan.id, round: 1 } });
    const late = await prisma.registration.create({ data: {
      eventId: event.id, playerFirstName: 'Late', playerLastName: 'Arrival', playerNameNormalized: 'late arrival',
      dateOfBirth: new Date('2012-04-02T00:00:00Z'), parentName: 'Parent', parentEmail: 'late@example.com',
      parentMobile: '0400000000', memberAssociation: 'MENA', rank1Position: 'GS', eligibilityConfirmedAt: new Date(),
      amountCents: 3500, policyReference: 'x', expiresAt: new Date(Date.now() + 86400000), status: 'PAID',
      checkedInAt: new Date(), bibNumber: 31,
    } });

    const reconciled = await reconcileRosterChanges(prisma, event.id, new Date());

    expect(reconciled.ok).toBe(true);
    if (!reconciled.ok || !reconciled.plan) return;
    expect(reconciled.plan).toMatchObject({ status: 'DRAFT', sourcePlanId: completed.plan.id, frozenThroughRound: 1 });
    expect(orderedSlots(await prisma.roundSlot.findMany({ where: { planId: reconciled.plan.id, round: 1 } }))).toEqual(orderedSlots(prefix));
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: late.id } })).checkedInAt).toBeTruthy();

    await prisma.event.update({ where: { id: event.id }, data: { endTime: '09:10' } });
    const infeasible = await reconcileRosterChanges(prisma, event.id, new Date());
    expect(infeasible.ok).toBe(false);
    if (!infeasible.ok) expect(infeasible.gaps.length).toBeGreaterThan(0);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: late.id } })).checkedInAt).toBeTruthy();
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).publishedPlanId).toBe(completed.plan.id);
  });

  it('creates a new verified draft revision and preserves the played prefix', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28 });
    const first = await generateDraftPlan(prisma, event.id, 1);
    if (!first.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, first.plan.id);
    expect(published.ok).toBe(true);
    if (!published.ok) return;

    const before = await prisma.roundSlot.findMany({ where: { planId: first.plan.id, round: 1 } });
    const beforePlayers = await prisma.roundPlanPlayer.findMany({ where: { planId: first.plan.id }, orderBy: { registrationId: 'asc' } });
    const regenerated = await regenerateFromRound(prisma, event.id, 2, new Date(), first.plan.id);
    expect(regenerated.ok).toBe(true);
    if (!regenerated.ok) return;

    expect(regenerated.plan.id).not.toBe(first.plan.id);
    expect(regenerated.plan.revision).toBe(first.plan.revision + 1);
    expect(regenerated.plan.sourcePlanId).toBe(first.plan.id);
    expect(regenerated.plan.status).toBe('DRAFT');
    expect((await prisma.roundPlan.findUniqueOrThrow({ where: { id: first.plan.id } })).status).toBe('PUBLISHED');

    const after = await prisma.roundSlot.findMany({ where: { planId: regenerated.plan.id, round: 1 } });
    expect(orderedSlots(after)).toEqual(orderedSlots(before));
    expect(await prisma.roundPlanPlayer.findMany({ where: { planId: regenerated.plan.id }, orderBy: { registrationId: 'asc' } })).toEqual(
      expect.arrayContaining(beforePlayers.map((player) => expect.objectContaining({ registrationId: player.registrationId, playerName: player.playerName, bibNumber: player.bibNumber }))),
    );
    const plan = await prisma.roundPlan.findUniqueOrThrow({ where: { id: regenerated.plan.id }, include: { slots: true } });
    expect(verifyPlan(await inputForEvent(event.id, plan.rounds), plan as any)).toEqual([]);
  });

  it('completes only the next round in a new immutable published revision', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, draft.plan.id);
    if (!published.ok) throw new Error('publish setup failed');
    const sourceSlots = orderedSlots(await prisma.roundSlot.findMany({ where: { planId: published.plan.id } }));

    const completed = await completeRound(prisma, event.id, published.plan.id, 1, new Date('2027-09-12T00:10:00Z'));

    expect(completed.ok).toBe(true);
    if (!completed.ok) return;
    expect(completed.plan).toMatchObject({ status: 'PUBLISHED', revision: published.plan.revision + 1, sourcePlanId: published.plan.id, frozenThroughRound: 1 });
    expect(orderedSlots(await prisma.roundSlot.findMany({ where: { planId: completed.plan.id } }))).toEqual(sourceSlots);
    expect((await prisma.roundPlan.findUniqueOrThrow({ where: { id: published.plan.id } })).frozenThroughRound).toBe(0);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).publishedPlanId).toBe(completed.plan.id);

    const outOfOrder = await completeRound(prisma, event.id, completed.plan.id, 1);
    expect(outOfOrder).toMatchObject({ ok: false, reason: 'invalid_round' });
  });

  it('completes a played round after a late arrival, then drafts only later rounds', async () => {
    const event = await seedEventWithPlayers(31, { courts: 2, checkedIn: 30 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok || !(await publishPlan(prisma, event.id, draft.plan.id)).ok) throw new Error('setup failed');
    expect(await getPlanPreview(prisma, event.id)).toMatchObject({ rosterChanged: false });
    await prisma.registration.updateMany({ where: { eventId: event.id, checkedInAt: null }, data: { checkedInAt: new Date(), bibNumber: 31 } });
    expect(await getPlanPreview(prisma, event.id)).toMatchObject({ rosterChanged: true });

    const completed = await completeRound(prisma, event.id, draft.plan.id, 1);
    if (!completed.ok) throw new Error(completed.message);
    const updated = await updatePlanForRoster(prisma, event.id, (await prisma.staffUser.create({ data: { email: 'a@example.test' } })).id, new Date());
    expect(updated.gaps).toEqual([]);
    const roundOne = async (planId: string) => orderedSlots(await prisma.roundSlot.findMany({ where: { planId, round: 1 } }));
    expect(await roundOne(updated.draftPlanId!)).toEqual(await roundOne(draft.plan.id));
    expect((await publishPlan(prisma, event.id, updated.draftPlanId!)).ok).toBe(true);
    expect(await getPlanPreview(prisma, event.id)).toMatchObject({ rosterChanged: false });
  });

  it('leaves the plan alone when a removed player was never playing', async () => {
    const event = await seedEventWithPlayers(31, { courts: 2, checkedIn: 30 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok || !(await publishPlan(prisma, event.id, draft.plan.id)).ok) throw new Error('setup failed');
    const admin = await prisma.staffUser.create({ data: { email: 'a@example.test' } });
    const noShow = await prisma.registration.findFirstOrThrow({ where: { eventId: event.id, checkedInAt: null } });
    await removeFromRoster(prisma, event.id, noShow.id, { reason: 'Did not arrive', note: null }, admin.id, event.eventDate);

    expect(await updatePlanForRoster(prisma, event.id, admin.id, new Date())).toEqual({ draftPlanId: null, gaps: [] });
    expect(await prisma.roundPlan.count({ where: { eventId: event.id } })).toBe(1);
  });

  it('keeps a live plan usable after event edits, except a change of courts or game length', async () => {
    const event = await seedEventWithPlayers(30, { courts: 2, checkedIn: 30 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok || !(await publishPlan(prisma, event.id, draft.plan.id)).ok) throw new Error('setup failed');
    const edit = (data: Record<string, unknown>) => prisma.event.update({ where: { id: event.id }, data });
    const manual = async (planId: string) => {
      const slots = (await prisma.roundSlot.findMany({ where: { planId, round: 2 } })).map(({ id: _id, planId: _planId, team, ...slot }) => ({ ...slot, team: team as 0 | 1 }));
      return saveManualRoundRevision(prisma, event.id, 2, { sourcePlanId: planId, slots, overrideWarnings: true }, new Date());
    };
    await edit({ name: 'Renamed', venue: 'New venue', gameStartTime: '09:10', endTime: '11:30' });
    const completed = await completeRound(prisma, event.id, draft.plan.id, 1);
    if (!completed.ok) throw new Error(completed.message);
    const rebuilt = await regenerateFromRound(prisma, event.id, 2, new Date());
    if (!rebuilt.ok) throw new Error(JSON.stringify(rebuilt.gaps));
    expect((await publishPlan(prisma, event.id, rebuilt.plan.id)).ok).toBe(true);

    await edit({ endTime: '09:20' });
    const late = await regenerateFromRound(prisma, event.id, 2, new Date());
    expect(late.ok ? [] : late.gaps).toEqual([expect.objectContaining({ code: 'time_window' })]);
    const edited = await manual(rebuilt.plan.id);
    if (!edited.ok) throw new Error(JSON.stringify(edited.errors));
    expect(edited.plan).toMatchObject({ windowMinutes: 10, validationWarnings: expect.arrayContaining([expect.objectContaining({ code: 'time_window' })]) });

    await edit({ endTime: '12:00', courts: 1 });
    const refused = await regenerateFromRound(prisma, event.id, 2, new Date());
    expect(refused.ok ? '' : refused.gaps[0].message).toMatch(/uses 2 courts.*change the settings back/);
    expect(await manual(edited.plan.id)).toMatchObject({ ok: false, reason: 'invalid_plan', errors: [{ message: expect.stringMatching(/uses 2 courts/) }] });
    expect((await completeRound(prisma, event.id, edited.plan.id, 2)).ok).toBe(true);
  });

  it('does not publish a draft after the checked-in roster changes', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok) throw new Error('setup failed');
    await prisma.registration.updateMany({
      where: { eventId: event.id, bibNumber: 1 },
      data: { checkedInAt: null },
    });
    const published = await publishPlan(prisma, event.id, draft.plan.id);
    expect(published.ok).toBe(false);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).publishedPlanId).toBeNull();
    expect((await prisma.roundPlan.findUniqueOrThrow({ where: { id: draft.plan.id } })).status).toBe('DRAFT');
  });

  it('publishing the current published revision again is idempotent', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok) throw new Error('setup failed');
    const first = await publishPlan(prisma, event.id, draft.plan.id);
    const second = await publishPlan(prisma, event.id, draft.plan.id);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) expect(second.plan.publishedAt).toEqual(first.plan.publishedAt);
  });

  it('keeps a legacy shorter whistle window valid after adopting finish time as the playing-window end', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28, rank1Min: 1, rank2Min: 0, rank3Min: 0 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok) throw new Error(JSON.stringify(draft));
    expect((await publishPlan(prisma, event.id, draft.plan.id)).ok).toBe(true);
    // Existing deployments stored first-to-last-whistle (150m); the new end time
    // expands the window to 180m while preserving the same game start.
    await prisma.roundPlan.update({ where: { id: draft.plan.id }, data: { windowMinutes: 150 } });
    const result = await regenerateFromRound(prisma, event.id, 2, new Date(), draft.plan.id);
    expect(result.ok, JSON.stringify(result)).toBe(true);
  });

  it('accepts an existing plan window that is shorter than the new start-to-finish window', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28, rank1Min: 1, rank2Min: 0, rank3Min: 0 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, draft.plan.id);
    if (!published.ok) throw new Error('publish setup failed');
    // The legacy whistle interval was 150 minutes; the new start-to-finish interval is 180.
    await prisma.roundPlan.update({ where: { id: published.plan.id }, data: { windowMinutes: 150 } });
    const refreshed = await regenerateFromRound(prisma, event.id, 2, new Date(), published.plan.id);
    expect(refreshed.ok, JSON.stringify(refreshed)).toBe(true);
  });

  it('rejects a late arrival that cannot fit the frozen prefix and leaves the published revision unchanged', async () => {
    const event = await seedEventWithPlayers(30, { courts: 2, checkedIn: 30, rank1Min: 1, rank2Min: 0, rank3Min: 0 });
    await prisma.event.update({ where: { id: event.id }, data: { endTime: '09:28' } });
    const first = await generateDraftPlan(prisma, event.id, 1);
    if (!first.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, first.plan.id);
    if (!published.ok) throw new Error('publish setup failed');
    const frozenBefore = await prisma.roundSlot.findMany({ where: { planId: first.plan.id, round: { lt: 3 } } });
    const late = await prisma.registration.create({
      data: {
        eventId: event.id, playerFirstName: 'Late', playerLastName: 'Arrival', playerNameNormalized: 'late arrival',
        dateOfBirth: new Date('2011-04-02T00:00:00Z'), parentName: 'Parent', parentEmail: 'late@example.com',
        parentMobile: '0400000000', memberAssociation: 'MENA', rank1Position: 'GS', eligibilityConfirmedAt: new Date(),
        amountCents: 3500, policyReference: 'x', expiresAt: new Date(Date.now() + 86400000), status: 'PAID',
        checkedInAt: new Date(), bibNumber: 31,
      },
    });

    const result = await regenerateFromRound(prisma, event.id, 3, new Date(), first.plan.id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.gaps.length).toBeGreaterThan(0);
    expect(await prisma.roundPlan.count({ where: { eventId: event.id } })).toBe(1);
    expect((await prisma.roundPlan.findUniqueOrThrow({ where: { id: first.plan.id } })).status).toBe('PUBLISHED');
    expect(orderedSlots(await prisma.roundSlot.findMany({ where: { planId: first.plan.id, round: { lt: 3 } } })))
      .toEqual(orderedSlots(frozenBefore));
    expect(late.status).toBe('PAID');
  });

  it('freezes played rounds and excludes a withdrawn player from the regenerated suffix', async () => {
    const event = await seedEventWithPlayers(30, { courts: 2, checkedIn: 30, rank1Min: 1, rank2Min: 0, rank3Min: 0 });
    const original = await generateDraftPlan(prisma, event.id, 1);
    if (!original.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, original.plan.id);
    if (!published.ok) throw new Error('publish setup failed');
    const frozenBefore = await prisma.roundSlot.findMany({ where: { planId: original.plan.id, round: { lt: 3 } } });
    const departing = await prisma.registration.findFirstOrThrow({ where: { eventId: event.id, status: 'PAID' }, orderBy: { playerFirstName: 'asc' } });
    await prisma.registration.update({ where: { id: departing.id }, data: { status: 'WITHDRAWN', checkedInAt: null, bibNumber: null } });

    const refused = await regenerateFromRound(prisma, event.id, 3, new Date(1_000_000), original.plan.id);
    expect(refused.ok ? '' : refused.gaps[0].message).toMatch(/can’t stay in the rounds before round 3.*complete them first.*from round 1/);
    const playedId = await completeRoundsThrough(event.id, 2);
    const regenerated = await regenerateFromRound(prisma, event.id, 3, new Date(1_000_000), playedId);
    expect(regenerated.ok).toBe(true);
    if (!regenerated.ok) return;
    const revision = await prisma.roundPlan.findUniqueOrThrow({ where: { id: regenerated.plan.id }, include: { slots: true, players: true } });
    expect(revision.slots.some((slot) => slot.registrationId === departing.id && slot.round >= 3)).toBe(false);
    expect(orderedSlots(revision.slots.filter((slot) => slot.round < 3))).toEqual(orderedSlots(frozenBefore));
    const snapshotInput = {
      courts: revision.courts,
      rounds: revision.rounds,
      playMinutes: revision.playMinutes,
      changeoverMinutes: revision.changeoverMinutes,
      windowMinutes: revision.windowMinutes,
      rank1Min: revision.rank1Min,
      rank2Min: revision.rank2Min,
      rank3Min: revision.rank3Min,
      frozenThroughRound: revision.frozenThroughRound,
      inactiveRegistrationIds: revision.players.filter((player) => !player.active).map((player) => player.registrationId),
      players: revision.players.map((player) => ({
        registrationId: player.registrationId,
        name: player.playerName,
        bibNumber: player.bibNumber ?? 0,
        rank1: player.rank1Position,
        rank2: player.rank2Position,
        rank3: player.rank3Position,
        optInExtra: player.optInExtraPositions,
      })),
    };
    expect(verifyPlan(snapshotInput, revision as any)).toEqual([]);
  });

  it('keeps a withdrawn player in the frozen snapshot but excludes them from future rounds', async () => {
    const event = await seedEventWithPlayers(30, { courts: 2, checkedIn: 30, rank1Min: 1, rank2Min: 0, rank3Min: 0 });
    await prisma.registration.updateMany({ where: { eventId: event.id }, data: { optInExtraPositions: true } });
    const first = await generateDraftPlan(prisma, event.id, 1);
    if (!first.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, first.plan.id);
    if (!published.ok) throw new Error('publish setup failed');

    const previousSlots = await prisma.roundSlot.findMany({ where: { planId: first.plan.id, round: { lt: 3 } } });
    const playedRegistrationId = previousSlots[0].registrationId;
    await withdrawPlayer(event.id, playedRegistrationId);
    const regenerated = await regenerateFromRound(prisma, event.id, 3, new Date(), await completeRoundsThrough(event.id, 2));
    expect(regenerated.ok).toBe(true);
    if (!regenerated.ok) return;

    const revision = await prisma.roundPlan.findUniqueOrThrow({ where: { id: regenerated.plan.id }, include: { slots: true, players: true } });
    expect(revision.slots.some((slot) => slot.registrationId === playedRegistrationId && slot.round >= 3)).toBe(false);
    expect(revision.players.find((player) => player.registrationId === playedRegistrationId)?.active).toBe(false);
    expect(orderedSlots(revision.slots.filter((slot) => slot.round < 3))).toEqual(orderedSlots(previousSlots));
    const snapshotInput = {
      courts: revision.courts,
      rounds: revision.rounds,
      playMinutes: revision.playMinutes,
      changeoverMinutes: revision.changeoverMinutes,
      windowMinutes: revision.windowMinutes,
      rank1Min: revision.rank1Min,
      rank2Min: revision.rank2Min,
      rank3Min: revision.rank3Min,
      frozenThroughRound: revision.frozenThroughRound,
      inactiveRegistrationIds: revision.players.filter((player) => !player.active).map((player) => player.registrationId),
      players: revision.players.map((player) => ({
        registrationId: player.registrationId,
        name: player.playerName,
        bibNumber: player.bibNumber ?? 0,
        rank1: player.rank1Position,
        rank2: player.rank2Position,
        rank3: player.rank3Position,
        optInExtra: player.optInExtraPositions,
      })),
    };
    expect(verifyPlan(snapshotInput, revision as any)).toEqual([]);
  });

  it('rebuilds the suffix without assigning a selected early leaver or mutating registration history', async () => {
    const event = await seedEventWithPlayers(30, { courts: 2, checkedIn: 30, rank1Min: 1, rank2Min: 0, rank3Min: 0 });
    await prisma.registration.updateMany({ where: { eventId: event.id }, data: { optInExtraPositions: true } });
    const draft = await generateDraftPlan(prisma, event.id, 31);
    if (!draft.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, draft.plan.id);
    if (!published.ok) throw new Error('publish setup failed');
    const sourceSlots = await prisma.roundSlot.findMany({ where: { planId: published.plan.id } });
    const removedId = sourceSlots.find((slot) => slot.round === 1 && sourceSlots.some((later) => later.round >= 2 && later.registrationId === slot.registrationId))?.registrationId;
    expect(removedId).toBeTruthy();
    const registrationBefore = await prisma.registration.findUniqueOrThrow({ where: { id: removedId! } });
    const prefixBefore = orderedSlots(sourceSlots.filter((slot) => slot.round < 2));

    const rebuilt = await regenerateFromRound(prisma, event.id, 2, new Date('2027-09-12T01:00:00Z'), published.plan.id, [removedId!]);

    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    const revision = await prisma.roundPlan.findUniqueOrThrow({ where: { id: rebuilt.plan.id }, include: { slots: true, players: true } });
    expect(revision.status).toBe('DRAFT');
    expect(revision.frozenThroughRound).toBe(0);
    expect(revision.players.find((player) => player.registrationId === removedId)?.leavesAfterRound).toBe(1);
    expect(orderedSlots(revision.slots.filter((slot) => slot.round < 2))).toEqual(prefixBefore);
    expect(revision.slots.some((slot) => slot.registrationId === removedId && slot.round >= 2)).toBe(false);
    expect(revision.players.find((player) => player.registrationId === removedId)?.active).toBe(false);
    const registrationAfter = await prisma.registration.findUniqueOrThrow({ where: { id: removedId! } });
    expect(registrationAfter).toMatchObject({ status: registrationBefore.status, bibNumber: registrationBefore.bibNumber, checkedInAt: registrationBefore.checkedInAt });
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).publishedPlanId).toBe(published.plan.id);
    const republished = await publishPlan(prisma, event.id, rebuilt.plan.id);
    expect(republished.ok, JSON.stringify(republished)).toBe(true);
    if (!republished.ok) return;
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).publishedPlanId).toBe(republished.plan.id);
  });

  it('keeps a player who leaves after round 3 playing until then, whatever is rebuilt in between', async () => {
    const event = await seedEventWithPlayers(40, { courts: 2, checkedIn: 40 });
    await prisma.registration.updateMany({ where: { eventId: event.id }, data: { optInExtraPositions: true } });
    await prisma.event.update({ where: { id: event.id }, data: { rank1Min: 3 } });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok || !(await publishPlan(prisma, event.id, draft.plan.id)).ok) throw new Error('setup failed');
    expect(draft.plan.rounds).toBeGreaterThanOrEqual(5);
    const load = (id: string) => prisma.roundPlan.findUniqueOrThrow({ where: { id }, include: { slots: true, players: true } });
    const original = await load(draft.plan.id);
    const leaverId = original.slots.find((slot) => slot.round === 2 && original.slots.some((later) => later.round > 3 && later.registrationId === slot.registrationId))!.registrationId;
    const rounds = async (id: string) => (await load(id)).slots.filter((slot) => slot.registrationId === leaverId).map((slot) => slot.round);

    const planned = await regenerateFromRound(prisma, event.id, 4, new Date(), draft.plan.id, [leaverId]);
    if (!planned.ok) throw new Error(JSON.stringify(planned.gaps));
    expect(planned.plan.frozenThroughRound).toBe(0);
    const live = await publishPlan(prisma, event.id, planned.plan.id);
    if (!live.ok) throw new Error(JSON.stringify(live.gaps));
    expect(await rounds(live.plan.id)).toContain(2);
    expect(Math.max(...await rounds(live.plan.id))).toBeLessThanOrEqual(3);
    expect(await getPlanPreview(prisma, event.id)).toMatchObject({ rosterChanged: false });

    // Rounds 2 and 3 are still open: an edit and a rebuild both work, and neither schedules the leaver after round 3.
    const playedId = await completeRoundsThrough(event.id, 1);
    const rebuilt = await regenerateFromRound(prisma, event.id, 2, new Date(), playedId);
    if (!rebuilt.ok) throw new Error(JSON.stringify(rebuilt.gaps));
    expect((await publishPlan(prisma, event.id, rebuilt.plan.id)).ok).toBe(true);
    expect((await rounds(rebuilt.plan.id)).some((round) => round === 2 || round === 3)).toBe(true);
    expect(Math.max(...await rounds(rebuilt.plan.id))).toBeLessThanOrEqual(3);
    const seat = (slot: { court: number; position: string; team: number }) => `${slot.court}:${slot.position}:${slot.team}`;
    const seatIn = async (id: string, round: number) => {
      const slot = (await load(id)).slots.find((candidate) => candidate.round === round && candidate.registrationId === leaverId);
      return slot && seat(slot);
    };
    // Puts the leaver in a seat they don't already have, swapping if they're playing that round.
    const place = async (round: number) => {
      const slots = (await load(rebuilt.plan.id)).slots.filter((slot) => slot.round === round)
        .map(({ court, position, team, registrationId }) => ({ round, court, position, team: team as 0 | 1, registrationId }));
      const own = slots.find((slot) => slot.registrationId === leaverId);
      const target = slots.find((slot) => slot.registrationId !== leaverId)!;
      if (own) own.registrationId = target.registrationId;
      target.registrationId = leaverId;
      return { target: seat(target), result: await saveManualRoundRevision(prisma, event.id, round, { sourcePlanId: rebuilt.plan.id, slots, overrideWarnings: true }, new Date()) };
    };
    expect((await place(4)).result).toMatchObject({ ok: false, reason: 'invalid_plan', errors: [{ message: expect.stringMatching(/isn’t playing but is in round 4/) }] });
    const seatBefore = await seatIn(rebuilt.plan.id, 3);
    const { target, result: edited } = await place(3);
    if (!edited.ok) throw new Error(JSON.stringify(edited.errors));
    expect(target).not.toBe(seatBefore);
    expect(await seatIn(edited.plan.id, 3)).toBe(target);

    // Leaving sooner than planned counts as a change of who is playing.
    await prisma.registration.update({ where: { id: leaverId }, data: { checkedInAt: null } });
    expect(await getPlanPreview(prisma, event.id)).toMatchObject({ rosterChanged: true });
    const gone = await reconcileRosterChanges(prisma, event.id, new Date());
    if (!gone.ok) throw new Error(JSON.stringify(gone.gaps));
    expect((await rounds(gone.plan!.id)).every((round) => round === 1)).toBe(true);
    expect((await publishPlan(prisma, event.id, gone.plan!.id)).ok).toBe(true);
  });

  it('records that a player resting in every later round is leaving, so a rebuild cannot schedule them', async () => {
    const event = await seedEventWithPlayers(40, { courts: 2, checkedIn: 40 });
    await prisma.registration.updateMany({ where: { eventId: event.id }, data: { optInExtraPositions: true } });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok || !(await publishPlan(prisma, event.id, draft.plan.id)).ok) throw new Error('setup failed');
    const slots = await prisma.roundSlot.findMany({ where: { planId: draft.plan.id } });
    const last = draft.plan.rounds;
    const playing = new Set(slots.filter((slot) => slot.round === last).map((slot) => slot.registrationId));
    const restingId = slots.find((slot) => !playing.has(slot.registrationId))!.registrationId;

    const rebuilt = await regenerateFromRound(prisma, event.id, last, new Date(), draft.plan.id, [restingId]);
    if (!rebuilt.ok) throw new Error(JSON.stringify(rebuilt.gaps));
    expect(await prisma.roundPlanPlayer.findUniqueOrThrow({ where: { planId_registrationId: { planId: rebuilt.plan.id, registrationId: restingId } } }))
      .toMatchObject({ active: false, leavesAfterRound: last - 1 });
    expect((await publishPlan(prisma, event.id, rebuilt.plan.id)).ok).toBe(true);

    // A later rebuild that doesn't name them still leaves them out.
    const later = await regenerateFromRound(prisma, event.id, last, new Date(), rebuilt.plan.id);
    if (!later.ok) throw new Error(JSON.stringify(later.gaps));
    expect(await prisma.roundPlanPlayer.findUniqueOrThrow({ where: { planId_registrationId: { planId: later.plan.id, registrationId: restingId } } }))
      .toMatchObject({ active: false, leavesAfterRound: last - 1 });
    expect(await prisma.roundSlot.count({ where: { planId: { in: [rebuilt.plan.id, later.plan.id] }, round: { gte: last }, registrationId: restingId } })).toBe(0);
  });

  it('leaves early leavers out of the preview minimum, as generating a plan does', async () => {
    const event = await seedEventWithPlayers(29, { courts: 2, checkedIn: 29, rank1Min: 1 });
    await prisma.registration.updateMany({ where: { eventId: event.id }, data: { optInExtraPositions: true } });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok || !(await publishPlan(prisma, event.id, draft.plan.id)).ok) throw new Error('setup failed');
    expect(await getPlanPreview(prisma, event.id)).toMatchObject({ minimumRounds: 3 });

    const leaver = await prisma.registration.findFirstOrThrow({ where: { eventId: event.id, bibNumber: 29 } });
    const rebuilt = await regenerateFromRound(prisma, event.id, 1, new Date(), draft.plan.id, [leaver.id]);
    if (!rebuilt.ok || !(await publishPlan(prisma, event.id, rebuilt.plan.id)).ok) throw new Error('rebuild failed');
    expect(await getPlanPreview(prisma, event.id)).toMatchObject({ checkedInPlayers: 29, minimumRounds: 2 });
  });

  it('does not create a suffix draft when early leavers make the remaining roster too small', async () => {
    const event = await seedEventWithPlayers(30, { courts: 2, checkedIn: 30, rank1Min: 1, rank2Min: 0, rank3Min: 0 });
    await prisma.registration.updateMany({ where: { eventId: event.id }, data: { optInExtraPositions: true } });
    const draft = await generateDraftPlan(prisma, event.id, 41);
    if (!draft.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, draft.plan.id);
    if (!published.ok) throw new Error('publish setup failed');
    const removedIds = (await prisma.roundPlanPlayer.findMany({ where: { planId: published.plan.id }, take: 3 })).map((player) => player.registrationId);

    const rebuilt = await regenerateFromRound(prisma, event.id, 2, new Date(), published.plan.id, removedIds);

    expect(rebuilt.ok).toBe(false);
    expect(await prisma.roundPlan.count({ where: { eventId: event.id } })).toBe(1);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).publishedPlanId).toBe(published.plan.id);
    expect(await prisma.registration.count({ where: { id: { in: removedIds }, status: 'PAID' } })).toBe(3);
  });

  it('returns the published plan when two admins publish the same draft concurrently', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28 });
    const draft = await generateDraftPlan(prisma, event.id, 1);
    if (!draft.ok) throw new Error('setup failed');
    const [first, second] = await Promise.all([publishPlan(prisma, event.id, draft.plan.id), publishPlan(prisma, event.id, draft.plan.id)]);
    expect(first.ok, JSON.stringify(first)).toBe(true);
    expect(second.ok, JSON.stringify(second)).toBe(true);
    if (first.ok && second.ok) expect(second.plan.id).toBe(first.plan.id);
  });

  it('refuses to regenerate rounds that are already frozen', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28 });
    const first = await generateDraftPlan(prisma, event.id, 1);
    if (!first.ok) throw new Error('setup failed');
    if (!(await publishPlan(prisma, event.id, first.plan.id)).ok) throw new Error('publish setup failed');
    const rebuilt = await regenerateFromRound(prisma, event.id, 2, new Date(), await completeRoundsThrough(event.id, 1));
    if (!rebuilt.ok) throw new Error('regenerate setup failed');
    const published = await publishPlan(prisma, event.id, rebuilt.plan.id);
    if (!published.ok) throw new Error('republish setup failed');
    const countBefore = await prisma.roundPlan.count({ where: { eventId: event.id } });

    const result = await regenerateFromRound(prisma, event.id, 1, new Date(), published.plan.id);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.gaps[0].message).toMatch(/round 1 is already played and frozen/i);
    expect(await prisma.roundPlan.count({ where: { eventId: event.id } })).toBe(countBefore);
  });

  it('regenerates from the active published revision when no source is given', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28 });
    const first = await generateDraftPlan(prisma, event.id, 1);
    if (!first.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, first.plan.id);
    if (!published.ok) throw new Error('publish setup failed');
    const result = await regenerateFromRound(prisma, event.id, 2, new Date());
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (result.ok) expect(result.plan.sourcePlanId).toBe(published.plan.id);
  });

  it('refuses an invalid regeneration round without changing the source revision', async () => {
    const event = await seedEventWithPlayers(28, { courts: 2, checkedIn: 28 });
    const first = await generateDraftPlan(prisma, event.id, 1);
    if (!first.ok) throw new Error('setup failed');
    const published = await publishPlan(prisma, event.id, first.plan.id);
    if (!published.ok) throw new Error('publish setup failed');
    const result = await regenerateFromRound(prisma, event.id, first.plan.rounds + 1, new Date(), first.plan.id);
    expect(result.ok).toBe(false);
    expect(await prisma.roundPlan.count({ where: { eventId: event.id } })).toBe(1);
    expect((await prisma.roundPlan.findUniqueOrThrow({ where: { id: first.plan.id } })).status).toBe('PUBLISHED');
  });
});
