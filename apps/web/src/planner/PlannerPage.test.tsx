import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { PlannerGapDTO, RoundPlanDTO } from '@netball-trials/types';
import { PlannerPage } from './PlannerPage';
import { ApiError } from '../api/client';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
beforeEach(() => { vi.stubGlobal('confirm', vi.fn().mockReturnValue(true)); });

const event = {
  id: 'e1', name: 'Trials', competitionYear: 2027, division: '15/U', section: 'Ladies',
  eventDate: '2027-09-12T00:00:00.000Z', venue: 'SNC', startTime: '08:30', endTime: '12:00',
  gameStartTime: '09:00', registrationFeeCents: 3500, courts: 2,
  rank1Min: 1, rank2Min: 0, rank3Min: 0, playMinutes: 8, changeoverMinutes: 2,
  minAge: 12, maxAge: 15, policyUrl: null, policyDocumentName: null, status: 'OPEN',
};

function plan(status: 'DRAFT' | 'PUBLISHED' = 'DRAFT'): RoundPlanDTO {
  return {
    id: 'plan-1', eventId: 'e1', status, revision: 2, sourcePlanId: null, frozenThroughRound: 0,
    seed: 1, rounds: 2, courts: 2, playMinutes: 8, changeoverMinutes: 2, windowMinutes: 180,
    rank1Min: 1, rank2Min: 0, rank3Min: 0, eventName: 'Trials', eventDate: event.eventDate,
    venue: 'SNC', gameStartTime: '09:00', createdAt: '2026-10-10T00:00:00.000Z', publishedAt: status === 'PUBLISHED' ? '2026-10-10T00:00:00.000Z' : null,
    players: [], validationWarnings: [],
    slots: [{ id: 'slot-1', round: 1, court: 1, position: 'GS', team: 0, registrationId: 'r1', playerName: 'Ada Lovelace', bibNumber: 5 }],
  };
}

function preview(overrides: Record<string, unknown> = {}) {
  return { checkedInPlayers: 28, minimumRounds: 2, requiredMinutes: 18, windowMinutes: 180, fitsTimeWindow: true, rosterChanged: false, ...overrides };
}

function renderPlanner(client: Record<string, unknown>) {
  return render(<MemoryRouter><PlannerPage client={{ getPublishedPlan: vi.fn().mockResolvedValue(null), ...client } as any} eventId="e1" /></MemoryRouter>);
}

