import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ApiClient, PlannerExportType } from '../api/client';
import { ApiError } from '../api/client';
import { SheetsPage } from './SheetsPage';
import { RoundSheetsPage } from './RoundSheetsPage';
import { PlayerReferenceReport } from './PlayerReports';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const plan = { id: 'plan', eventId: 'event-1', status: 'PUBLISHED', rounds: 1, courts: 1, players: [], slots: [] };
const cases: Array<[PlannerExportType, string]> = [
  ['selector_sheets_print', 'Print selector sheets'],
  ['round_handouts_print', 'Print round handouts'],
  ['player_reference_print', 'Print player reference / PDF'],
];

function renderExport(type: PlannerExportType, recordExport: ReturnType<typeof vi.fn>) {
  const client = {
    recordExport, getEvent: vi.fn().mockResolvedValue({ id: 'event-1' }),
    getPublishedPlan: vi.fn().mockResolvedValue(plan), getSheetsHtml: vi.fn().mockResolvedValue('<section class="sheet">Sheet</section>'),
  } as unknown as ApiClient;
  render(<MemoryRouter>{type === 'selector_sheets_print' ? <SheetsPage client={client} eventId="event-1" />
    : type === 'round_handouts_print' ? <RoundSheetsPage client={client} eventId="event-1" />
      : <PlayerReferenceReport client={client} plan={plan as any} reportPlayers={[]} assignmentsByPlayer={new Map()} event={null} courtColors={[]} />}</MemoryRouter>);
}

describe.each(cases)('%s', (type, label) => {
  it('awaits the audit before printing and prevents duplicate clicks while preparing', async () => {
    let resolve!: () => void;
    const audit = vi.fn(() => new Promise<void>((done) => { resolve = done; }));
    const print = vi.fn();
    vi.stubGlobal('print', print);
    renderExport(type, audit);
    const button = await screen.findByRole('button', { name: label });
    fireEvent.click(button);
    expect(audit).toHaveBeenCalledWith('event-1', type);
    expect(button).toBeDisabled();
    expect(print).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(audit).toHaveBeenCalledOnce();
    resolve();
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    expect(button).toBeEnabled();
  });

  it.each([
    [new Error('offline'), /could not record this export.*try again/i],
    [new ApiError(410, 'export_retention_expired'), /retention policy/i],
    [new ApiError(401, 'unauthorised'), /sign in again/i],
    [new ApiError(403, 'forbidden'), /sign in again/i],
  ])('announces audit failure and allows a deliberate retry (%s)', async (error, message) => {
    const audit = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined);
    const print = vi.fn();
    vi.stubGlobal('print', print);
    renderExport(type, audit);
    fireEvent.click(await screen.findByRole('button', { name: label }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(print).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
