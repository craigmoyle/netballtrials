import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ApiError } from '../api/client';
import { SheetsPage } from './SheetsPage';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderSheets(client: Record<string, unknown>) {
  return render(<MemoryRouter><SheetsPage client={client as any} eventId="e1" /></MemoryRouter>);
}

describe('SheetsPage', () => {
  it('denies draft printing and explains that publication is required', async () => {
    const getSheetsHtml = vi.fn();
    renderSheets({ getPublishedPlan: vi.fn().mockResolvedValue(null), getSheetsHtml });
    expect(await screen.findByRole('alert')).toHaveTextContent(/publish a plan before printing/i);
    expect(screen.queryByRole('button', { name: /print/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open blank sheet' })).toHaveAttribute('href', '/admin/events/e1/sheets/blank');
    expect(getSheetsHtml).not.toHaveBeenCalled();
  });

  it('explains unassigned court colours and links to Event operations', async () => {
    const client = {
      getPublishedPlan: vi.fn().mockResolvedValue({ id: 'published-2', status: 'PUBLISHED' }),
      getSheetsHtml: vi.fn().mockRejectedValue(new ApiError(409, 'court_colors_unassigned')),
    };
    renderSheets(client);

    expect(await screen.findByRole('alert')).toHaveTextContent(/team a and team b colours.*event operations/i);
    expect(screen.getByRole('link', { name: /event operations and court colours/i })).toHaveAttribute('href', '/admin/events/e1/operations');
    expect(screen.getByRole('link', { name: 'Open blank sheet' })).toHaveAttribute('href', '/admin/events/e1/sheets/blank');
  });

  it('prints a published revision and preserves its sheet markup', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const getSheetsHtml = vi.fn().mockResolvedValue('<main class="selector-print"><section class="sheet">Round 1 Court 1</section><section class="sheet">Round 2 Court 1</section></main>');
    const recordExport = vi.fn().mockResolvedValue(undefined);
    renderSheets({ getPublishedPlan: vi.fn().mockResolvedValue({ id: 'published-2', status: 'PUBLISHED' }), getSheetsHtml, recordExport });
    expect(await screen.findByText('Round 1 Court 1')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Selector sheet preview' })).toHaveAttribute('tabindex', '0');
    expect(await screen.findByText('Sheet 1 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next sheet' }));
    expect(screen.getByText('Sheet 2 of 2')).toBeInTheDocument();
    expect(screen.getByText('Round 2 Court 1').closest('.sheet')).toHaveAttribute('data-current-sheet');
    expect(screen.getByRole('button', { name: /print selector sheets/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open blank sheet' })).toHaveAttribute('href', '/admin/events/e1/sheets/blank');
    fireEvent.click(screen.getByRole('button', { name: /print selector sheets/i }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    expect(recordExport).toHaveBeenCalledWith('e1', 'selector_sheets_print');
    expect(getSheetsHtml).toHaveBeenCalledWith('e1');
  });

  it('shows a recoverable error when published sheet loading fails', async () => {
    const getSheetsHtml = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('<section class="sheet">Round 2</section>');
    renderSheets({ getPublishedPlan: vi.fn().mockResolvedValue({ id: 'published-2', status: 'PUBLISHED' }), getSheetsHtml });
    expect(await screen.findByRole('alert')).toHaveTextContent(/selector sheets couldn't be loaded/i);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Round 2')).toBeInTheDocument();
  });
});