describe('PlannerPage', () => {
  it('shows settings, lower-bound rounds and time/window preview, then preserves infeasibility gaps', async () => {
    const client = {
      getEvent: vi.fn().mockResolvedValue(event),
      getPlan: vi.fn().mockResolvedValue(null),
      getPlanPreview: vi.fn().mockResolvedValue(preview()),
      generatePlan: vi.fn().mockResolvedValue({ ok: false, gaps: [{ code: 'too_few_players', message: '20 players cannot fill 2 courts (need 28)' }] }),
    };
    renderPlanner(client);
    expect(await screen.findByText(/28 checked-in players/i)).toBeInTheDocument();
    expect(screen.getByText(/minimum rounds: 2/i)).toBeInTheDocument();
    expect(screen.getByText(/18 of the 180 minutes available/i)).toBeInTheDocument();
    expect(screen.getByText(/2 courts.*8-minute games.*minimum games per position choice 1\/0\/0.*playing window 09:00–12:00/i)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Both teams GS–GK/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Team A GK–GS/ }));
    fireEvent.click(screen.getByRole('button', { name: /generate draft/i }));
    expect(client.generatePlan).toHaveBeenCalledWith('e1', 'REVERSED');
    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot fill 2 courts/i);
    expect(screen.getByText(/adjust the event settings or checked-in roster/i)).toBeInTheDocument();
  });

  it('reuses the current plan as the published plan instead of requesting it twice', async () => {
    const getPublishedPlan = vi.fn().mockResolvedValue(null);
    renderPlanner({
      getEvent: vi.fn().mockResolvedValue(event),
      getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(plan('PUBLISHED')),
      getPublishedPlan,
    });

    expect(await screen.findByText('Published revision 2 · 2 rounds')).toBeInTheDocument();
    expect(getPublishedPlan).not.toHaveBeenCalled();
  });

  it('previews draft slots and only enables print after a published revision exists', async () => {
    const client = {
      getEvent: vi.fn().mockResolvedValue(event),
      getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(plan('DRAFT')),
      publishPlan: vi.fn().mockResolvedValue({ ok: true, plan: plan('PUBLISHED') }),
      regeneratePlan: vi.fn().mockResolvedValue({ ok: true, plan: plan('DRAFT') }),
    };
    renderPlanner(client);
    expect(await screen.findByText(/Draft revision 2 · 2 rounds/i)).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Schedule preview' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('columnheader', { name: 'Number' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Bib' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /print selector sheets/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /publish revision/i }));
    expect(await screen.findByRole('link', { name: /print selector sheets/i })).toHaveAttribute('href', '/admin/events/e1/sheets');
    expect(screen.getByText('Published revision 2 · 2 rounds')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /regenerate future rounds/i })).toBeInTheDocument();
    expect(client.publishPlan).toHaveBeenCalledWith('e1', 'plan-1');
  });

  it('reconciles roster changes into a suffix draft and keeps exact gaps visible', async () => {
    const published = { ...plan('PUBLISHED'), frozenThroughRound: 1 };
    const draft = { ...plan(), id: 'draft-3', sourcePlanId: published.id, frozenThroughRound: 1, revision: 3 };
    const gap = { code: 'unfilled_position', message: 'Need one more GA assignment in round 2.' };
    const reconcilePlan = vi.fn().mockResolvedValueOnce({ ok: true, plan: draft }).mockResolvedValueOnce({ ok: false, gaps: [gap] });
    renderPlanner({
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(published), reconcilePlan,
    });
    const reconcile = await screen.findByRole('button', { name: 'Update plan for roster changes' });
    fireEvent.click(reconcile);
    expect(await screen.findByText('Draft revision 3 · 2 rounds')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update plan for roster changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(gap.message);
    expect(screen.getByText('Draft revision 3 · 2 rounds')).toBeInTheDocument();
    expect(reconcilePlan).toHaveBeenCalledTimes(2);
  });

  it('says when who is playing no longer matches the live plan, until an update is published', async () => {
    const published = plan('PUBLISHED');
    renderPlanner({
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview({ rosterChanged: true })),
      getPlan: vi.fn().mockResolvedValue({ ...plan(), id: 'draft-3', revision: 3 }), getPublishedPlan: vi.fn().mockResolvedValue(published),
      publishPlan: vi.fn().mockResolvedValue({ ok: true, plan: { ...published, id: 'draft-3', revision: 3 } }),
    });
    expect(await screen.findByRole('note')).toHaveTextContent('Complete any round that has been played, then update the plan.');
    fireEvent.click(screen.getByRole('button', { name: 'Publish revision' }));
    expect(await screen.findByText('Published revision 3 · 2 rounds')).toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('completes the next round against the active published revision', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    const published = plan('PUBLISHED');
    const completed = { ...published, id: 'plan-2', revision: 3, sourcePlanId: published.id, frozenThroughRound: 1 };
    const completePlanRound = vi.fn().mockResolvedValue({ ok: true, plan: completed });
    renderPlanner({
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(published), completePlanRound,
    });
    await screen.findByText('Published revision 2 · 2 rounds');

    fireEvent.click(screen.getByRole('button', { name: 'Complete round 1' }));

    expect(await screen.findByText('Published revision 3 · 2 rounds')).toBeInTheDocument();
    expect(completePlanRound).toHaveBeenCalledWith('e1', 1, 'plan-1');
    expect(screen.getByRole('button', { name: 'Complete round 2' })).toBeInTheDocument();
  });

  it('says why a round could not be completed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const completePlanRound = vi.fn().mockResolvedValue({ ok: false, gaps: [{ code: 'invalid_round', message: 'Only round 2 can be completed next.' }] });
    renderPlanner({
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(plan('PUBLISHED')), completePlanRound,
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Complete round 1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only round 2 can be completed next.');
  });

  it('does not complete a round when the Admin cancels the confirmation', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
    const completePlanRound = vi.fn();
    renderPlanner({
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(plan('PUBLISHED')), completePlanRound,
    });
    await screen.findByRole('button', { name: 'Complete round 1' });

    fireEvent.click(screen.getByRole('button', { name: 'Complete round 1' }));

    expect(completePlanRound).not.toHaveBeenCalled();
  });

  it.each(['publish', 'regenerate'])('does not silently %s a newer revision created by another Admin', async (action) => {
    const draft = { ...plan(), id: 'displayed-draft', revision: 3 };
    const published = { ...plan('PUBLISHED'), id: 'displayed-published' };
    const client = {
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(draft), getPublishedPlan: vi.fn().mockResolvedValue(published),
      publishPlan: vi.fn().mockRejectedValue(new ApiError(409, 'stale_plan')),
      regeneratePlan: vi.fn().mockRejectedValue(new ApiError(409, 'stale_plan')),
    };
    renderPlanner(client);
    await screen.findByText('Draft revision 3 · 2 rounds');
    fireEvent.click(screen.getByRole('button', { name: action === 'publish' ? 'Publish revision' : 'Regenerate future rounds' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/newer revision/i);
    if (action === 'publish') expect(client.publishPlan).toHaveBeenCalledWith('e1', 'displayed-draft');
    else expect(client.regeneratePlan).toHaveBeenCalledWith('e1', 1, 'displayed-published', undefined, 'MIRRORED');
    expect(screen.getByText('Draft revision 3 · 2 rounds')).toBeInTheDocument();
    expect(client.getPlan).toHaveBeenCalledTimes(1);
    expect(client.getPublishedPlan).toHaveBeenCalledTimes(1);
  });

  it.each(['publish', 'regenerate'])('preserves the displayed revisions when %s returns the API stale-source gap', async (action) => {
    const published = { ...plan('PUBLISHED'), id: 'published-1' };
    const gap = { code: 'no_solution', message: action === 'publish'
      ? 'A newer revision has been published since this draft was created. Review the current plan and regenerate if needed.'
      : 'The source plan is not the active published revision.' };
    const client = {
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(plan()), getPublishedPlan: vi.fn().mockResolvedValue(published),
      publishPlan: vi.fn().mockResolvedValue({ ok: false, gaps: [gap] }),
      regeneratePlan: vi.fn().mockResolvedValue({ ok: false, gaps: [gap] }),
    };
    renderPlanner(client);
    await screen.findByText('Draft revision 2 · 2 rounds');
    fireEvent.click(screen.getByRole('button', { name: action === 'publish' ? 'Publish revision' : 'Regenerate future rounds' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(gap.message);
    expect(screen.getByText('Draft revision 2 · 2 rounds')).toBeInTheDocument();
    expect(screen.getByText('Active published revision 2 · 2 rounds')).toBeInTheDocument();
    if (action === 'publish') expect(client.publishPlan).toHaveBeenCalledWith('e1', 'plan-1');
    else expect(client.regeneratePlan).toHaveBeenCalledWith('e1', 1, 'published-1', undefined, 'MIRRORED');
    expect(client.getPlan).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['generate', 'success'], ['publish', 'success'], ['regenerate', 'success'],
    ['generate', 'gaps'], ['publish', 'gaps'], ['regenerate', 'gaps'],
    ['generate', 'failure'], ['publish', 'failure'], ['regenerate', 'failure'],
  ])('ignores a delayed %s %s after a direct event change, including its busy cleanup', async (action, outcome) => {
    type Result = { ok: true; plan: RoundPlanDTO } | { ok: false; gaps: PlannerGapDTO[] };
    let resolveOld!: (result: Result) => void;
    let rejectOld!: (reason: Error) => void;
    let resolveNew!: (result: Result) => void;
    const oldAction = new Promise<Result>((resolve, reject) => { resolveOld = resolve; rejectOld = reject; });
    const newAction = new Promise<Result>((resolve) => { resolveNew = resolve; });
    const request = vi.fn().mockReturnValueOnce(oldAction).mockReturnValueOnce(newAction);
    const draft = { ...plan(), id: 'draft-1' };
    const nextDraft = { ...draft, id: 'draft-2', eventId: 'e2', revision: 4 };
    const client = {
      getEvent: vi.fn().mockImplementation((id) => Promise.resolve({ ...event, id, name: id === 'e1' ? 'Trials' : 'Next trials' })),
      getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValueOnce(draft).mockResolvedValueOnce(nextDraft),
      getPublishedPlan: vi.fn().mockResolvedValue(plan('PUBLISHED')),
      generatePlan: request, publishPlan: request, regeneratePlan: request,
    };
    const page = renderPlanner(client);
    await screen.findByText('Draft revision 2 · 2 rounds');
    const label = action === 'generate' ? 'Generate draft' : action === 'publish' ? 'Publish revision' : 'Regenerate future rounds';
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(request).toHaveBeenCalledTimes(1);

    page.rerender(<MemoryRouter><PlannerPage client={client as any} eventId="e2" /></MemoryRouter>);
    await screen.findByText('Draft revision 4 · 2 rounds');
    expect(screen.getByRole('button', { name: label })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(request).toHaveBeenCalledTimes(2);

    await act(async () => {
      if (outcome === 'failure') rejectOld(new ApiError(409, 'stale_plan'));
      else if (outcome === 'gaps') resolveOld({ ok: false, gaps: [{ code: 'no_solution', message: 'Old event gap' }] });
      else resolveOld({ ok: true, plan: { ...plan(action === 'publish' ? 'PUBLISHED' : 'DRAFT'), revision: 99 } });
    });

    expect(screen.getByText('Draft revision 4 · 2 rounds')).toBeInTheDocument();
    expect(screen.queryByText(/revision 99/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Working...' }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true);

    await act(async () => { resolveNew({ ok: true, plan: { ...nextDraft, revision: 5 } }); });
    expect(screen.getByText('Draft revision 5 · 2 rounds')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: label })).toBeEnabled();
  });

  it('warns that publishing will lock rounds nobody has completed', async () => {
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal('confirm', confirm);
    renderPlanner({
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue({ ...plan(), id: 'draft-3', revision: 3, frozenThroughRound: 3 }),
      getPublishedPlan: vi.fn().mockResolvedValue({ ...plan('PUBLISHED'), frozenThroughRound: 1 }), publishPlan: vi.fn(),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Publish revision' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Rounds 2–3 will be marked complete and can't be changed"));
  });

  it('asks before a draft replaces the published schedule', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
    const client = {
      getEvent: vi.fn().mockResolvedValue(event), getPlanPreview: vi.fn().mockResolvedValue(preview()),
      getPlan: vi.fn().mockResolvedValue(plan()), getPublishedPlan: vi.fn().mockResolvedValue({ ...plan('PUBLISHED'), id: 'published-1', revision: 1 }),
      publishPlan: vi.fn(),
    };
    renderPlanner(client);
    fireEvent.click(await screen.findByRole('button', { name: 'Publish revision' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('replaces the live schedule'));
    expect(client.publishPlan).not.toHaveBeenCalled();
  });

  it('renders API load and publish failures without losing the settings summary', async () => {
    const client = {
      getEvent: vi.fn().mockResolvedValue(event),
      getPlanPreview: vi.fn().mockResolvedValue(preview({ fitsTimeWindow: false, requiredMinutes: 170 })),
      getPlan: vi.fn().mockResolvedValue(plan('DRAFT')),
      publishPlan: vi.fn().mockResolvedValue({ ok: false, gaps: [{ code: 'time_window', message: '170 minutes needed but the window is 180' }] }),
    };
    renderPlanner(client);
    expect(await screen.findByText(/170 of the 180 minutes available/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /publish revision/i }));
    expect(await screen.findByText(/170 minutes needed/i)).toBeInTheDocument();
    expect(screen.getByText(/Trials/)).toBeInTheDocument();
  });
});
