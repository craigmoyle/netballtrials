import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Link, useBlocker, useSearchParams } from 'react-router-dom';
import { measureOpponentVariety, playsInRound, POSITIONS, type EventCourtColorDTO, type EventDTO, type GamePlayerDTO, type ManualRoundInputDTO, type ManualSuffixInputDTO, type PlanRevisionSummaryDTO, type PlannerGapDTO, type RoundPlanDTO, type RoundPlanPlayerDTO, type RoundSlotDTO, type PlanSlotInputDTO } from '@netball-trials/types';
import { ApiError, type ApiClient as Client } from '../api/client';
import { useUnsavedSignOut } from '../useUnsavedSignOut';
import { GAME_VIEWS, gameViewFromSearch, type GameView } from './game-views';
import { colorFor, PlayerReferenceReport, PlayerStatisticsReport } from './PlayerReports';

type ViewMode = GameView;
type DisplayPlayer = { playerName: string; bibNumber: number | null };

const POSITION_INDEX = new Map(POSITIONS.map((position, index) => [position, index]));
function slotKey(slot: { round: number; court: number; position: string; team: number }): string {
  return `${slot.round}:${slot.court}:${slot.position}:${slot.team}`;
}

function planSlot(slot: RoundSlotDTO): PlanSlotInputDTO {
  return { round: slot.round, court: slot.court, position: slot.position, team: slot.team === 0 ? 0 : 1, registrationId: slot.registrationId };
}

function sortedSlots(slots: PlanSlotInputDTO[]): PlanSlotInputDTO[] {
  return [...slots].sort((a, b) => a.round - b.round || a.court - b.court || POSITION_INDEX.get(a.position)! - POSITION_INDEX.get(b.position)! || a.team - b.team);
}


export function FullGameListPage({ client, eventId }: { client: Client; eventId: string }) {
  return <EventGameList key={eventId} client={client} eventId={eventId} />;
}

