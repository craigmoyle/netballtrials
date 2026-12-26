import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { RosterPage } from './RosterPage';
import { ApiError } from '../api/client';

const originalCreateObjectURL = URL.createObjectURL;
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (originalCreateObjectURL) Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectURL });
  else delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
});

const roster = {
  eventId: 'event-1',
  positionCounts: { rank1: { GS: 2 }, rank2: { WA: 1 }, rank3: { C: 1 }, extraOptIn: 1 },
  registrations: [{
    id: 'reg-1', playerName: 'Ada Lovelace', dateOfBirth: '2012-04-02', parentName: 'Anne',
    parentEmail: 'anne@example.com', parentMobile: '0400000000', memberAssociation: 'MENA',
    rank1Position: 'GS', rank2Position: 'WA', rank3Position: null, optInExtraPositions: true,
    ageFlagged: false, status: 'PAID', amountCents: 3500, currency: 'aud', bibNumber: 4,
    checkedInAt: '2026-09-12T00:00:00.000Z',
  }],
};

function renderPage(client: Record<string, unknown>) {
  return render(<MemoryRouter><RosterPage client={client as any} eventId="event-1" /></MemoryRouter>);
}

describe('RosterPage', () => {
  it('lets an Admin correct the date of birth and member association in place', async () => {
    const corrected = { ...roster.registrations[0], dateOfBirth: '2013-04-02', memberAssociation: 'Other Association', ageFlagged: true };
    const correctRegistration = vi.fn().mockResolvedValue(corrected);
    renderPage({
      getRoster: vi.fn().mockResolvedValue(roster), downloadRoster: vi.fn(),
      listAssociations: vi.fn().mockResolvedValue([
        { id: 'mena', name: 'MENA', active: true },
        { id: 'other', name: 'Other Association', active: true },
        { id: 'old', name: 'Old Association', active: false },
      ]),
      correctRegistration,
    });

    fireEvent.click(await screen.findByRole('button', { name: /correct details for ada lovelace/i }));
    expect(await screen.findByRole('heading', { name: /correct registration details/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Old Association' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Player date of birth'), { target: { value: '2013-04-02' } });
    fireEvent.change(screen.getByLabelText('Member association'), { target: { value: 'Other Association' } });
    fireEvent.change(screen.getByLabelText('Who confirmed the correction, and how?'), { target: { value: 'Confirmed by guardian by phone' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));

    await waitFor(() => expect(correctRegistration).toHaveBeenCalledWith('event-1', 'reg-1', {
      dateOfBirth: '2013-04-02', memberAssociation: 'Other Association', reason: 'Confirmed by guardian by phone',
    }));
    expect(await screen.findByRole('status')).toHaveTextContent(/registration details corrected/i);
    expect(screen.getByText(/2013-04-02/)).toBeInTheDocument();
    expect(screen.getAllByText('Other Association').length).toBeGreaterThan(0);
    expect(screen.getByText('Check eligibility')).toBeInTheDocument();
  });

  it('keeps the correction form open and explains duplicate, validation and missing errors', async () => {
    const correctRegistration = vi.fn()
      .mockRejectedValueOnce(new ApiError(409, 'already_registered'))
      .mockRejectedValueOnce(new ApiError(400, 'validation_failed', ['dateOfBirth']))
      .mockRejectedValueOnce(new ApiError(404, 'not_found'));
    renderPage({
      getRoster: vi.fn().mockResolvedValue(roster), downloadRoster: vi.fn(),
      listAssociations: vi.fn().mockResolvedValue([{ id: 'mena', name: 'MENA', active: true }]),
      correctRegistration,
    });
    fireEvent.click(await screen.findByRole('button', { name: /correct details for ada lovelace/i }));
    fireEvent.change(await screen.findByLabelText('Player date of birth'), { target: { value: '2013-04-02' } });
    fireEvent.change(screen.getByLabelText('Who confirmed the correction, and how?'), { target: { value: 'Confirmed by guardian by phone' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already an active registration/i);
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/valid date of birth/i);
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer exists/i);
    expect(screen.getByRole('button', { name: 'Reload roster' })).toBeInTheDocument();
  });

  it('shows choice counts and minimal contact/payment/check-in data', async () => {
    renderPage({ getRoster: vi.fn().mockResolvedValue(roster), downloadRoster: vi.fn() });
    expect(await screen.findByRole('heading', { name: /roster/i })).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Event roster' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('Scroll sideways to see all roster details.')).toBeInTheDocument();
    expect(screen.getAllByText('anne@example.com').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\$35\.00/).length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Number' })).toBeInTheDocument();
    expect(screen.getAllByText('4').length).toBeGreaterThan(0);
    expect(screen.getByText('Checked in')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'View changes' })[0]).toHaveAttribute('href', '/admin/events/event-1/roster/reg-1/changes');
    expect(screen.queryByText(/bib 4/i)).not.toBeInTheDocument();
    const firstChoice = screen.getByRole('heading', { name: 'First choice' }).parentElement;
    expect(firstChoice).toHaveTextContent('GS2');
  });

  it('searches and filters registrations without changing the full print roster', async () => {
    const searchableRoster = { ...roster, registrations: [
      roster.registrations[0],
      { ...roster.registrations[0], id: 'reg-2', playerName: 'Grace Hopper', bibNumber: 7, parentName: 'Mara', parentEmail: 'mara@example.com', checkedInAt: null, ageFlagged: false, status: 'PENDING' },
      { ...roster.registrations[0], id: 'reg-3', playerName: 'Katherine Johnson', bibNumber: 9, checkedInAt: null, status: 'WITHDRAWN' },
    ] };
    renderPage({ getRoster: vi.fn().mockResolvedValue(searchableRoster), downloadRoster: vi.fn() });

    const search = await screen.findByRole('searchbox', { name: /find player/i });
    fireEvent.change(search, { target: { value: '7' } });
    expect(screen.getByText(/showing 1 of 3 registrations/i)).toBeInTheDocument();
    expect(screen.getAllByText('Grace Hopper').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ada Lovelace')[0]?.closest('tr')).toHaveClass('roster-filter-hidden');
    expect(screen.getByText(/printing still includes the full roster/i)).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /needs attention/i }));
    expect(screen.getByText(/showing 1 of 3 registrations/i)).toBeInTheDocument();
    expect(screen.getAllByText('Grace Hopper')[0]?.closest('tr')).not.toHaveClass('roster-filter-hidden');
    expect(screen.getAllByText('Katherine Johnson')[0]?.closest('tr')).toHaveClass('roster-filter-hidden');
  });

  it('keeps player actions behind one Manage control and blocks unchanged corrections', async () => {
    renderPage({
      getRoster: vi.fn().mockResolvedValue(roster),
      listAssociations: vi.fn().mockResolvedValue([{ id: 'mena', name: 'MENA', active: true }]),
      correctRegistration: vi.fn(),
    });

    const manage = await screen.findByLabelText('Manage player Ada Lovelace');
    expect(manage.tagName).toBe('SUMMARY');
    fireEvent.click(screen.getByRole('button', { name: 'Correct details for Ada Lovelace' }));
    fireEvent.change(screen.getByLabelText('Who confirmed the correction, and how?'), { target: { value: 'Guardian confirmed by phone' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Save correction' }).closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/change the player date of birth or member association/i);
  });

  it('shows a genuine empty state and retries a roster load error', async () => {
    const getRoster = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      ...roster, registrations: [],
    });
    renderPage({ getRoster, downloadRoster: vi.fn() });
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load the roster/i);
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText(/no registrations for this event/i)).toBeInTheDocument();
    expect(getRoster).toHaveBeenCalledTimes(2);
  });

  it('requires removal reasons, makes Other notes explicit, and warns that removal does not refund payment', async () => {
    const removeRegistration = vi.fn().mockResolvedValue({
      id: 'reg-1', status: 'WITHDRAWN', planning: { draftPlanId: 'draft-1', gaps: [] },
    });
    renderPage({ getRoster: vi.fn().mockResolvedValue(roster), downloadRoster: vi.fn(), removeRegistration });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove player Ada Lovelace' }));

    expect(screen.getByText(/removing a paid player does not issue a refund/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Removal reason'), { target: { value: 'Other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/add a note/i);
    fireEvent.change(screen.getByLabelText('Reason note'), { target: { value: 'Confirmed by the family' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));

    await waitFor(() => expect(removeRegistration).toHaveBeenCalledWith('event-1', 'reg-1', {
      reason: 'Other', note: 'Confirmed by the family',
    }));
    expect(await screen.findByRole('status')).toHaveTextContent(/removed from future planning/i);
    expect(screen.getByRole('link', { name: 'Review draft plan' })).toHaveAttribute('href', '/admin/events/event-1/plan');
  });

  it('completes a paid late arrival and surfaces planner gaps without hiding the saved attendance', async () => {
    const lateRoster = { ...roster, registrations: [{ ...roster.registrations[0], checkedInAt: null, bibNumber: null }] };
    const completeLateArrival = vi.fn().mockResolvedValue({
      result: 'checked_in', bibNumber: 12,
      planning: { draftPlanId: null, gaps: [{ code: 'missing_court', message: 'Need one more GS player for court 2.' }] },
    });
    renderPage({ getRoster: vi.fn().mockResolvedValue(lateRoster), downloadRoster: vi.fn(), completeLateArrival });

    fireEvent.click(await screen.findByRole('button', { name: 'Complete late arrival for Ada Lovelace' }));
    expect(screen.getByRole('heading', { name: 'Confirm late arrival for Ada Lovelace' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm late arrival' }));

    await waitFor(() => expect(completeLateArrival).toHaveBeenCalledWith('event-1', 'reg-1'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/need one more GS player/i);
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('Checked in')).toBeInTheDocument();
  });

  it('marks a paid duplicate against the retained event registration', async () => {
    const duplicateRoster = { ...roster, registrations: [
      roster.registrations[0],
      { ...roster.registrations[0], id: 'reg-2', playerName: 'Ada Lovelace', parentEmail: 'other@example.com', bibNumber: 5 },
    ] };
    const markRegistrationDuplicate = vi.fn().mockResolvedValue({ id: 'reg-2', status: 'DUPLICATE', planning: { draftPlanId: null, gaps: [] } });
    renderPage({ getRoster: vi.fn().mockResolvedValue(duplicateRoster), downloadRoster: vi.fn(), markRegistrationDuplicate });

    fireEvent.click(await screen.findByRole('button', { name: 'Mark duplicate for Ada Lovelace (other@example.com)' }));
    fireEvent.change(screen.getByLabelText('Registration to keep'), { target: { value: 'reg-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm duplicate' }));

    await waitFor(() => expect(markRegistrationDuplicate).toHaveBeenCalledWith('event-1', 'reg-2', {
      duplicateOfRegistrationId: 'reg-1', reason: 'Duplicate', note: '',
    }));
  });

  it('audits and prints the roster without generating a downloadable personal-data file', async () => {
    const recordRosterPrint = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError(410, 'roster_retention_expired'));
    const print = vi.fn();
    Object.defineProperty(window, 'print', { configurable: true, value: print });
    renderPage({ getRoster: vi.fn().mockResolvedValue(roster), recordRosterPrint });

    fireEvent.click(await screen.findByRole('button', { name: 'Print roster' }));
    await waitFor(() => expect(recordRosterPrint).toHaveBeenCalledWith('event-1'));
    expect(print).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Print roster' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/can no longer be printed under the data retention policy/i);
    expect(screen.queryByRole('button', { name: /download roster csv/i })).not.toBeInTheDocument();
  });
});
