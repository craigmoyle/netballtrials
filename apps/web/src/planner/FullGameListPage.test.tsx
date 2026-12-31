import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Link, RouterProvider, useParams } from 'react-router-dom';
import { POSITIONS, type EventCourtColorDTO, type GamePlayerDTO, type PlanRevisionSummaryDTO, type RoundPlanDTO, type RoundPlanPlayerDTO, type RoundSlotDTO } from '@netball-trials/types';
import { ApiError } from '../api/client';
import { EventWorkflowNav } from '../admin/EventWorkflowNav';
import { FullGameListPage } from './FullGameListPage';

const testRouters: ReturnType<typeof createMemoryRouter>[] = [];

afterEach(() => {
  cleanup();
  for (const router of testRouters) router.dispose();
  testRouters.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const event = {
  id: 'event-1', name: '15/U Ladies', competitionYear: 2027, division: '15/U', section: 'Ladies',
  eventDate: '2027-09-12T00:00:00.000Z', venue: 'SNC', startTime: '08:30', endTime: '12:00',
  gameStartTime: '09:00', registrationFeeCents: 3500, courts: 2,
  rank1Min: 1, rank2Min: 0, rank3Min: 0, playMinutes: 8, changeoverMinutes: 2,
  minAge: 12, maxAge: 15, policyUrl: null, policyDocumentName: null, status: 'OPEN',
};

function makePlayers(): RoundPlanPlayerDTO[] {
  return Array.from({ length: 28 }, (_, index) => ({
    registrationId: `player-${index}`,
    playerName: `Player ${index + 1}`,
    bibNumber: index + 1,
    rank1Position: POSITIONS[index % POSITIONS.length],
    rank2Position: null,
    rank3Position: null,
    optInExtraPositions: true,
    active: true,
  }));
}

function makePlan(overrides: Partial<RoundPlanDTO> = {}): RoundPlanDTO {
  const players = makePlayers();
  const slots: RoundSlotDTO[] = [];
  for (let round = 1; round <= 2; round += 1) {
    for (let court = 1; court <= 2; court += 1) {
      for (const [positionIndex, position] of POSITIONS.entries()) {
        for (const team of [0, 1]) {
          const placeIndex = (court - 1) * 14 + positionIndex * 2 + team;
          const player = players[(placeIndex + (round - 1) * 14) % players.length];
          slots.push({
            id: `slot-${round}-${court}-${position}-${team}`, round, court, position, team,
            registrationId: player.registrationId, playerName: player.playerName, bibNumber: player.bibNumber,
          });
        }
      }
    }
  }
  return {
    id: 'plan-1', eventId: event.id, status: 'PUBLISHED', revision: 1, sourcePlanId: null, frozenThroughRound: 0,
    seed: 1, rounds: 2, courts: 2, playMinutes: 8, changeoverMinutes: 2, windowMinutes: 150,
    rank1Min: 1, rank2Min: 0, rank3Min: 0, eventName: event.name, eventDate: event.eventDate,
    venue: event.venue, gameStartTime: event.gameStartTime, createdAt: '2027-08-01T00:00:00.000Z',
    publishedAt: '2027-08-01T00:00:00.000Z', slots, players, validationWarnings: [], ...overrides,
  };
}

const plan = makePlan({ revision: 2, sourcePlanId: 'plan-0' });
const roster: GamePlayerDTO[] = plan.players.map((player) => ({
  registrationId: player.registrationId, playerName: player.playerName, bibNumber: player.bibNumber!,
  rank1Position: player.rank1Position, rank2Position: player.rank2Position, rank3Position: player.rank3Position,
  optInExtraPositions: player.optInExtraPositions,
}));
const colors: EventCourtColorDTO[] = [
  { court: 1, teamAColor: { id: 'white', name: 'White', hex: '#FFFFFF', archivedAt: null }, teamBColor: { id: 'black', name: 'Black', hex: '#111111', archivedAt: null } },
  { court: 2, teamAColor: { id: 'grey', name: 'Grey', hex: '#777777', archivedAt: null }, teamBColor: { id: 'orange', name: 'Orange', hex: '#F28C28', archivedAt: null } },
];
const revisions: PlanRevisionSummaryDTO[] = [
  { id: 'plan-1', revision: 2, status: 'PUBLISHED', sourcePlanId: 'plan-0', frozenThroughRound: 0, createdAt: '2027-08-02T00:00:00.000Z', publishedAt: '2027-08-02T00:00:00.000Z', validationWarnings: [] },
  { id: 'plan-0', revision: 1, status: 'PUBLISHED', sourcePlanId: null, frozenThroughRound: 0, createdAt: '2027-08-01T00:00:00.000Z', publishedAt: '2027-08-01T00:00:00.000Z', validationWarnings: [] },
];

const reportNames = ['Player One', 'Player Two', 'Position Mismatch', 'Early Leaver', 'Player Five', 'Player Six', 'Player Seven', 'Player Eight', 'Player Nine', 'Player Ten', 'Player Eleven', 'Player Twelve', 'Player Thirteen', 'Player Fourteen', 'Reserve Player', 'Resting Player'];
const reportPreferences = ['GS', 'GA', 'WD', 'C', 'GK', 'GS', 'GA', 'WA', 'WA', 'C', 'WD', 'GD', 'GD', 'GK', 'GA', 'WA'] as const;
const reportPlayers: RoundPlanPlayerDTO[] = reportNames.map((playerName, index) => ({
  registrationId: `report-player-${index + 1}`,
  playerName,
  bibNumber: index + 1,
  rank1Position: reportPreferences[index],
  rank2Position: index === 1 ? 'GS' : null,
  rank3Position: null,
  optInExtraPositions: true,
  active: index !== 3,
}));
const reportAssignments: Array<{ round: number; positions: Record<(typeof POSITIONS)[number], readonly [string, string]> }> = [
  { round: 1, positions: { GS: ['report-player-1', 'report-player-6'], GA: ['report-player-2', 'report-player-7'], WA: ['report-player-8', 'report-player-9'], C: ['report-player-4', 'report-player-10'], WD: ['report-player-11', 'report-player-12'], GD: ['report-player-13', 'report-player-14'], GK: ['report-player-3', 'report-player-5'] } },
  { round: 2, positions: { GS: ['report-player-1', 'report-player-2'], GA: ['report-player-3', 'report-player-6'], WA: ['report-player-7', 'report-player-8'], C: ['report-player-9', 'report-player-10'], WD: ['report-player-11', 'report-player-12'], GD: ['report-player-13', 'report-player-14'], GK: ['report-player-5', 'report-player-15'] } },
];
const reportSlots: RoundSlotDTO[] = reportAssignments.flatMap(({ round, positions }) =>
  POSITIONS.flatMap((position) => positions[position].map((registrationId, team) => {
    const player = reportPlayers.find((candidate) => candidate.registrationId === registrationId)!;
    return {
      id: `report-slot-${round}-${position}-${team}`, round, court: 1, position, team,
      registrationId, playerName: player.playerName, bibNumber: player.bibNumber,
    };
  })),
);
const lateReportPlayer: GamePlayerDTO = {
  registrationId: 'report-late', playerName: 'Late Arrival', bibNumber: 99, rank1Position: 'GA',
  rank2Position: null, rank3Position: null, optInExtraPositions: true,
};
const reportRoster: GamePlayerDTO[] = [
  ...reportPlayers.map(({ registrationId, playerName, bibNumber, rank1Position, rank2Position, rank3Position, optInExtraPositions }) => ({
    registrationId, playerName, bibNumber: bibNumber!, rank1Position, rank2Position, rank3Position, optInExtraPositions,
  })),
  lateReportPlayer,
];
const reportPlan = makePlan({ id: 'report-plan', revision: 2, sourcePlanId: 'plan-0', rounds: 2, courts: 1, players: reportPlayers, slots: reportSlots });

function makeClient(overrides: Record<string, unknown> = {}) {
  return {
    getEvent: vi.fn().mockResolvedValue(event),
    getPublishedPlan: vi.fn().mockResolvedValue(plan),
    getGameRoster: vi.fn().mockResolvedValue(roster),
    getPlanRevisions: vi.fn().mockResolvedValue(revisions),
    getPlanRevision: vi.fn().mockResolvedValue(makePlan({ id: 'plan-0', revision: 1, sourcePlanId: null })),
    getCourtColors: vi.fn().mockResolvedValue(colors),
    recordExport: vi.fn().mockResolvedValue(undefined),
    saveManualRound: vi.fn().mockResolvedValue({ ok: true, plan }),
    completePlanRound: vi.fn().mockResolvedValue({ ok: true, plan: makePlan({ id: 'completed-plan', revision: 3, sourcePlanId: plan.id, frozenThroughRound: 1 }) }),
    regeneratePlan: vi.fn().mockResolvedValue({ ok: true, plan: makePlan({ id: 'draft-3', status: 'DRAFT', revision: 3, sourcePlanId: plan.id }) }),
    saveManualSuffix: vi.fn().mockResolvedValue({ ok: true, plan }),
    returnPlayerToPlan: vi.fn(),
    ...overrides,
  };
}

function RoutedGameList({ client }: { client: Record<string, unknown> }) {
  const { eventId } = useParams();
  const currentEventId = eventId ?? 'event-1';
  return <><Link to="/leave-schedule">Leave Full Game List</Link><EventWorkflowNav eventId={currentEventId} /><FullGameListPage client={client as any} eventId={currentEventId} /></>;
}

function renderPageWithRouter(client = makeClient(), eventId = 'event-1', search = '') {
  const router = createMemoryRouter([
    { path: '/admin/events/:eventId/games', element: <RoutedGameList client={client} /> },
    { path: '/leave-schedule', element: <h1>Left schedule</h1> },
  ], { initialEntries: [`/admin/events/${eventId}/games${search}`] });
  testRouters.push(router);
  render(<RouterProvider router={router} />);
  return router;
}

function renderPage(client = makeClient()) {
  renderPageWithRouter(client);
  return client;
}

function editRoundOne() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
}

function makeMove(playerId = 'player-0', target = '1:1:GA:0') {
  editRoundOne();
  fireEvent.change(screen.getByLabelText('Player to move'), { target: { value: playerId } });
  fireEvent.change(screen.getByLabelText('Destination position'), { target: { value: target } });
  fireEvent.click(screen.getByRole('button', { name: 'Move or substitute' }));
}

function openRosterChanges() {
  const summary = screen.getByText('Roster changes');
  if (!summary.closest('details')?.open) fireEvent.click(summary);
}

describe('FullGameListPage', () => {
  it('keeps the page heading stable while the published schedule loads', async () => {
    let resolveEvent!: (loadedEvent: typeof event) => void;
    const pendingEvent = new Promise<typeof event>((resolve) => { resolveEvent = resolve; });
    const client = makeClient({ getEvent: vi.fn(() => pendingEvent), getPublishedPlan: vi.fn().mockResolvedValue(null), getPlanRevisions: vi.fn().mockResolvedValue([]) });
    renderPage(client);
    const heading = screen.getByRole('heading', { name: 'Full Game List' });
    expect(screen.getByRole('status')).toHaveTextContent('Loading game list...');

    resolveEvent(event);
    await screen.findByText('No published game plan yet.');
    expect(screen.getByRole('heading', { name: 'Full Game List' })).toBe(heading);
  });

  it('warns before leaving dirty schedule edits and preserves them if navigation is canceled', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const router = renderPageWithRouter();
    await screen.findByText('Active revision 2');

    const cleanUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanUnload);
    expect(cleanUnload.defaultPrevented).toBe(false);
    makeMove();
    expect(screen.getByRole('button', { name: 'Save round 1' })).toBeEnabled();
    const dirtyUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyUnload);
    expect(dirtyUnload.defaultPrevented).toBe(true);
    expect(setItem).not.toHaveBeenCalled();

    const leave = screen.getByRole('link', { name: 'Leave Full Game List' });
    fireEvent.click(leave);
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(router.state.location.pathname).toBe('/admin/events/event-1/games');
    expect(screen.getByRole('button', { name: 'Save round 1' })).toBeEnabled();

    fireEvent.click(leave);
    expect(await screen.findByRole('heading', { name: 'Left schedule' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/leave-schedule');
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it.each(['round', 'early leaver'])('discards an unsaved %s edit when switching to Player Statistics', async (edit) => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();
    await screen.findByText('Active revision 2');
    if (edit === 'round') makeMove();
    else {
      openRosterChanges();
      fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));
      fireEvent.click(screen.getByLabelText('Remove Player 1 from round 1 onward'));
      fireEvent.click(screen.getByRole('button', { name: 'Manual replacements' }));
    }
    expect(screen.getByRole('button', { name: 'Revision history' })).toBeDisabled();

    fireEvent.click(screen.getByRole('link', { name: 'Player Statistics' }));
    await screen.findByRole('table', { name: 'Player Statistics' });
    expect(screen.getByRole('button', { name: 'Revision history' })).toBeEnabled();
    fireEvent.click(screen.getByRole('link', { name: 'Player Reference' }));
    await screen.findByRole('table', { name: 'Player Reference' });
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('allows clean Full Game List navigation without a confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const router = renderPageWithRouter();
    await screen.findByRole('heading', { name: 'Full Game List' });

    fireEvent.click(screen.getByRole('link', { name: 'Leave Full Game List' }));

    expect(await screen.findByRole('heading', { name: 'Left schedule' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/leave-schedule');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('clears the previous event context while a different event loads', async () => {
    let holdSecondEvent!: Promise<typeof event>;
    const client = makeClient();
    const router = renderPageWithRouter(client);
    await screen.findByText('Active revision 2');
    holdSecondEvent = new Promise<typeof event>(() => undefined);
    client.getEvent.mockReturnValueOnce(holdSecondEvent);

    await router.navigate('/admin/events/event-2/games');

    expect(await screen.findByRole('status')).toHaveTextContent('Loading game list...');
    expect(screen.queryByText('15/U Ladies')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View revision 1' })).not.toBeInTheDocument();
  });

  it('does not apply a save response to a different event after navigation', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    let resolveSave!: (result: { ok: true; plan: RoundPlanDTO }) => void;
    const delayedSave = new Promise<{ ok: true; plan: RoundPlanDTO }>((resolve) => { resolveSave = resolve; });
    const nextEvent = { ...event, id: 'event-2', name: 'New Event', division: '17/U' };
    const nextPlan = makePlan({ id: 'plan-3', eventId: 'event-2', eventName: nextEvent.name, revision: 3, sourcePlanId: 'plan-1' });
    const client = makeClient({
      getEvent: vi.fn().mockResolvedValueOnce(event).mockResolvedValueOnce(nextEvent),
      getPublishedPlan: vi.fn().mockResolvedValueOnce(plan).mockResolvedValueOnce(nextPlan),
      saveManualRound: vi.fn(() => delayedSave),
    });
    const router = renderPageWithRouter(client);
    await screen.findByText('Active revision 2');
    makeMove();
    fireEvent.click(screen.getByRole('button', { name: 'Save round 1' }));
    await waitFor(() => expect(client.saveManualRound).toHaveBeenCalledTimes(1));

    await router.navigate('/admin/events/event-2/games');
    await screen.findByText('Active revision 3');
    resolveSave({ ok: true, plan });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByText('New Event')).toBeInTheDocument();
    expect(screen.getByText('Active revision 3')).toBeInTheDocument();
    expect(screen.queryByText('Revision 2 is now active.')).not.toBeInTheDocument();
  });

  it.each(['success', 'failure'])('ignores a delayed history %s after switching A to B and back to A', async (outcome) => {
    let resolveHistory!: (value: RoundPlanDTO) => void;
    let rejectHistory!: (reason: Error) => void;
    const history = new Promise<RoundPlanDTO>((resolve, reject) => { resolveHistory = resolve; rejectHistory = reject; });
    const client = makeClient({ getPlanRevision: vi.fn(() => history) });
    const router = renderPageWithRouter(client);
    fireEvent.click(await screen.findByRole('button', { name: 'Revision history' }));
    fireEvent.click(screen.getByRole('button', { name: 'View revision 1' }));
    expect(client.getPlanRevision).toHaveBeenCalledWith('event-1', 'plan-0');

    await act(async () => { await router.navigate('/admin/events/event-2/games'); });
    await screen.findByText('Active revision 2');
    await act(async () => { await router.navigate('/admin/events/event-1/games'); });
    await screen.findByText('Active revision 2');
    makeMove();

    await act(async () => {
      if (outcome === 'success') resolveHistory(makePlan({ id: 'plan-0', revision: 1 }));
      else rejectHistory(new Error('offline'));
    });

    expect(screen.queryByText(/read-only/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save round 1' })).toBeEnabled();
    expect(within(screen.getByRole('table', { name: 'Round 1, Court 1, Team A' })).getByRole('row', { name: /GS Player 3/ })).toBeInTheDocument();
  });

  it('groups rounds, courts, Team A/B and positions, showing color names and player Numbers', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    await screen.findByRole('table', { name: 'Round 1, Court 1, Team A' });

    expect(screen.getAllByRole('table').slice(0, 4).map((table) => within(table).getByRole('caption').textContent)).toEqual([
      'Round 1, Court 1, Team A', 'Round 1, Court 1, Team B', 'Round 1, Court 2, Team A', 'Round 1, Court 2, Team B',
    ]);
    const firstTeam = screen.getAllByRole('table')[0];
    expect(within(firstTeam).getAllByRole('row').slice(1).map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['GS', 'GA', 'WA', 'C', 'WD', 'GD', 'GK']);
    expect(within(firstTeam).getByRole('columnheader', { name: 'Number' })).toBeInTheDocument();
    expect(screen.getAllByText('White').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Black').length).toBeGreaterThan(0);
    expect(within(firstTeam).getByText('Player 1')).toBeInTheDocument();
    expect(within(firstTeam).getByText('1')).toBeInTheDocument();
    expect(screen.getAllByLabelText('White bib colour swatch')[0]).toHaveStyle({ backgroundColor: '#FFFFFF' });
  });

  it('filters team view by round and preserves All rounds', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });

    const teamRound = screen.getByLabelText('Show round');
    expect(teamRound).toHaveValue('all');
    const roundNavigation = screen.getByRole('group', { name: 'Jump to a round' });
    expect(within(roundNavigation).getAllByRole('button')).toHaveLength(plan.rounds);
    const roundTwoHeading = document.getElementById('game-round-2')!;
    roundTwoHeading.scrollIntoView = vi.fn();
    fireEvent.click(within(roundNavigation).getByRole('button', { name: 'Round 2' }));
    expect(roundTwoHeading.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    expect(teamRound).toHaveValue('all');
    expect(teamRound.closest('.full-game-round-filter')).not.toBeNull();
    expect(teamRound.closest('label')).toHaveClass('full-game-round-filter-label');
    expect(screen.getAllByRole('table')).toHaveLength(8);
    fireEvent.change(teamRound, { target: { value: '2' } });
    expect(screen.queryByRole('group', { name: 'Jump to a round' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('table')).toHaveLength(4);
    expect(screen.getAllByRole('table').every((table) => within(table).getByRole('caption').textContent?.startsWith('Round 2'))).toBe(true);

    fireEvent.change(teamRound, { target: { value: 'all' } });
    expect(screen.getAllByRole('table')).toHaveLength(8);
    expect(screen.getByRole('group', { name: 'Jump to a round' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Position View' })).not.toBeInTheDocument();
  });

  it('says when a checked-in player is missing from the plan, and still completes the round', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    const client = renderPage(makeClient({ getGameRoster: vi.fn().mockResolvedValue([...roster, lateReportPlayer]) }));
    expect(await screen.findByText(/Who is playing has changed/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'update the plan' })).toHaveAttribute('href', '/admin/events/event-1/plan');
    fireEvent.click(screen.getByRole('button', { name: 'Complete round 1' }));
    expect(await screen.findByText('Round 1 is complete and frozen.')).toBeInTheDocument();
    expect(client.completePlanRound).toHaveBeenCalledWith('event-1', 1, 'plan-1');
  });

  it('completes and freezes the next round through the active plan', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    const completed = makePlan({ id: 'completed-plan', revision: 3, sourcePlanId: plan.id, frozenThroughRound: 1 });
    const completePlanRound = vi.fn().mockResolvedValue({ ok: true, plan: completed });
    renderPage(makeClient({ completePlanRound }));
    await screen.findByText('Active revision 2');

    fireEvent.click(screen.getByRole('button', { name: 'Complete round 1' }));

    expect(await screen.findByText('Active revision 3')).toBeInTheDocument();
    expect(screen.getByText('Round 1 is complete and frozen.')).toBeInTheDocument();
    expect(completePlanRound).toHaveBeenCalledWith('event-1', 1, 'plan-1');
    expect(screen.getByRole('button', { name: 'Complete round 2' })).toBeInTheDocument();
  });

  it('does not offer edits for rounds in the frozen prefix', async () => {
    const frozenPlan = makePlan({ frozenThroughRound: 1 });
    renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(frozenPlan) }));
    await screen.findByRole('heading', { name: 'Full Game List' });

    expect(screen.getByText('This round is frozen and cannot be changed.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit round 1' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit round 2' })).toBeInTheDocument();
  });

  it('keeps roster controls collapsed until needed so assignments lead the mobile view', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });

    const rosterChanges = screen.getByText('Roster changes');
    expect(rosterChanges.closest('details')).not.toHaveAttribute('open');
    expect(screen.getByRole('button', { name: 'Remove early leaver' })).not.toBeVisible();
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeInTheDocument();
    fireEvent.click(rosterChanges);
    expect(screen.getByRole('button', { name: 'Remove early leaver' })).toBeInTheDocument();
  });

  it('does not discard a local edit when revision history is unavailable', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    makeMove();

    expect(screen.getByRole('button', { name: 'Revision history' })).toBeDisabled();
    expect(screen.getByText(/save or cancel the round changes before opening revision history/i)).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Round 1, Court 1, Team A' })).getByText('Player 3')).toBeInTheDocument();
  });

  it('opens revision history as a read-only view', async () => {
    const client = renderPage();
    await screen.findByRole('button', { name: 'Revision history' });
    fireEvent.click(screen.getByRole('button', { name: 'Revision history' }));
    fireEvent.click(await screen.findByRole('button', { name: 'View revision 1' }));

    expect(await screen.findByText('Viewing revision 1 — read-only')).toBeInTheDocument();
    expect(client.getPlanRevision).toHaveBeenCalledWith('event-1', 'plan-0');
    expect(screen.queryByRole('button', { name: 'Edit round 1' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return to active revision' })).toBeInTheDocument();
  });

  it('shows a dash for a resting player without a number in revision history', async () => {
    const historical = makePlan({ id: 'plan-0', revision: 1, sourcePlanId: null });
    historical.players = [...historical.players, {
      registrationId: 'unnumbered', playerName: 'Unnumbered Player', bibNumber: null, rank1Position: 'GS',
      rank2Position: null, rank3Position: null, optInExtraPositions: true, active: true,
    }];
    renderPage(makeClient({ getPlanRevision: vi.fn().mockResolvedValue(historical) }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revision history' }));
    fireEvent.click(await screen.findByRole('button', { name: 'View revision 1' }));
    await screen.findByText('Viewing revision 1 — read-only');

    const resting = within(screen.getByRole('region', { name: 'Not playing / resting players' }));
    expect(resting.getByText('Unnumbered Player').closest('li')).toHaveTextContent('Unnumbered Player Number —');
    expect(resting.queryByText('Number 0')).not.toBeInTheDocument();
  });

  it('links an empty event to Plan Rounds', async () => {
    renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(null), getPlanRevisions: vi.fn().mockResolvedValue([]) }));
    expect(await screen.findByText('No published game plan yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Plan Rounds' })).toHaveAttribute('href', '/admin/events/event-1/plan');
  });

  it('lets an Admin mark an early leaver and request a reviewed suffix draft', async () => {
    const currentPlan = makePlan({ frozenThroughRound: 1, revision: 2, sourcePlanId: 'plan-0' });
    const client = renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(currentPlan) }));
    await screen.findByText('Active revision 2');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));
    expect(screen.getByLabelText('Remove future assignments from round')).toHaveValue('2');
    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 2 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild future rounds' }));

    await waitFor(() => expect(client.regeneratePlan).toHaveBeenCalledWith('event-1', 2, currentPlan.id, ['player-0']));
    expect(await screen.findByText('Draft revision 3 is ready for review.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review draft in Plan Rounds' })).toHaveAttribute('href', '/admin/events/event-1/plan');
    expect(screen.getByText('Active revision 2')).toBeInTheDocument();
  });

  it('substitutes a resting arrival throughout the suffix and requires warning confirmation', async () => {
    const currentPlan = makePlan({ frozenThroughRound: 1, revision: 2, sourcePlanId: 'plan-0' });
    const lateArrival: GamePlayerDTO = {
      registrationId: 'late-player', playerName: 'Late Arrival', bibNumber: 99, rank1Position: 'GS',
      rank2Position: null, rank3Position: null, optInExtraPositions: true,
    };
    const client = renderPage(makeClient({
      getPublishedPlan: vi.fn().mockResolvedValue(currentPlan),
      getGameRoster: vi.fn().mockResolvedValue([...roster, lateArrival]),
      saveManualSuffix: vi.fn()
        .mockResolvedValueOnce({ ok: false, reason: 'warnings_required', warnings: [{ code: 'position_preference_warning', message: 'Review the suffix positions.' }] })
        .mockResolvedValueOnce({ ok: true, plan }),
    }));
    await screen.findByText('Active revision 2');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));
    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 2 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Manual replacements' }));
    fireEvent.change(screen.getByLabelText('Replacement for round 2, court 2, Team A, GS'), { target: { value: 'late-player' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save future-round replacements' }));

    expect(await screen.findByText('Review the suffix positions.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save future rounds anyway' })).toBeInTheDocument();
    const firstInput = client.saveManualSuffix.mock.calls[0][1] as { sourcePlanId: string; fromRound: number; removedRegistrationIds: string[]; overrideWarnings: boolean; slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> };
    expect(firstInput).toMatchObject({ sourcePlanId: 'plan-1', fromRound: 2, removedRegistrationIds: ['player-0'], overrideWarnings: false });
    expect(firstInput.slots).toHaveLength(28);
    expect(firstInput.slots.some((slot) => slot.round === 2 && slot.registrationId === 'player-0')).toBe(false);
    expect(firstInput.slots).toContainEqual(expect.objectContaining({ round: 2, registrationId: 'late-player' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save future rounds anyway' }));
    await waitFor(() => expect(client.saveManualSuffix).toHaveBeenCalledTimes(2));
    expect((client.saveManualSuffix.mock.calls[1][1] as { overrideWarnings: boolean }).overrideWarnings).toBe(true);
  });

  it('keeps substitutions local until save and Cancel restores the active schedule', async () => {
    const lateArrival: GamePlayerDTO = {
      registrationId: 'late-player', playerName: 'Late Arrival', bibNumber: 99, rank1Position: 'GS',
      rank2Position: null, rank3Position: null, optInExtraPositions: true,
    };
    const client = renderPage(makeClient({ getGameRoster: vi.fn().mockResolvedValue([...roster, lateArrival]) }));
    await screen.findByRole('heading', { name: 'Full Game List' });
    makeMove('late-player', '1:1:GS:0');

    expect(screen.getByText('Late Arrival')).toBeInTheDocument();
    expect(screen.getByText('Not playing / resting players')).toBeInTheDocument();
    expect(client.saveManualRound).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel changes' }));
    expect(within(screen.getByRole('table', { name: 'Round 1, Court 1, Team A' })).queryByText('Late Arrival')).not.toBeInTheDocument();
    expect(screen.getByText('Late Arrival')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Round 1, Court 1, Team A' })).getByText('Player 1')).toBeInTheDocument();
    expect(client.saveManualRound).not.toHaveBeenCalled();
  });

  it('swaps assigned players and saves only the selected round with the source revision', async () => {
    const client = renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    makeMove();
    expect(within(screen.getByRole('table', { name: 'Round 1, Court 1, Team A' })).getByText('Player 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save round 1' }));

    await waitFor(() => expect(client.saveManualRound).toHaveBeenCalledTimes(1));
    const [, round, input] = client.saveManualRound.mock.calls[0] as [string, number, { sourcePlanId: string; overrideWarnings: boolean; slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> }];
    expect(round).toBe(1);
    expect(input.sourcePlanId).toBe('plan-1');
    expect(input.overrideWarnings).toBe(false);
    expect(input.slots).toHaveLength(28);
    expect(input.slots).toContainEqual(expect.objectContaining({ round: 1, court: 1, position: 'GS', team: 0, registrationId: 'player-2' }));
    expect(input.slots.every((slot) => slot.round === 1)).toBe(true);
  });

  it('supports pointer drag and drop to swap assigned players and keeps the menu fallback', async () => {
    const client = renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
    const table = screen.getByRole('table', { name: 'Round 1, Court 1, Team A' });
    const source = within(table).getByRole('button', { name: 'Move Player 1, Number 1' });
    const destination = within(table).getByRole('row', { name: /GA Player 3/ });
    const original = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => destination) });
    try {
      fireEvent.pointerDown(source, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
      fireEvent.pointerUp(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
    } finally {
      if (original) Object.defineProperty(document, 'elementFromPoint', original);
      else Reflect.deleteProperty(document, 'elementFromPoint');
    }

    expect(within(table).getByRole('row', { name: /GS Player 3/ })).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /GA Player 1/ })).toBeInTheDocument();
    expect(screen.getByText('Use player and destination menus instead')).toBeInTheDocument();
    expect(client.saveManualRound).not.toHaveBeenCalled();
  });

  it('supports dropping an assigned player into the not-playing zone', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
    const source = screen.getByRole('button', { name: 'Move Player 1, Number 1' });
    const zone = screen.getByRole('region', { name: 'Not playing in round 1' });
    const original = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => zone) });
    try {
      fireEvent.pointerDown(source, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
      expect(zone).toHaveAttribute('data-drop-target', 'true');
      fireEvent.pointerUp(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
    } finally {
      if (original) Object.defineProperty(document, 'elementFromPoint', original);
      else Reflect.deleteProperty(document, 'elementFromPoint');
    }
    expect(screen.getByRole('row', { name: /GS.*replacement needed/i })).toBeInTheDocument();
  });

  it('auto-scrolls while a drag stays near a viewport edge', async () => {
    const originalElementFromPoint = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => null) });
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    let frame: FrameRequestCallback | undefined;
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { frame ??= callback; return 1; });
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
    const source = screen.getByRole('button', { name: 'Move Player 1, Number 1' });
    fireEvent.pointerDown(source, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: window.innerHeight - 4 });
    expect(request).toHaveBeenCalled();
    frame?.(1);
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ top: expect.any(Number) }));
    fireEvent.pointerCancel(source, { pointerId: 1, pointerType: 'touch' });
    expect(cancel).toHaveBeenCalledWith(1);
    if (originalElementFromPoint) Object.defineProperty(document, 'elementFromPoint', originalElementFromPoint);
    else Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('keeps the not-playing drop dock visible while editing', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
    const dock = screen.getByRole('complementary', { name: 'Places to drop players' });
    expect(dock).toHaveTextContent('Drag a player');
    expect(dock).toContainElement(screen.getByRole('region', { name: 'Not playing in round 1' }));
  });

  it('supports dropping an assigned player onto a resting player to substitute them', async () => {
    const lateArrival: GamePlayerDTO = {
      registrationId: 'late-player', playerName: 'Late Arrival', bibNumber: 99, rank1Position: 'GS',
      rank2Position: null, rank3Position: null, optInExtraPositions: true,
    };
    renderPage(makeClient({ getGameRoster: vi.fn().mockResolvedValue([...roster, lateArrival]) }));
    await screen.findByRole('heading', { name: 'Full Game List' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
    const source = screen.getByRole('button', { name: 'Move Player 1, Number 1' });
    const restingPlayer = screen.getByRole('button', { name: 'Move Late Arrival, Number 99' });
    const original = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => restingPlayer) });
    try {
      fireEvent.pointerDown(source, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
      fireEvent.pointerUp(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
    } finally {
      if (original) Object.defineProperty(document, 'elementFromPoint', original);
      else Reflect.deleteProperty(document, 'elementFromPoint');
    }

    const teamA = screen.getByRole('table', { name: 'Round 1, Court 1, Team A' });
    expect(within(teamA).getByText('Late Arrival')).toBeInTheDocument();
    expect(within(teamA).queryByText('Player 1')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Not playing / resting players' })).getByText('Player 1')).toBeInTheDocument();
  });

  it('lets an assigned player rest for the round, then fills the vacancy from resting players', async () => {
    const reserve: GamePlayerDTO = {
      registrationId: 'late-player', playerName: 'Late Arrival', bibNumber: 99, rank1Position: 'GS',
      rank2Position: null, rank3Position: null, optInExtraPositions: true,
    };
    const client = renderPage(makeClient({ getGameRoster: vi.fn().mockResolvedValue([...roster, reserve]) }));
    await screen.findByRole('heading', { name: 'Full Game List' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
    const table = screen.getByRole('table', { name: 'Round 1, Court 1, Team A' });
    const source = within(table).getByRole('button', { name: 'Move Player 1, Number 1' });
    const restingZone = screen.getByRole('region', { name: 'Not playing / resting players' });
    const benchZone = screen.getByRole('region', { name: 'Not playing in round 1' });
    const original = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => benchZone) });
    try {
      fireEvent.pointerDown(source, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
      fireEvent.pointerUp(source, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
    } finally {
      if (original) Object.defineProperty(document, 'elementFromPoint', original);
      else Reflect.deleteProperty(document, 'elementFromPoint');
    }

    const vacancy = within(table).getByRole('row', { name: /GS.*replacement needed/i });
    expect(vacancy).toHaveAttribute('data-change-state', 'vacated');
    expect(screen.getByRole('button', { name: /save round 1/i })).toBeDisabled();
    expect(within(restingZone).getByText('Player 1')).toBeInTheDocument();

    const replacement = within(vacancy).getByRole('combobox', { name: /replacement player for round 1, court 1, team a, GS/i });
    fireEvent.change(replacement, { target: { value: 'late-player' } });
    expect(within(table).getByRole('row', { name: /GS.*Late Arrival/i })).toHaveAttribute('data-change-state', 'replacement');
    expect(screen.getByRole('button', { name: /save round 1/i })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /save round 1/i }));

    await waitFor(() => expect(client.saveManualRound).toHaveBeenCalledTimes(1));
    const [, round, input] = client.saveManualRound.mock.calls[0] as [string, number, { slots: Array<{ round: number; registrationId: string }> }];
    expect(round).toBe(1);
    expect(input.slots).toHaveLength(28);
    expect(input.slots.every((slot) => slot.registrationId)).toBe(true);
    expect(input.slots.find((slot) => slot.round === 1 && slot.registrationId === 'late-player')).toBeTruthy();
    expect(screen.queryByText('Replacement')).not.toBeInTheDocument();
    expect(screen.queryByText('Replacement needed')).not.toBeInTheDocument();
  });

  it('offers the resting action through the accessible player and destination menus', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
    fireEvent.click(screen.getByText('Use player and destination menus instead'));
    fireEvent.change(screen.getByLabelText('Player to move'), { target: { value: 'player-0' } });
    fireEvent.change(screen.getByLabelText('Destination position'), { target: { value: 'not-playing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move or substitute' }));
    expect(screen.getByRole('row', { name: /GS.*replacement needed/i })).toHaveAttribute('data-change-state', 'vacated');
  });

  it('clears edit highlights after canceling the round', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    makeMove();
    expect(screen.getAllByText('Moved').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel changes' }));
    expect(screen.queryByText('Moved')).not.toBeInTheDocument();
  });

  it('keeps hard validation errors blocking and retains the local edit for correction', async () => {
    renderPage(makeClient({
      saveManualRound: vi.fn().mockResolvedValue({ ok: false, reason: 'invalid_plan', errors: [{ code: 'no_solution', message: 'Every court position needs a player.' }] }),
    }));
    await screen.findByRole('heading', { name: 'Full Game List' });
    makeMove();
    fireEvent.click(screen.getByRole('button', { name: 'Save round 1' }));

    expect(await screen.findByText('Every court position needs a player.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save anyway' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel changes' })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Round 1, Court 1, Team A' })).getByText('Player 3')).toBeInTheDocument();
  });

  it('requires a separate Save anyway action for soft warnings', async () => {
    const client = renderPage(makeClient({
      saveManualRound: vi.fn()
        .mockResolvedValueOnce({ ok: false, reason: 'warnings_required', warnings: [{ code: 'position_preference_warning', message: 'Check the position preference.' }] })
        .mockResolvedValueOnce({ ok: true, plan }),
    }));
    await screen.findByRole('heading', { name: 'Full Game List' });
    makeMove();
    fireEvent.click(screen.getByRole('button', { name: 'Save round 1' }));

    expect(await screen.findByText('Check the position preference.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save anyway' })).toBeInTheDocument();
    const firstInput = client.saveManualRound.mock.calls[0][2] as { overrideWarnings: boolean };
    expect(firstInput.overrideWarnings).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save anyway' }));
    await waitFor(() => expect(client.saveManualRound).toHaveBeenCalledTimes(2));
    expect((client.saveManualRound.mock.calls[1][2] as { overrideWarnings: boolean }).overrideWarnings).toBe(true);
  });

  it('preserves local edits on stale revision and requires explicit refresh', async () => {
    const newer = makePlan({ id: 'plan-2', revision: 3, sourcePlanId: 'plan-1' });
    renderPage(makeClient({
      getPublishedPlan: vi.fn().mockResolvedValueOnce(plan).mockResolvedValueOnce(newer),
      saveManualRound: vi.fn().mockRejectedValue(new ApiError(409, 'stale_plan')),
    }));
    await screen.findByRole('heading', { name: 'Full Game List' });
    makeMove();
    fireEvent.click(screen.getByRole('button', { name: 'Save round 1' }));

    expect(await screen.findByText(/another Admin published a newer revision/i)).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Round 1, Court 1, Team A' })).getByText('Player 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Player to move')).toBeDisabled();
    expect(screen.getByLabelText('Destination position')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/your changes aren't saved/i);
    expect(screen.getByRole('button', { name: 'Edit round 1' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes and refresh' }));
    expect(await screen.findByText('Active revision 3')).toBeInTheDocument();
    expect(screen.queryByText(/another Admin published a newer revision/i)).not.toBeInTheDocument();
  });

  it('offers an automatic suffix rebuild for selected early leavers and leaves the active plan unchanged', async () => {
    const currentPlan = makePlan({ frozenThroughRound: 1, revision: 2, sourcePlanId: 'plan-0' });
    const client = renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(currentPlan) }));
    await screen.findByText('Active revision 2');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));    expect(screen.getByLabelText('Remove future assignments from round')).toHaveValue('2');
    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 2 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild future rounds' }));

    await waitFor(() => expect(client.regeneratePlan).toHaveBeenCalledWith('event-1', 2, currentPlan.id, ['player-0']));
    expect(await screen.findByText('Draft revision 3 is ready for review.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review draft in Plan Rounds' })).toHaveAttribute('href', '/admin/events/event-1/plan');
    expect(screen.getByText('Active revision 2')).toBeInTheDocument();
  });

  it('requires explicit refresh when another Admin changes the early-leaver source revision', async () => {
    const client = renderPage(makeClient({ regeneratePlan: vi.fn().mockRejectedValue(new ApiError(409, 'stale_plan')) }));
    await screen.findByText('Active revision 2');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));
    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 1 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild future rounds' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/newer revision/i);
    expect(client.regeneratePlan).toHaveBeenCalledWith('event-1', 1, plan.id, ['player-0']);
    expect(client.regeneratePlan).toHaveBeenCalledTimes(1);
    expect(client.getPublishedPlan).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Rebuild future rounds' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discard changes and refresh' })).toBeInTheDocument();
  });

  it('recognizes the API stale-source gap without clearing early-leaver selections or the active plan', async () => {
    const newer = makePlan({ id: 'plan-2', revision: 3 });
    const message = 'The source plan is not the active published revision.';
    const client = renderPage(makeClient({
      getPublishedPlan: vi.fn().mockResolvedValueOnce(plan).mockResolvedValueOnce(newer),
      regeneratePlan: vi.fn().mockResolvedValue({ ok: false, gaps: [{ code: 'no_solution', message }] }),
    }));
    await screen.findByText('Active revision 2');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));
    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 1 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild future rounds' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByText('Active revision 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Remove Player 1 from round 1 onward')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Rebuild future rounds' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Manual replacements' })).toBeDisabled();
    expect(client.getPublishedPlan).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild future rounds' }));
    expect(client.regeneratePlan).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Discard changes and refresh' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Remove future assignments from round'), { target: { value: '2' } });
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Discard changes and refresh' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Revision history' }));
    fireEvent.click(screen.getByRole('button', { name: 'View revision 1' }));
    expect(screen.getByRole('button', { name: 'Discard changes and refresh' })).toBeDisabled();
    await screen.findByText('Viewing revision 1 — read-only');
    expect(screen.getByRole('button', { name: 'Discard changes and refresh' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Return to active revision' }));
    expect(screen.getByRole('alert')).toHaveTextContent(message);

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes and refresh' }));
    expect(await screen.findByText('Active revision 3')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps ordinary rebuild gaps retryable and preserves the early-leaver selection', async () => {
    renderPage(makeClient({ regeneratePlan: vi.fn().mockResolvedValue({
      ok: false, gaps: [{ code: 'no_solution', message: 'No complete suffix could be found.' }],
    }) }));
    await screen.findByText('Active revision 2');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));
    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 1 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild future rounds' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No complete suffix could be found.');
    expect(screen.getByLabelText('Remove Player 1 from round 1 onward')).toBeChecked();
    expect(screen.getByText('Active revision 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rebuild future rounds' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Discard changes and refresh' })).not.toBeInTheDocument();
  });

  it('keeps a player who leaves later available until their last round', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
    const leaving = makePlan({ players: makePlayers().map((player) => player.registrationId === 'player-0' ? { ...player, active: false, leavesAfterRound: 1 } : player),
      slots: plan.slots.filter((slot) => slot.registrationId !== 'player-0') });
    renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(leaving) }));
    await screen.findByText('Active revision 1');
    expect(screen.queryByText(/Who is playing has changed/)).not.toBeInTheDocument();
    openRosterChanges();
    expect(screen.getByText('Player 1 — plays until round 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Return Player 1 to play' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('after round 1'));

    const option = () => within(screen.getByLabelText('Player to move')).queryByRole('option', { name: /^Player 1 — Number 1,/ });
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 1' }));
    expect(option()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 2' }));
    expect(option()).not.toBeInTheDocument();
  });

  it('returns a taken-out player to play and makes them available again', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    const away = makePlan({ frozenThroughRound: 1, players: makePlayers().map((player) => ({ ...player, active: player.registrationId !== 'player-0' })),
      slots: plan.slots.filter((slot) => slot.round === 1 || slot.registrationId !== 'player-0') });
    const client = renderPage(makeClient({
      getPublishedPlan: vi.fn().mockResolvedValue(away),
      returnPlayerToPlan: vi.fn()
        .mockResolvedValueOnce({ ok: false, gaps: [{ code: 'invalid_plan', message: 'To return, the player must have paid and be checked in.' }] })
        .mockResolvedValueOnce({ ok: true, plan: { ...away, id: 'returned', revision: 3, players: makePlayers() } }),
    }));
    await screen.findByText('Active revision 1');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Return Player 1 to play' }));
    expect(await screen.findByText('To return, the player must have paid and be checked in.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Return Player 1 to play' }));

    expect(await screen.findByText(/Player 1 can play again/)).toBeInTheDocument();
    expect(client.returnPlayerToPlan).toHaveBeenLastCalledWith('event-1', 'player-0', 'plan-1');
    expect(screen.queryByRole('button', { name: 'Return Player 1 to play' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit round 2' }));
    expect(within(screen.getByLabelText('Player to move')).getByRole('option', { name: /^Player 1 — Number 1,/ })).toBeInTheDocument();
  });

  it('records that a resting player is leaving without changing any game', async () => {
    const slots = plan.slots.map((slot) => slot.registrationId === 'player-0' ? { ...slot, registrationId: 'stand-in', playerName: 'Stand In', bibNumber: 99 } : slot);
    const standIn = { ...makePlayers()[0], registrationId: 'stand-in', playerName: 'Stand In', bibNumber: 99 };
    const client = renderPage(makeClient({
      getPublishedPlan: vi.fn().mockResolvedValue(makePlan({ slots, players: [...makePlayers(), standIn] })),
      getGameRoster: vi.fn().mockResolvedValue([...roster, standIn]),
      saveManualSuffix: vi.fn().mockResolvedValue({ ok: true, plan }),
    }));
    await screen.findByText('Active revision 1');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));
    fireEvent.change(screen.getByLabelText('Remove future assignments from round'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 2 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Manual replacements' }));
    expect(screen.getByText(/No later games need a replacement/)).toBeInTheDocument();
    // Nothing on the schedule has changed yet, but the departure is still unsaved.
    expect(screen.getByRole('button', { name: 'Revision history' })).toBeDisabled();
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save future-round replacements' }));

    await waitFor(() => expect(client.saveManualSuffix).toHaveBeenCalledOnce());
    const input = client.saveManualSuffix.mock.calls[0][1] as { slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> };
    expect(input).toMatchObject({ fromRound: 2, removedRegistrationIds: ['player-0'] });
    const seats = (rows: typeof input.slots) => rows.map((slot) => `${slot.round}:${slot.court}:${slot.position}:${slot.team}:${slot.registrationId}`).sort();
    expect(seats(input.slots)).toEqual(seats(slots.filter((slot) => slot.round === 2)));
  });

  it('explains when a removed future slot has no eligible replacement', async () => {
    const currentPlan = makePlan({ frozenThroughRound: 1, revision: 2, sourcePlanId: 'plan-0' });
    renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(currentPlan) }));
    await screen.findByText('Active revision 2');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 2 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Manual replacements' }));

    expect(screen.getByText('No paid and checked-in player is available for round 2.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save future-round replacements' })).toBeDisabled();
  });

  it('saves a complete manually replaced suffix and requires warning confirmation', async () => {
    const currentPlan = makePlan({ frozenThroughRound: 1, revision: 2, sourcePlanId: 'plan-0' });
    const lateArrival: GamePlayerDTO = {
      registrationId: 'late-player', playerName: 'Late Arrival', bibNumber: 99, rank1Position: 'GS',
      rank2Position: null, rank3Position: null, optInExtraPositions: true,
    };
    const client = renderPage(makeClient({
      getPublishedPlan: vi.fn().mockResolvedValue(currentPlan),
      getGameRoster: vi.fn().mockResolvedValue([...roster, lateArrival]),
      saveManualSuffix: vi.fn()
        .mockResolvedValueOnce({ ok: false, reason: 'warnings_required', warnings: [{ code: 'position_preference_warning', message: 'Review the suffix positions.' }] })
        .mockResolvedValueOnce({ ok: true, plan }),
    }));
    await screen.findByText('Active revision 2');
    openRosterChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Remove early leaver' }));    fireEvent.click(screen.getByLabelText('Remove Player 1 from round 2 onward'));
    fireEvent.click(screen.getByRole('button', { name: 'Manual replacements' }));
    fireEvent.change(screen.getByLabelText('Replacement for round 2, court 2, Team A, GS'), { target: { value: 'late-player' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save future-round replacements' }));

    expect(await screen.findByText('Review the suffix positions.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save future rounds anyway' })).toBeInTheDocument();
    const firstInput = client.saveManualSuffix.mock.calls[0][1] as { sourcePlanId: string; fromRound: number; removedRegistrationIds: string[]; overrideWarnings: boolean; slots: Array<{ round: number; registrationId: string }> };
    expect(firstInput).toMatchObject({ sourcePlanId: 'plan-1', fromRound: 2, removedRegistrationIds: ['player-0'], overrideWarnings: false });
    expect(firstInput.slots).toHaveLength(28);
    expect(firstInput.slots.some((slot) => slot.round === 2 && slot.registrationId === 'player-0')).toBe(false);
    expect(firstInput.slots).toContainEqual(expect.objectContaining({ round: 2, registrationId: 'late-player' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save future rounds anyway' }));
    await waitFor(() => expect(client.saveManualSuffix).toHaveBeenCalledTimes(2));
    expect((client.saveManualSuffix.mock.calls[1][1] as { overrideWarnings: boolean }).overrideWarnings).toBe(true);
  });

  it('shows hand-checked game counts, ranked positions, other positions and resting/late players', async () => {
    renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(reportPlan), getGameRoster: vi.fn().mockResolvedValue(reportRoster) }));
    await screen.findByText('Active revision 2');
    fireEvent.click(screen.getByRole('link', { name: 'Player Statistics' }));

    const table = await screen.findByRole('table', { name: 'Player Statistics' });
    const row = (name: string) => within(table).getByRole('row', { name: new RegExp(name) });
    const values = (name: string) => within(row(name)).getAllByRole('cell').map((cell) => cell.textContent);
    expect(within(table).getByRole('columnheader', { name: 'Number' })).toBeInTheDocument();
    expect(screen.getByText('Scroll sideways to see all columns.')).toBeInTheDocument();
    expect(values('Player One')).toEqual(['1', '2', '2', '0', '0', '0', '2', '0', '2']);
    expect(values('Player Two')).toEqual(['2', '2', '1', '1', '0', '0', '2', '0', '2']);
    expect(values('Position Mismatch').slice(0, 6)).toEqual(['3', '2', '0', '0', '0', '2']);
    expect(values('Position Mismatch').at(-1)).toBe('2');
    expect(values('Early Leaver').slice(0, 6)).toEqual(['4', '1', '1', '0', '0', '0']);
    expect(values('Early Leaver').at(-1)).toBe('1');
    expect(values('Resting Player')).toEqual(['16', '0', '0', '0', '0', '0', '0', '0', '0']);
    expect(values('Late Arrival')).toEqual(['99', '0', '0', '0', '0', '0', '0', '0', '0']);
    expect(within(table).queryByRole('columnheader', { name: 'Opponent games' })).not.toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Unique opponent games' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Repeat-opponent games' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View repeated opponent pairings' })).toHaveAttribute('href', '#repeat-opponent-heading');
    expect(within(table).getByRole('columnheader', { name: 'Court 1' })).toBeInTheDocument();
    expect(screen.getByText(/Repeat-opponent games counts games against opponents faced more than once/i)).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Position 1' })).toBeInTheDocument();
    expect(within(row('Player Two')).getByRole('rowheader')).toHaveTextContent(/Player Two.*\(GA, GS\)/);
    expect(screen.getByText('No repeat opponent pairings in this plan.')).toBeInTheDocument();
    expect(screen.queryByText(/anne@example.com|payment|\$35\.00/i)).not.toBeInTheDocument();
  });

  it('summarizes, filters, searches and paginates Player Statistics', async () => {
    renderPage();
    await screen.findByText('Active revision 2');
    fireEvent.click(screen.getByRole('link', { name: 'Player Statistics' }));

    expect(screen.getByRole('group', { name: 'Player statistics filters' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Player statistics pages' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next players' }));
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Find player or Number'), { target: { value: 'Player 28' } });
    expect(screen.getByText('Showing 1 of 1 matching players.')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Player Statistics' });
    expect(within(table).getByRole('row', { name: /Player 28/ })).toBeInTheDocument();
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Find player or Number'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'unplayed' } });
    expect(screen.getByText('Showing 0 of 0 matching players.')).toBeInTheDocument();
  });

  it('sorts Player Statistics by each column', async () => {
    renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(reportPlan), getGameRoster: vi.fn().mockResolvedValue(reportRoster) }));
    await screen.findByText('Active revision 2');
    fireEvent.click(screen.getByRole('link', { name: 'Player Statistics' }));
    const table = await screen.findByRole('table', { name: 'Player Statistics' });
    fireEvent.click(within(table).getByRole('button', { name: 'Games' }));
    const ascendingNames = within(table).getAllByRole('row').slice(1).map((row) => within(row).getByRole('rowheader').textContent);
    fireEvent.click(within(table).getByRole('button', { name: 'Games' }));
    const descendingNames = within(table).getAllByRole('row').slice(1).map((row) => within(row).getByRole('rowheader').textContent);
    expect(ascendingNames.at(0)).toContain('Resting Player');
    expect(descendingNames.at(0)).not.toContain('Resting Player');
    expect(within(table).getByRole('columnheader', { name: /Games/ })).toHaveAttribute('aria-sort', 'descending');
  });

  it('lists repeated opponent pairs with the total number of meetings', async () => {
    const matchupSlots: RoundSlotDTO[] = [1, 2].flatMap((round) => [
      { id: `match-${round}-a`, round, court: 1, position: 'GS', team: 0, registrationId: 'report-player-1', playerName: 'Player One', bibNumber: 1 },
      { id: `match-${round}-b`, round, court: 1, position: 'GK', team: 1, registrationId: 'report-player-6', playerName: 'Player Six', bibNumber: 6 },
    ]);
    const repeatedPlan = makePlan({ id: 'repeated-plan', revision: 2, sourcePlanId: 'plan-0', rounds: 2, courts: 1, players: reportPlayers, slots: matchupSlots });
    renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(repeatedPlan), getGameRoster: vi.fn().mockResolvedValue(reportRoster) }));
    await screen.findByText('Active revision 2');
    fireEvent.click(screen.getByRole('link', { name: 'Player Statistics' }));

    const table = await screen.findByRole('table', { name: 'Repeated opponent pairings' });
    const row = within(table).getByRole('row', { name: /2.*Player One.*1.*Player Six.*6/ });
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Player One', '1', 'Player Six', '6']);
    expect(within(table).getByRole('columnheader', { name: 'Meetings' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Player 1' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Player 2' })).toBeInTheDocument();
  });

  it('shows each player Number and per-round court, position, color, or Not playing', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const client = renderPage(makeClient({ getPublishedPlan: vi.fn().mockResolvedValue(reportPlan), getGameRoster: vi.fn().mockResolvedValue(reportRoster) }));
    await screen.findByText('Active revision 2');
    fireEvent.click(screen.getByRole('link', { name: 'Player Reference' }));

    const table = await screen.findByRole('table', { name: 'Player Reference' });
    expect(table.closest('.full-game-page')).toHaveClass('full-game-page--reference');
    fireEvent.click(screen.getByRole('button', { name: 'Print player reference / PDF' }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    expect(client.recordExport).toHaveBeenCalledWith('event-1', 'player_reference_print');
    expect(within(table).getByRole('columnheader', { name: 'Number' })).toBeInTheDocument();
    expect(screen.getByText('Scroll sideways to see all rounds.')).toBeInTheDocument();
    const cells = (name: string) => within(within(table).getByRole('row', { name: new RegExp(name) })).getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells('Player One')).toEqual(['1', 'Court 1, GS, Team A — White', 'Court 1, GS, Team A — White']);
    expect(cells('Player Two')).toEqual(['2', 'Court 1, GA, Team A — White', 'Court 1, GS, Team B — Black']);
    expect(cells('Early Leaver')).toEqual(['4', 'Court 1, C, Team A — White', 'Not playing']);
    expect(cells('Resting Player')).toEqual(['16', 'Not playing', 'Not playing']);
    expect(cells('Late Arrival')).toEqual(['99', 'Not playing', 'Not playing']);
    expect(screen.queryByText(/anne@example.com|payment|\$35\.00/i)).not.toBeInTheDocument();
  });

  it('keeps all planning views directly available at a 390px viewport', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    renderPage();
    await screen.findByRole('heading', { name: 'Full Game List' });
    const planning = within(screen.getByRole('navigation', { name: 'Event workflows' })).getByRole('group', { name: 'Plan' });
    for (const label of ['Full Game List', 'Player Statistics', 'Player Reference']) {
      expect(within(planning).getByRole('link', { name: label })).toBeVisible();
    }
    expect(screen.getByLabelText('Show round')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit round 1' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Position View' })).not.toBeInTheDocument();
  });
});