function EventGameList({ client, eventId }: { client: Client; eventId: string }) {
  const mounted = useRef(false);
  const promptedLocation = useRef<string | null>(null);
  const [event, setEvent] = useState<EventDTO | null>(null);
  const [plan, setPlan] = useState<RoundPlanDTO | null>(null);
  const [checkedIn, setCheckedIn] = useState<GamePlayerDTO[]>([]);
  const [revisions, setRevisions] = useState<PlanRevisionSummaryDTO[]>([]);
  const [courtColors, setCourtColors] = useState<EventCourtColorDTO[]>([]);
  const [historyPlan, setHistoryPlan] = useState<RoundPlanDTO | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedRound, setSelectedRound] = useState(1);
  const [teamViewRound, setTeamViewRound] = useState<number | 'all'>('all');
  const [searchParams, setSearchParams] = useSearchParams();
  const viewMode = gameViewFromSearch(searchParams.toString());
  function setViewMode(view: ViewMode) {
    const next = new URLSearchParams(searchParams);
    if (view === 'team') next.delete('view');
    else next.set('view', view);
    setSearchParams(next, { replace: true });
  }
  const [editing, setEditing] = useState(false);
  const [editedSlots, setEditedSlots] = useState<PlanSlotInputDTO[]>([]);
  const [playerToMove, setPlayerToMove] = useState('');
  const [destinationSlot, setDestinationSlot] = useState('');
  const [draggingRegistrationId, setDraggingRegistrationId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const dropTargetRef = useRef<string | null>(null);
  const autoScrollFrame = useRef<number | null>(null);
  const pointerDrag = useRef<{ registrationId: string; pointerId: number; x: number; y: number; moved: boolean } | null>(null);
  const moveControlsRef = useRef<HTMLDetailsElement | null>(null);
  const suppressMoveClick = useRef(false);
  const [warnings, setWarnings] = useState<PlannerGapDTO[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [stalePlan, setStalePlan] = useState(false);
  const [earlyLeaverPanelOpen, setEarlyLeaverPanelOpen] = useState(false);
  const [suffixFromRound, setSuffixFromRound] = useState(1);
  const [earlyLeaverIds, setEarlyLeaverIds] = useState<string[]>([]);
  const [suffixEditing, setSuffixEditing] = useState(false);
  const [editedSuffixSlots, setEditedSuffixSlots] = useState<PlanSlotInputDTO[]>([]);
  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    setEvent(null);
    setPlan(null);
    setCheckedIn([]);
    setRevisions([]);
    setCourtColors([]);
    setHistoryPlan(null);
    setHistoryOpen(false);
    setSelectedRound(1);
    setTeamViewRound('all');
    setEditing(false);
    setEditedSlots([]);
    setPlayerToMove('');
    setDestinationSlot('');
    setWarnings([]);
    setActionError(null);
    setSavedMessage(null);
    setStalePlan(false);
    setEarlyLeaverPanelOpen(false);
    setSuffixFromRound(1);
    setEarlyLeaverIds([]);
    setSuffixEditing(false);
    setEditedSuffixSlots([]);
    setDraftMessage(null);
    setBusy(false);
    Promise.all([
      client.getEvent(eventId),
      client.getPublishedPlan(eventId),
      client.getGameRoster(eventId),
      client.getPlanRevisions(eventId),
      client.getCourtColors(eventId),
    ])
      .then(([loadedEvent, loadedPlan, loadedRoster, loadedRevisions, loadedColors]) => {
        if (!active) return;
        setEvent(loadedEvent);
        setPlan(loadedPlan);
        setCheckedIn(loadedRoster);
        setRevisions(loadedRevisions);
        setCourtColors(loadedColors);
        setSuffixFromRound(loadedPlan ? Math.max(1, Math.min(loadedPlan.rounds, loadedPlan.frozenThroughRound + 1)) : 1);
      })
      .catch(() => { if (active) setLoadError("The game list couldn't be loaded. Try again, or return to event settings."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, eventId, retry]);

  const planPlayers = useMemo(() => new Map(plan?.players.map((player) => [player.registrationId, player])), [plan]);
  // Someone who hasn't been in a plan yet is a late arrival, so every round is open to them.
  const canPlay = useCallback((registrationId: string, round: number) => {
    const player = planPlayers.get(registrationId);
    return !player || playsInRound(player, round);
  }, [planPlayers]);
  const nextRound = (plan?.frozenThroughRound ?? 0) + 1;
  const roster = useMemo(() => checkedIn.filter((player) => canPlay(player.registrationId, nextRound)), [checkedIn, canPlay, nextRound]);
  const takenOut = useMemo(() => checkedIn.filter((player) => planPlayers.get(player.registrationId)?.active === false), [checkedIn, planPlayers]);
  const displayedPlan = historyPlan ?? plan;
  const availablePlan = displayedPlan;
  const readOnly = historyPlan !== null;
  const snapshotById = useMemo(
    () => new Map((availablePlan?.players ?? []).map((player) => [player.registrationId, player])),
    [availablePlan],
  );
  const rosterById = useMemo(() => new Map(roster.map((player) => [player.registrationId, player])), [roster]);
  const reportPlayers = useMemo<RoundPlanPlayerDTO[]>(() => [
    ...(availablePlan?.players ?? []),
    ...(!readOnly ? roster.filter((player) => !snapshotById.has(player.registrationId)).map((player) => ({ ...player, active: true })) : []),
  ].sort((a, b) => (a.bibNumber ?? Number.MAX_SAFE_INTEGER) - (b.bibNumber ?? Number.MAX_SAFE_INTEGER) || a.playerName.localeCompare(b.playerName)),
  [availablePlan, readOnly, roster, snapshotById]);
  const assignmentsByPlayer = useMemo(() => {
    const assignments = new Map<string, RoundSlotDTO[]>();
    for (const slot of availablePlan?.slots ?? []) {
      const playerSlots = assignments.get(slot.registrationId) ?? [];
      playerSlots.push(slot);
      assignments.set(slot.registrationId, playerSlots);
    }
    return assignments;
  }, [availablePlan]);
  const opponentStats = useMemo(() => measureOpponentVariety(availablePlan?.slots ?? []), [availablePlan]);

  function playerDetails(registrationId: string, slot?: RoundSlotDTO): DisplayPlayer {
    const snapshot = snapshotById.get(registrationId);
    if (snapshot) return { playerName: snapshot.playerName, bibNumber: snapshot.bibNumber };
    const current = rosterById.get(registrationId);
    if (current) return { playerName: current.playerName, bibNumber: current.bibNumber };
    return { playerName: slot?.playerName ?? 'Former participant', bibNumber: slot?.bibNumber ?? null };
  }

  const renderedSlots = useMemo(() => {
    const baseSlots = (displayedPlan?.slots ?? []).map(planSlot);
    if (suffixEditing) return [...baseSlots.filter((slot) => slot.round < suffixFromRound), ...editedSuffixSlots];
    return editing ? [...baseSlots.filter((slot) => slot.round !== selectedRound), ...editedSlots] : baseSlots;
  }, [displayedPlan, editing, selectedRound, editedSlots, suffixEditing, suffixFromRound, editedSuffixSlots]);
  const renderedSlotByKey = useMemo(() => new Map(renderedSlots.map((slot) => [slotKey(slot), slot])), [renderedSlots]);
  const displayedSlotByKey = useMemo(
    () => new Map((displayedPlan?.slots ?? []).map((slot) => [slotKey(planSlot(slot)), slot])),
    [displayedPlan],
  );
  const selectedRoundSlots = useMemo(
    () => editing ? editedSlots : renderedSlots.filter((slot) => slot.round === selectedRound),
    [editing, editedSlots, renderedSlots, selectedRound],
  );
  const selectedIds = useMemo(() => new Set(selectedRoundSlots.map((slot) => slot.registrationId)), [selectedRoundSlots]);
  const restingPlayers = useMemo(() => (readOnly
    ? (displayedPlan?.players ?? []).filter((player) => playsInRound(player, selectedRound)).map((player) => ({
        registrationId: player.registrationId, playerName: player.playerName, bibNumber: player.bibNumber,
        rank1Position: player.rank1Position, rank2Position: player.rank2Position, rank3Position: player.rank3Position,
        optInExtraPositions: player.optInExtraPositions,
      }))
    : roster.filter((player) => canPlay(player.registrationId, selectedRound))).filter((player) => !selectedIds.has(player.registrationId)), [canPlay, displayedPlan, readOnly, roster, selectedIds, selectedRound]);
  const originalRoundSlots = useMemo(
    () => plan?.slots.filter((slot) => slot.round === selectedRound).map(planSlot) ?? [],
    [plan, selectedRound],
  );
  const originalRoundSlotByKey = useMemo(
    () => new Map(originalRoundSlots.map((slot) => [slotKey(slot), slot])),
    [originalRoundSlots],
  );
  const originalRoundPlayerIds = useMemo(
    () => new Set(originalRoundSlots.map((slot) => slot.registrationId)),
    [originalRoundSlots],
  );
  const planSlotByKey = useMemo(
    () => new Map((plan?.slots ?? []).map((slot) => [slotKey(planSlot(slot)), slot])),
    [plan],
  );
  const missingRoundReplacements = useMemo(() => editing && editedSlots.some((slot) => !slot.registrationId), [editing, editedSlots]);
  const dirty = useMemo(() => editing && editedSlots.some((slot) =>
    originalRoundSlotByKey.get(slotKey(slot))?.registrationId !== slot.registrationId), [editing, editedSlots, originalRoundSlotByKey]);
  const suffixDirty = useMemo(() => suffixEditing && editedSuffixSlots.some((slot) =>
    planSlotByKey.get(slotKey(slot))?.registrationId !== slot.registrationId), [suffixEditing, editedSuffixSlots, planSlotByKey]);
  const dirtyAny = dirty || suffixDirty;
  const blocker = useBlocker(dirtyAny);
  useUnsavedSignOut(dirtyAny, 'Your schedule has unsaved changes. Leave and discard them?');
  const earlyLeaverSet = useMemo(() => new Set(earlyLeaverIds), [earlyLeaverIds]);

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      promptedLocation.current = null;
      return;
    }
    const destination = `${blocker.location.pathname}${blocker.location.search}${blocker.location.hash}`;
    if (promptedLocation.current === destination) return;
    promptedLocation.current = destination;
    if (window.confirm('Your schedule has unsaved changes. Leave and discard them?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  useEffect(() => {
    if (!dirtyAny) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [dirtyAny]);
  const earlyLeaverCandidates = useMemo(() => {
    const assignedIds = new Set(plan?.slots.filter((slot) => slot.round >= suffixFromRound).map((slot) => slot.registrationId) ?? []);
    return plan?.players.filter((player) => playsInRound(player, suffixFromRound) && rosterById.has(player.registrationId) && assignedIds.has(player.registrationId)) ?? [];
  }, [plan, rosterById, suffixFromRound]);
  const lateArrivalPlayers = useMemo(
    () => plan ? roster.filter((player) => !snapshotById.has(player.registrationId)) : [],
    [plan, roster, snapshotById],
  );
  const rosterChanged = lateArrivalPlayers.length > 0 ||
    Boolean(plan?.players.some((player) => playsInRound(player, nextRound) && !rosterById.has(player.registrationId)));
  const affectedSuffixKeys = useMemo(() => new Set(
    plan?.slots.filter((slot) => slot.round >= suffixFromRound && earlyLeaverSet.has(slot.registrationId)).map(slotKey) ?? [],
  ), [plan, suffixFromRound, earlyLeaverSet]);
  const suffixReplacementSlots = useMemo(
    () => editedSuffixSlots.filter((slot) => affectedSuffixKeys.has(slotKey(slot))),
    [editedSuffixSlots, affectedSuffixKeys],
  );
  const missingSuffixReplacements = useMemo(() => editedSuffixSlots.some((slot) => !slot.registrationId), [editedSuffixSlots]);

  function beginEdit(round: number) {
    if (!plan || stalePlan || suffixEditing) return;
    setSelectedRound(round);
    setViewMode('team');
    setEditedSlots(sortedSlots(plan.slots.filter((slot) => slot.round === round).map(planSlot)));
    setEditing(true);
    setEarlyLeaverPanelOpen(false);
    setEarlyLeaverIds([]);
    setSuffixEditing(false);
    setEditedSuffixSlots([]);
    setHistoryOpen(false);
    setHistoryPlan(null);
    setWarnings([]);
    setActionError(null);
    setSavedMessage(null);
  }

  function cancelEdit() {
    setEditing(false);
    setEditedSlots([]);
    setPlayerToMove('');
    setDestinationSlot('');
    setWarnings([]);
    if (!stalePlan) setActionError(null);
    setSavedMessage(null);
  }

  function toggleEarlyLeaver(registrationId: string, checked: boolean) {
    setEarlyLeaverIds((current) => checked
      ? [...current, registrationId]
      : current.filter((id) => id !== registrationId));
    setDraftMessage(null);
  }

  function changeSuffixFromRound(round: number) {
    setSuffixFromRound(round);
    setEarlyLeaverIds([]);
    setSuffixEditing(false);
    setEditedSuffixSlots([]);
    if (!stalePlan) setActionError(null);
    setDraftMessage(null);
  }

  function beginManualSuffix() {
    if (!plan || earlyLeaverIds.length === 0 || stalePlan) return;
    const leavers = new Set(earlyLeaverIds);
    setEditedSuffixSlots(sortedSlots(plan.slots.filter((slot) => slot.round >= suffixFromRound).map((slot) => {
      const input = planSlot(slot);
      return leavers.has(input.registrationId) ? { ...input, registrationId: '' } : input;
    })));
    setSuffixEditing(true);
    setEditing(false);
    setHistoryOpen(false);
    setEarlyLeaverPanelOpen(false);
    setSelectedRound(suffixFromRound);
    setViewMode('team');
    setWarnings([]);
    setActionError(null);
    setDraftMessage(null);
  }

  function replaceSuffixSlot(key: string, registrationId: string) {
    if (!suffixEditing || stalePlan || busy) return;
    const target = editedSuffixSlots.find((slot) => slotKey(slot) === key);
    if (!target || (registrationId && !suffixReplacementOptions(target).some((player) => player.registrationId === registrationId))) return;
    setEditedSuffixSlots((current) => current.map((slot) => slotKey(slot) === key ? { ...slot, registrationId } : slot));
    setWarnings([]);
    setActionError(null);
  }

  function suffixReplacementOptions(slot: PlanSlotInputDTO): GamePlayerDTO[] {
    const assignedElsewhere = new Set(editedSuffixSlots
      .filter((other) => other.round === slot.round && slotKey(other) !== slotKey(slot) && other.registrationId)
      .map((other) => other.registrationId));
    return roster.filter((player) => canPlay(player.registrationId, slot.round) && !earlyLeaverSet.has(player.registrationId) && !assignedElsewhere.has(player.registrationId));
  }

  function cancelSuffixEdit() {
    setSuffixEditing(false);
    setEditedSuffixSlots([]);
    setWarnings([]);
    if (!stalePlan) setActionError(null);
    setEarlyLeaverPanelOpen(true);
  }

  function activateRevision(nextPlan: RoundPlanDTO) {
    setPlan(nextPlan);
    setRevisions((current) => [{
      id: nextPlan.id,
      revision: nextPlan.revision,
      status: 'PUBLISHED',
      sourcePlanId: nextPlan.sourcePlanId,
      frozenThroughRound: nextPlan.frozenThroughRound,
      createdAt: nextPlan.createdAt,
      publishedAt: nextPlan.publishedAt,
      validationWarnings: nextPlan.validationWarnings,
    }, ...current.filter((revision) => revision.id !== nextPlan.id)]);
    setEditing(false);
    setEditedSlots([]);
    setSuffixEditing(false);
    setEditedSuffixSlots([]);
    setEarlyLeaverPanelOpen(false);
    setEarlyLeaverIds([]);
    setWarnings([]);
    setDraftMessage(null);
    setSavedMessage(`Revision ${nextPlan.revision} is now active.`);
  }

  function updateEditedSlots(next: PlanSlotInputDTO[]) {
    setEditedSlots(next);
    setWarnings([]);
    setActionError(null);
    setSavedMessage(null);
    setPlayerToMove('');
    setDestinationSlot('');
  }

  function movePlayer(registrationId: string, targetKey: string) {
    if (!editing || stalePlan) return;
    const sourceIndex = editedSlots.findIndex((slot) => slot.registrationId === registrationId);
    const targetIndex = editedSlots.findIndex((slot) => slotKey(slot) === targetKey);
    if (targetIndex < 0 || sourceIndex === targetIndex) return;
    const next = [...editedSlots];
    if (sourceIndex < 0) {
      next[targetIndex] = { ...next[targetIndex], registrationId };
    } else {
      const displacedId = next[targetIndex].registrationId;
      next[targetIndex] = { ...next[targetIndex], registrationId };
      next[sourceIndex] = { ...next[sourceIndex], registrationId: displacedId };
    }
    updateEditedSlots(next);
  }

  function movePlayerToResting(registrationId: string, restingId: string) {
    if (!editing || stalePlan) return;
    const sourceIndex = editedSlots.findIndex((slot) => slot.registrationId === registrationId);
    if (sourceIndex < 0 || editedSlots.some((slot) => slot.registrationId === restingId)) return;
    const next = [...editedSlots];
    next[sourceIndex] = { ...next[sourceIndex], registrationId: restingId };
    updateEditedSlots(next);
  }

  function movePlayerToBench(registrationId: string) {
    if (!editing || stalePlan) return;
    const sourceIndex = editedSlots.findIndex((slot) => slot.registrationId === registrationId);
    if (sourceIndex < 0) return;
    const next = [...editedSlots];
    next[sourceIndex] = { ...next[sourceIndex], registrationId: '' };
    updateEditedSlots(next);
  }

  function replaceVacantSlot(targetKey: string, registrationId: string) {
    if (!editing || stalePlan || busy || !registrationId || !restingPlayers.some((player) => player.registrationId === registrationId)) return;
    const targetIndex = editedSlots.findIndex((slot) => slotKey(slot) === targetKey);
    if (targetIndex < 0 || editedSlots[targetIndex].registrationId) return;
    const next = [...editedSlots];
    next[targetIndex] = { ...next[targetIndex], registrationId };
    updateEditedSlots(next);
  }

  function roundChangeState(key: string, registrationId: string): 'vacated' | 'moved' | 'replacement' | undefined {
    if (!editing) return undefined;
    const originalId = originalRoundSlotByKey.get(key)?.registrationId;
    if (originalId === registrationId) return undefined;
    if (!registrationId) return 'vacated';
    return originalRoundPlayerIds.has(registrationId) ? 'moved' : 'replacement';
  }

  function targetAt(x: number, y: number): string | null {
    const bench = document.querySelector<HTMLElement>('[data-game-bench-drop-zone]');
    const benchBounds = bench?.getBoundingClientRect();
    if (benchBounds && x >= benchBounds.left && x <= benchBounds.right && y >= benchBounds.top && y <= benchBounds.bottom) return 'bench';
    const target = document.elementFromPoint(x, y);
    const slot = target?.closest<HTMLElement>('[data-game-slot-key]');
    if (slot?.dataset.gameSlotKey) return `slot:${slot.dataset.gameSlotKey}`;
    const resting = target?.closest<HTMLElement>('[data-game-resting-id]');
    if (resting?.dataset.gameRestingId) return `resting:${resting.dataset.gameRestingId}`;
    return target?.closest<HTMLElement>('[data-game-bench-drop-zone]') ? 'bench' : null;
  }

  function selectPlayerForMove(registrationId: string) {
    setPlayerToMove(registrationId);
    if (moveControlsRef.current) moveControlsRef.current.open = true;
    document.getElementById('destination-slot')?.focus();
  }

  function startPointerDrag(event: PointerEvent<HTMLButtonElement>, registrationId: string) {
    if (!editing || stalePlan || event.button !== 0) return;
    event.preventDefault();
    suppressMoveClick.current = false;
    dropTargetRef.current = null;
    pointerDrag.current = { registrationId, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    setDraggingRegistrationId(registrationId);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function autoScroll(y: number) {
    const edge = 88;
    const delta = y < edge ? -Math.ceil((edge - y) / 10) : y > window.innerHeight - edge ? Math.ceil((y - (window.innerHeight - edge)) / 10) : 0;
    if (!delta) {
      if (autoScrollFrame.current !== null) cancelAnimationFrame(autoScrollFrame.current);
      autoScrollFrame.current = null;
      return;
    }
    const step = () => {
      if (!pointerDrag.current?.moved) return;
      window.scrollBy({ top: delta, behavior: 'auto' });
      autoScrollFrame.current = requestAnimationFrame(step);
    };
    if (autoScrollFrame.current === null) autoScrollFrame.current = requestAnimationFrame(step);
  }

  function movePointerDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = pointerDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    drag.moved = true;
    autoScroll(event.clientY);
    const target = targetAt(event.clientX, event.clientY);
    dropTargetRef.current = target;
    setDropTarget((current) => current === target ? current : target);
  }

  function finishPointerDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = pointerDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const target = drag.moved ? dropTargetRef.current ?? targetAt(event.clientX, event.clientY) : null;
    if (drag.moved) {
      suppressMoveClick.current = true;
      window.setTimeout(() => { suppressMoveClick.current = false; }, 0);
    }
    pointerDrag.current = null;
    if (autoScrollFrame.current !== null) cancelAnimationFrame(autoScrollFrame.current);
    autoScrollFrame.current = null;
    setDraggingRegistrationId(null);
    setDropTarget(null);
    dropTargetRef.current = null;
    if (!target) return;
    if (target === 'bench') movePlayerToBench(drag.registrationId);
    else if (target.startsWith('slot:')) movePlayer(drag.registrationId, target.slice('slot:'.length));
    else movePlayerToResting(drag.registrationId, target.slice('resting:'.length));
  }

  function cancelPointerDrag(event: PointerEvent<HTMLButtonElement>) {
    if (pointerDrag.current?.pointerId !== event.pointerId) return;
    pointerDrag.current = null;
    if (autoScrollFrame.current !== null) cancelAnimationFrame(autoScrollFrame.current);
    autoScrollFrame.current = null;
    setDraggingRegistrationId(null);
    setDropTarget(null);
    dropTargetRef.current = null;
  }

  async function saveRound(overrideWarnings = false) {
    if (!plan || !dirty || missingRoundReplacements || stalePlan) return;
    setBusy(true);
    setWarnings([]);
    setActionError(null);
    setSavedMessage(null);
    const input: ManualRoundInputDTO = {
      sourcePlanId: plan.id,
      slots: sortedSlots(editedSlots),
      overrideWarnings,
    };
    try {
      const result = await client.saveManualRound(eventId, selectedRound, input);
      if (!mounted.current) return;
      if (!result.ok) {
        if (result.reason === 'warnings_required') setWarnings(result.warnings);
        else setActionError(result.errors.map((error) => error.message).join(' ') || 'This round breaks a planning rule, so it can\'t be saved.');
        return;
      }
      activateRevision(result.plan);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 409 && error.message === 'stale_plan') {
        setStalePlan(true);
        setActionError("Another Admin published a newer revision. Your changes aren't saved.");
      } else if (error instanceof ApiError && error.status === 401) {
        setActionError('Your sign-in has ended. Open Admin sign-in in a new tab, sign in, then save again. Your changes are still here.');
      } else {
        setActionError("This round couldn't be saved. Your changes are still here. Try again or cancel.");
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function saveSuffix(overrideWarnings = false) {
    if (!plan || !suffixEditing || missingSuffixReplacements || !suffixDirty || stalePlan || busy) return;
    setBusy(true);
    setWarnings([]);
    setActionError(null);
    setSavedMessage(null);
    const input: ManualSuffixInputDTO = {
      sourcePlanId: plan.id,
      fromRound: suffixFromRound,
      slots: sortedSlots(editedSuffixSlots),
      removedRegistrationIds: earlyLeaverIds,
      overrideWarnings,
    };
    try {
      const result = await client.saveManualSuffix(eventId, input);
      if (!mounted.current) return;
      if (!result.ok) {
        if (result.reason === 'warnings_required') setWarnings(result.warnings);
        else setActionError(result.errors.map((error) => error.message).join(' ') || 'These future rounds break a planning rule, so they can\'t be saved.');
        return;
      }
      activateRevision(result.plan);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 409 && error.message === 'stale_plan') {
        setStalePlan(true);
        setActionError("Another Admin published a newer revision. Your changes aren't saved.");
      } else if (error instanceof ApiError && error.status === 401) {
        setActionError('Your sign-in has ended. Open Admin sign-in in a new tab, sign in, then save again. Your changes are still here.');
      } else {
        setActionError("The future rounds couldn't be saved. Your changes are still here. Try again or cancel.");
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function completeNextRound() {
    if (!plan || plan.frozenThroughRound >= plan.rounds || busy || stalePlan || editing || suffixEditing) return;
    const round = plan.frozenThroughRound + 1;
    if (!window.confirm(`Complete round ${round} and freeze it? Frozen rounds can't be edited.`)) return;
    setBusy(true);
    setActionError(null);
    setSavedMessage(null);
    try {
      const result = await client.completePlanRound(eventId, round, plan.id);
      if (!mounted.current) return;
      if (!result.ok) {
        setActionError(result.gaps.map((gap) => gap.message).join(' ') || `Round ${round} could not be completed.`);
        return;
      }
      activateRevision(result.plan);
      setSuffixFromRound(Math.min(result.plan.rounds, result.plan.frozenThroughRound + 1));
      setSavedMessage(`Round ${round} is complete and frozen.`);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 409) {
        setStalePlan(true);
        setActionError('Another Admin changed the active revision. Refresh before completing a round.');
      } else setActionError(`Round ${round} couldn't be completed. The active schedule hasn't changed.`);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function returnToPlay(player: GamePlayerDTO) {
    if (!plan || busy || stalePlan || editing || suffixEditing) return;
    const until = planPlayers.get(player.registrationId)?.leavesAfterRound ?? 0;
    if (!window.confirm(`Return ${player.playerName} to play ${until >= nextRound ? `after round ${until}` : `from round ${nextRound}`}? They won't have any games there until you place them or update the plan.`)) return;
    setBusy(true);
    setActionError(null);
    setSavedMessage(null);
    try {
      const result = await client.returnPlayerToPlan(eventId, player.registrationId, plan.id);
      if (!mounted.current) return;
      if (!result.ok) {
        setActionError(result.gaps.map((gap) => gap.message).join(' ') || `${player.playerName} couldn't be returned to play.`);
        return;
      }
      activateRevision(result.plan);
      setSavedMessage(`${player.playerName} can play again. Edit a round to place them, or use Update plan for roster changes in Plan rounds.`);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 409) {
        setStalePlan(true);
        setActionError('The live plan or event settings changed. Refresh before returning a player.');
      } else setActionError(`${player.playerName} couldn't be returned to play. The active schedule hasn't changed.`);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function rebuildSuffix() {
    if (!plan || earlyLeaverIds.length === 0 || stalePlan) return;
    setBusy(true);
    setActionError(null);
    setSavedMessage(null);
    setDraftMessage(null);
    try {
      const result = await client.regeneratePlan(eventId, suffixFromRound, plan.id, earlyLeaverIds);
      if (!mounted.current) return;
      if (!result.ok) {
        // Regeneration uses a generic no_solution gap, not a dedicated stale-source code.
        if (result.gaps.some((gap) => gap.message === 'The source plan is not the active published revision.')) setStalePlan(true);
        setActionError(result.gaps.map((gap) => gap.message).join(' ') || "The future rounds couldn't be rebuilt. The active schedule hasn't changed.");
        return;
      }
      setDraftMessage(`Draft revision ${result.plan.revision} is ready for review.`);
      setEarlyLeaverPanelOpen(false);
      setEarlyLeaverIds([]);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 409 && error.message === 'stale_plan') {
        setStalePlan(true);
        setActionError('Another Admin published a newer revision. The future rounds were not rebuilt.');
      } else setActionError("The future rounds couldn't be rebuilt. The active schedule hasn't changed.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function openRevision(revision: PlanRevisionSummaryDTO) {
    setBusy(true);
    if (!stalePlan) setActionError(null);
    try {
      const revisionPlan = await client.getPlanRevision(eventId, revision.id);
      if (!mounted.current) return;
      setHistoryPlan(revisionPlan);
      setEditing(false);
      setEditedSlots([]);
      setSelectedRound(1);
      setViewMode('team');
    } catch {
      if (mounted.current) setActionError("That revision couldn't be loaded. The active schedule hasn't changed.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function returnToActive() {
    setHistoryPlan(null);
    if (!stalePlan) setActionError(null);
    setSelectedRound(1);
  }

  function discardAndRefresh() {
    setStalePlan(false);
    setHistoryPlan(null);
    setEditing(false);
    setEditedSlots([]);
    setWarnings([]);
    setActionError(null);
    setPlayerToMove('');
    setDestinationSlot('');
    setRetry((count) => count + 1);
  }

  function renderTeamTable(round: number, court: number, team: 0 | 1) {
    const color = colorFor(courtColors, court, team);
    const teamName = team === 0 ? 'Team A' : 'Team B';
    return (
      <section className="full-game-team" aria-label={`Court ${court} ${teamName}`} key={`${court}-${team}`}>
        <h4>{teamName}</h4>
        <p className="full-game-color">
          <span className="bib-color-swatch" role="img" aria-label={`${color?.name ?? 'Unassigned'} bib colour swatch`} style={{ backgroundColor: color?.hex ?? 'transparent' }} />
          <span>{color?.name ?? 'Colour not set'}</span>
        </p>
        <table className="full-game-table">
          <caption>Round {round}, Court {court}, {teamName}</caption>
          <thead><tr><th scope="col">Position</th><th scope="col">Player</th><th scope="col">Number</th></tr></thead>
          <tbody>
            {POSITIONS.map((position) => {
              const key = slotKey({ round, court, position, team });
              const slot = renderedSlotByKey.get(key);
              const registrationId = slot?.registrationId ?? '';
              const fullSlot = registrationId ? displayedSlotByKey.get(key) : undefined;
              const player = registrationId ? playerDetails(registrationId, fullSlot) : null;
              const movable = Boolean(registrationId && editing && !stalePlan && rosterById.has(registrationId));
              const changeState = round === selectedRound ? roundChangeState(key, registrationId) : undefined;
              const changeLabel = changeState === 'vacated' ? 'Replacement needed' : changeState === 'replacement' ? 'Replacement' : changeState === 'moved' ? 'Moved' : null;
              const replacementLabel = `Replacement player for round ${round}, court ${court}, ${teamName}, ${position}`;
              return (
                <tr key={position} data-game-slot-key={key} data-change-state={changeState} data-drop-target={dropTarget === `slot:${key}` ? 'true' : undefined}>
                  <th scope="row">{position}</th>
                  <td>
                    {registrationId && player ? (
                      <>
                        {movable ? <button type="button" className={`game-player-drag${draggingRegistrationId === registrationId ? ' is-dragging' : ''}`} aria-label={`Move ${player.playerName}, Number ${player.bibNumber ?? '—'}`} onClick={() => { if (!suppressMoveClick.current) selectPlayerForMove(registrationId); }} onPointerDown={(event) => startPointerDrag(event, registrationId)} onPointerMove={movePointerDrag} onPointerUp={finishPointerDrag} onPointerCancel={cancelPointerDrag}>{player.playerName}</button> : player.playerName}
                        {changeLabel ? <span className="game-change-label">{changeLabel}</span> : null}
                      </>
                    ) : editing && round === selectedRound ? (
                      <div className="game-empty-slot">
                        <span className="game-change-label">{changeLabel ?? 'Unfilled'}</span>
                        <select aria-label={replacementLabel} value="" disabled={busy || stalePlan || restingPlayers.length === 0} onChange={(event) => replaceVacantSlot(key, event.target.value)}>
                          <option value="">{restingPlayers.length ? 'Choose a resting player' : 'No resting players available'}</option>
                          {restingPlayers.map((resting) => <option key={resting.registrationId} value={resting.registrationId}>{resting.playerName} — Number {resting.bibNumber ?? '—'}</option>)}
                        </select>
                      </div>
                    ) : 'Unfilled'}
                  </td>
                  <td>{player?.bibNumber ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    );
  }

  function renderTeamRound(round: number) {
    const courts = Array.from({ length: displayedPlan?.courts ?? 0 }, (_, index) => index + 1);
    return (
      <section className="full-game-round" aria-labelledby={`game-round-${round}`} key={round}>
        <header className="full-game-round-heading">
          <h2 id={`game-round-${round}`}>Round {round}</h2>
          {editing && selectedRound === round ? <p>Changes are not saved yet.</p> : !readOnly && round <= (availablePlan?.frozenThroughRound ?? 0) ? <p>This round is frozen and cannot be changed.</p> : !readOnly ? <button type="button" className="button-secondary" disabled={busy || stalePlan || suffixEditing} onClick={() => beginEdit(round)}>Edit round {round}</button> : null}
        </header>
        <div className="full-game-courts">
          {courts.map((court) => (
            <section className="full-game-court" aria-labelledby={`game-round-${round}-court-${court}`} key={court}>
              <h3 id={`game-round-${round}-court-${court}`}>Court {court}</h3>
              <div className="full-game-teams">{renderTeamTable(round, court, 0)}{renderTeamTable(round, court, 1)}</div>
            </section>
          ))}
        </div>
      </section>
    );
  }


  const roundsToRender = !availablePlan || viewMode === 'statistics' || viewMode === 'reference' ? []
    : editing ? [selectedRound]
      : suffixEditing || teamViewRound === 'all' ? Array.from({ length: availablePlan.rounds }, (_, index) => index + 1)
        : [teamViewRound];
  const viewLabel = GAME_VIEWS.find((view) => view.id === viewMode)?.label ?? 'Full Game List';

  return (
    <section className={`full-game-page${viewMode === 'reference' ? ' full-game-page--reference' : ''}`}>
      <div className="full-game-layout">
        <aside className="full-game-sidebar">
          <p className="full-game-event-name">{event?.name ?? 'Loading event details...'}</p>
          {availablePlan && revisions.length > 0 ? (
            <section className="game-revision-history">
              <button type="button" aria-expanded={historyOpen} disabled={busy || dirtyAny} onClick={() => setHistoryOpen((open) => !open)}>Revision history</button>
              {editing && dirty ? <p className="game-revision-subtitle">Save or cancel the round changes before opening revision history.</p> : null}
              {suffixEditing && suffixDirty ? <p className="game-revision-subtitle">Save or cancel the replacement changes before opening revision history.</p> : null}
              {historyOpen ? (
                <div>
                  <p className="game-revision-subtitle">Other revisions</p>
                  {revisions.filter((revision) => revision.id !== plan?.id).length > 0 ? (
                    <ul>{revisions.filter((revision) => revision.id !== plan?.id).map((revision) => (
                      <li key={revision.id}><button type="button" disabled={busy} onClick={() => void openRevision(revision)}>View revision {revision.revision}</button> <small>{revision.status === 'DRAFT' ? 'Draft' : 'Published'} <time dateTime={revision.publishedAt ?? revision.createdAt}>{new Date(revision.publishedAt ?? revision.createdAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'medium', timeStyle: 'short' })}</time></small></li>
                    ))}</ul>
                  ) : <p>No other revisions.</p>}
                </div>
              ) : null}
            </section>
          ) : null}
        </aside>

        <section className="full-game-content" aria-labelledby="full-game-title">
          <header className="full-game-header">
            <div><h1 id="full-game-title">{viewLabel}</h1>{event ? <p>{event.division} {event.section} · {event.courts} courts</p> : null}</div>
          </header>

          {loading ? (
            <div className="full-game-loading">
              <p role="status" aria-busy="true">Loading game list...</p>
              <div className="full-game-loading-skeleton" aria-hidden="true"><span /><span /><span /></div>
            </div>
          ) : null}
          {!loading && (loadError || !event) ? (
            <div className="game-action-error" role="alert"><p>{loadError ?? 'Event details are unavailable.'}</p><button type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button></div>
          ) : null}
          {!loading && !loadError && event ? (
            <>
          {historyPlan ? <div className="game-history-banner"><p>Viewing revision {historyPlan.revision} — read-only</p><button type="button" onClick={returnToActive}>Return to active revision</button></div> : null}
          {plan ? <p className="game-active-revision">Active revision {plan.revision}</p> : null}
          {savedMessage ? <p role="status">{savedMessage}</p> : null}
          {actionError ? (
            <div role="alert" className="game-action-error">
              <p>{actionError}</p>
              {stalePlan ? <button type="button" disabled={busy} onClick={discardAndRefresh}>Discard changes and refresh</button> : null}
            </div>
          ) : null}

          {!availablePlan ? (
            <div className="game-empty-state"><h2>No published game plan yet.</h2><p>Generate and publish the schedule before you review or edit the games.</p><Link to={`/admin/events/${eventId}/plan`}>Open Plan Rounds</Link></div>
          ) : (
            <>
              <p className="game-plan-revision">Revision {availablePlan.revision} · {availablePlan.rounds} rounds</p>
              {!readOnly && rosterChanged && plan && plan.frozenThroughRound < plan.rounds ? (
                <p role="note" className="planner-roster-changed"><strong>Who is playing has changed since this plan went live.</strong> Complete any round that has been played, then <Link to={`/admin/events/${eventId}/plan`}>update the plan</Link> or edit the later rounds.</p>
              ) : null}
              {!readOnly && plan && plan.frozenThroughRound < plan.rounds ? (
                <p><button type="button" onClick={() => void completeNextRound()} disabled={busy || stalePlan || editing || suffixEditing}>{busy ? 'Working...' : `Complete round ${plan.frozenThroughRound + 1}`}</button></p>
              ) : null}
              {availablePlan.validationWarnings.length > 0 ? (
                <section className="game-warning-list" aria-labelledby="saved-warnings-heading">
                  <h2 id="saved-warnings-heading">Warnings saved with this plan</h2>
                  <ul>{availablePlan.validationWarnings.map((warning, index) => <li key={`${warning.code}-${index}`}>{warning.message}</li>)}</ul>
                </section>
              ) : null}
              {viewMode === 'team' && !editing && !suffixEditing ? (
                <div className="full-game-round-filter">
                  <label className="full-game-round-filter-label" htmlFor="team-view-round">Show round
                    <select
                      id="team-view-round"
                      aria-label="Show round"
                      value={teamViewRound}
                      onChange={(changeEvent) => {
                        const value = changeEvent.target.value;
                        if (value === 'all') setTeamViewRound('all');
                        else {
                          const round = Number(value);
                          setTeamViewRound(round);
                          setSelectedRound(round);
                        }
                      }}
                    >
                      <option value="all">All rounds</option>
                      {Array.from({ length: availablePlan.rounds }, (_, index) => <option key={index + 1} value={index + 1}>Round {index + 1}</option>)}
                    </select>
                  </label>
                </div>
              ) : null}

              {viewMode === 'team' && teamViewRound === 'all' && !editing && !suffixEditing ? (
                <div className="game-round-jumps" role="group" aria-label="Jump to a round">
                  {Array.from({ length: availablePlan.rounds }, (_, index) => index + 1).map((round) => (
                    <button key={round} type="button" onClick={() => document.getElementById(`game-round-${round}`)?.scrollIntoView({ block: 'start' })}>
                      Round {round}
                    </button>
                  ))}
                </div>
              ) : null}

              {viewMode !== 'statistics' && viewMode !== 'reference' && plan && !historyPlan && plan.frozenThroughRound < plan.rounds ? (
                <details className="game-roster-changes">
                  <summary>Roster changes</summary>
                  {lateArrivalPlayers.length > 0 ? <p>{lateArrivalPlayers.length} more {lateArrivalPlayers.length === 1 ? 'player' : 'players'} can now play. See Not playing / resting players.</p> : null}
                  {takenOut.length > 0 ? (
                    <div role="group" aria-label="Players taken out of later rounds">
                      <p>Taken out of later rounds:</p>
                      <ul className="taken-out-players">{takenOut.map((player) => {
                        const until = planPlayers.get(player.registrationId)?.leavesAfterRound ?? 0;
                        return <li key={player.registrationId}><span>{player.playerName} — {until >= nextRound ? `plays until round ${until}` : 'finished playing'}</span> <button type="button" className="button-secondary" disabled={busy || stalePlan || editing || suffixEditing} onClick={() => void returnToPlay(player)}>Return {player.playerName} to play</button></li>;
                      })}</ul>
                    </div>
                  ) : null}
                  {!earlyLeaverPanelOpen && !suffixEditing ? (
                    <button type="button" className="button-secondary" disabled={busy || stalePlan || editing} onClick={() => setEarlyLeaverPanelOpen(true)}>Remove early leaver</button>
                  ) : null}
                  {earlyLeaverPanelOpen ? (
                    <div className="early-leaver-selection">
                      <label htmlFor="suffix-from-round">Remove future assignments from round
                        <select id="suffix-from-round" aria-label="Remove future assignments from round" value={suffixFromRound} disabled={busy || suffixEditing} onChange={(changeEvent) => changeSuffixFromRound(Number(changeEvent.target.value))}>
                          {Array.from({ length: plan.rounds - plan.frozenThroughRound }, (_, index) => plan.frozenThroughRound + index + 1)
                            .map((round) => <option key={round} value={round}>Round {round}</option>)}
                        </select>
                      </label>
                      {earlyLeaverCandidates.length > 0 ? (
                        <fieldset>
                          <legend>Players assigned from round {suffixFromRound} onward</legend>
                          <ul>{earlyLeaverCandidates.map((player) => (
                            <li key={player.registrationId}>
                              <label><input type="checkbox" aria-label={`Remove ${player.playerName} from round ${suffixFromRound} onward`} checked={earlyLeaverSet.has(player.registrationId)} onChange={(changeEvent) => toggleEarlyLeaver(player.registrationId, changeEvent.target.checked)} />
                                {player.playerName} — Number {player.bibNumber ?? '—'}
                              </label>
                            </li>
                          ))}</ul>
                        </fieldset>
                      ) : <p>No active players are assigned from round {suffixFromRound} onward.</p>}
                      <div className="game-edit-actions">
                        <button type="button" className="button-secondary" disabled={!earlyLeaverIds.length || busy || stalePlan} onClick={beginManualSuffix}>Manual replacements</button>
                        <button type="button" disabled={!earlyLeaverIds.length || busy || stalePlan} onClick={() => void rebuildSuffix()}>{busy ? 'Rebuilding...' : 'Rebuild future rounds'}</button>
                        <button type="button" className="button-secondary" disabled={busy} onClick={() => { setEarlyLeaverPanelOpen(false); setEarlyLeaverIds([]); }}>Cancel</button>
                      </div>
                    </div>
                  ) : null}
                  {suffixEditing ? (
                    <section className="game-editor" aria-labelledby="manual-suffix-heading">
                      <h3 id="manual-suffix-heading">Manual replacements from round {suffixFromRound}</h3>
                      <p>Replace the selected players in every later game. Their registration and check-in records won't change.</p>
                      {suffixReplacementSlots.map((slot) => {
                        const original = planSlotByKey.get(slotKey(slot));
                        const leaver = original ? playerDetails(original.registrationId, original) : { playerName: 'Early leaver', bibNumber: null };
                        const team = slot.team === 0 ? 'Team A' : 'Team B';
                        const label = `Replacement for round ${slot.round}, court ${slot.court}, ${team}, ${slot.position}`;
                        const replacementOptions = suffixReplacementOptions(slot);
                        return (
                          <p className="game-suffix-replacement" key={slotKey(slot)}>
                            <label htmlFor={`suffix-replacement-${slotKey(slot).replaceAll(':', '-')}`}>{label}</label>
                            <span>Replacing {leaver.playerName} — Number {leaver.bibNumber ?? '—'}</span>
                            <select id={`suffix-replacement-${slotKey(slot).replaceAll(':', '-')}`} aria-label={label} value={slot.registrationId} disabled={busy || stalePlan} onChange={(changeEvent) => replaceSuffixSlot(slotKey(slot), changeEvent.target.value)}>
                              <option value="">Choose a paid, checked-in player</option>
                              {replacementOptions.map((player) => <option key={player.registrationId} value={player.registrationId}>{player.playerName} — Number {player.bibNumber}</option>)}
                            </select>
                            {replacementOptions.length === 0 ? <span role="status">No paid and checked-in player is available for round {slot.round}.</span> : null}
                          </p>
                        );
                      })}
                      {!missingSuffixReplacements ? <p>Every later game now has a replacement.</p> : null}
                      <div className="game-edit-actions">
                        <button type="button" onClick={() => void saveSuffix(false)} disabled={busy || missingSuffixReplacements || !suffixDirty || stalePlan}>{busy ? 'Saving...' : 'Save future-round replacements'}</button>
                        <button type="button" className="button-secondary" disabled={busy} onClick={cancelSuffixEdit}>Cancel future-round changes</button>
                      </div>
                      {warnings.length > 0 ? (
                        <div className="game-warning-list" role="alert">
                          <h3>Review these planning warnings</h3>
                          <ul>{warnings.map((warning, index) => <li key={`${warning.code}-${index}`}>{warning.message}</li>)}</ul>
                          <button type="button" onClick={() => void saveSuffix(true)} disabled={busy}>{busy ? 'Saving...' : 'Save future rounds anyway'}</button>
                        </div>
                      ) : null}
                    </section>
                  ) : null}
                </details>
              ) : null}
              {draftMessage ? <div className="message-confirmation" role="status"><p>{draftMessage}</p><Link to={`/admin/events/${eventId}/plan`}>Review draft in Plan Rounds</Link></div> : null}

              {editing ? (
                <section className="game-editor" aria-labelledby="game-editor-title">
                  <h2 id="game-editor-title">Edit round {selectedRound}</h2>
                  <p>Drag one player onto another to swap them, onto a resting player to substitute them, or into Not playing to leave the position open. Choose a replacement before saving.</p>
                  <details ref={moveControlsRef} className="game-move-controls-fallback">
                    <summary>Use player and destination menus instead</summary>
                    <div className="game-move-controls">
                      <label htmlFor="player-to-move">Player to move
                        <select id="player-to-move" value={playerToMove} disabled={busy || stalePlan} onChange={(changeEvent) => setPlayerToMove(changeEvent.target.value)}>
                          <option value="">Choose a player</option>
                          {roster.filter((player) => canPlay(player.registrationId, selectedRound)).map((player) => <option key={player.registrationId} value={player.registrationId}>{player.playerName} — Number {player.bibNumber}{selectedIds.has(player.registrationId) ? ', playing this round' : ', resting or available'}</option>)}
                        </select>
                      </label>
                      <label htmlFor="destination-slot">Destination position
                        <select id="destination-slot" value={destinationSlot} disabled={busy || stalePlan} onChange={(changeEvent) => setDestinationSlot(changeEvent.target.value)}>
                          <option value="">Choose a court position</option>
                          <option value="not-playing">Not playing this round</option>
                          {sortedSlots(editedSlots).map((slot) => {
                            const current = rosterById.get(slot.registrationId) ?? playerDetails(slot.registrationId);
                            return <option key={slotKey(slot)} value={slotKey(slot)}>Court {slot.court}, Team {slot.team === 0 ? 'A' : 'B'}, {slot.position} — {current.playerName}, Number {current.bibNumber ?? '—'}</option>;
                          })}
                        </select>
                      </label>
                      <button type="button" className="button-secondary" disabled={!playerToMove || !destinationSlot || busy || stalePlan} onClick={() => destinationSlot === 'not-playing' ? movePlayerToBench(playerToMove) : movePlayer(playerToMove, destinationSlot)}>Move or substitute</button>
                    </div>
                  </details>
                  <div className="game-edit-actions">
                    <button type="button" onClick={() => void saveRound(false)} disabled={busy || !dirty || missingRoundReplacements || stalePlan}>{busy ? 'Saving...' : `Save round ${selectedRound}`}</button>
                    <button type="button" className="button-secondary" disabled={busy} onClick={cancelEdit}>Cancel changes</button>
                  </div>
                  {missingRoundReplacements ? <p role="status">Choose a resting player for every empty position before saving.</p> : null}
                  {warnings.length > 0 ? (
                    <div className="game-warning-list" role="alert">
                      <h3>Review these planning warnings</h3>
                      <ul>{warnings.map((warning, index) => <li key={`${warning.code}-${index}`}>{warning.message}</li>)}</ul>
                      <button type="button" onClick={() => void saveRound(true)} disabled={busy || missingRoundReplacements}>{busy ? 'Saving...' : 'Save anyway'}</button>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {editing ? (
                <aside className={`game-drop-dock${draggingRegistrationId ? ' is-dragging' : ''}`} aria-label="Places to drop players">
                  <strong>{draggingRegistrationId ? `Moving ${playerDetails(draggingRegistrationId).playerName}` : 'Drag a player'}</strong>
                  <span><b>Green</b> position · <b>Amber</b> resting player</span>
                  <div className="game-not-playing-zone" data-game-bench-drop-zone="true" data-drop-target={dropTarget === 'bench' ? 'true' : undefined} role="region" aria-label={`Not playing in round ${selectedRound}`}>
                    <strong>Not playing</strong>
                    <span>Drop here to take the player out of this round.</span>
                  </div>
                </aside>
              ) : null}

              {viewMode === 'statistics' && availablePlan ? <PlayerStatisticsReport plan={availablePlan} reportPlayers={reportPlayers} assignmentsByPlayer={assignmentsByPlayer} opponentStats={opponentStats} playerDetails={playerDetails} /> : viewMode === 'reference' && availablePlan ? <PlayerReferenceReport client={client} plan={availablePlan} reportPlayers={reportPlayers} assignmentsByPlayer={assignmentsByPlayer} event={event} courtColors={courtColors} /> : roundsToRender.map(renderTeamRound)}

              {viewMode === 'team' ? <section className="game-resting-list" aria-labelledby="resting-players-heading">
                <h2 id="resting-players-heading">Not playing / resting players</h2>
                {editing ? <>
                  <p>Drag onto a named resting player to substitute them, or into the Not playing box. Any open position needs a replacement before you save.</p>
                </> : null}
                {restingPlayers.length ? <ul>{restingPlayers.map((player) => {
                  const wasAssigned = editing && originalRoundPlayerIds.has(player.registrationId);
                  return (
                    <li key={player.registrationId} data-game-resting-id={player.registrationId} data-change-state={wasAssigned ? 'resting' : undefined} data-drop-target={dropTarget === `resting:${player.registrationId}` ? 'true' : undefined}>
                      {editing && !stalePlan ? <button type="button" className={`game-player-drag${draggingRegistrationId === player.registrationId ? ' is-dragging' : ''}`} aria-label={`Move ${player.playerName}, Number ${player.bibNumber ?? '—'}`} onClick={() => { if (!suppressMoveClick.current) selectPlayerForMove(player.registrationId); }} onPointerDown={(event) => startPointerDrag(event, player.registrationId)} onPointerMove={movePointerDrag} onPointerUp={finishPointerDrag} onPointerCancel={cancelPointerDrag}>{player.playerName}</button> : player.playerName}
                      {' '}<span>Number {player.bibNumber ?? '—'}</span>{wasAssigned ? <span className="game-change-label">Not playing this round</span> : null}
                    </li>
                  );
                })}</ul> : <p>No players are waiting to play in round {selectedRound}.</p>}
              </section> : null}

            </>
          )}
            </>
          ) : null}
        </section>
      </div>
    </section>
  );
}
