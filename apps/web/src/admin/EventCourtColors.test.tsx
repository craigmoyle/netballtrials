import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EventCourtColors } from './EventCourtColors';

afterEach(cleanup);

const colors = [
  { id: 'white', name: 'White', hex: '#FFFFFF', archivedAt: null },
  { id: 'black', name: 'Black', hex: '#111111', archivedAt: null },
  { id: 'grey', name: 'Grey', hex: '#808080', archivedAt: null },
  { id: 'orange', name: 'Orange', hex: '#F28C28', archivedAt: null },
];

function renderColors(client: Record<string, unknown>) {
  return render(<EventCourtColors client={client as any} eventId="event-1" courts={2} />);
}

describe('EventCourtColors', () => {
  it('shows each court pair and saves a distinct pair for that court', async () => {
    const setCourtColors = vi.fn().mockResolvedValue({
      court: 2, teamAColor: colors[2], teamBColor: colors[3],
    });
    renderColors({
      listBibColors: vi.fn().mockResolvedValue(colors),
      getCourtColors: vi.fn().mockResolvedValue([
        { court: 1, teamAColor: colors[0], teamBColor: colors[1] },
        { court: 2, teamAColor: null, teamBColor: null },
      ]),
      setCourtColors,
    });

    expect(await screen.findByLabelText('Court 1 Team A colour')).toHaveValue('white');
    expect(screen.getByLabelText('Court 1 Team B colour')).toHaveValue('black');
    expect(screen.getByLabelText('Court 2 Team A colour')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Court 2 Team A colour'), { target: { value: 'grey' } });
    fireEvent.change(screen.getByLabelText('Court 2 Team B colour'), { target: { value: 'orange' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save court 2 colours' }));

    await waitFor(() => expect(setCourtColors).toHaveBeenCalledWith('event-1', 2, { teamAColorId: 'grey', teamBColorId: 'orange' }));
    expect(screen.getByLabelText('Court 2 Team A colour')).toHaveValue('grey');
    expect(screen.getByLabelText('Court 2 Team B colour')).toHaveValue('orange');
  });

  it('keeps one to six court pairs in the grid with names and saved assignments', async () => {
    const assignments = Array.from({ length: 6 }, (_, index) => ({
      court: index + 1, teamAColor: colors[0], teamBColor: colors[1],
    }));
    render(<EventCourtColors
      client={{ listBibColors: vi.fn().mockResolvedValue(colors), getCourtColors: vi.fn().mockResolvedValue(assignments) } as any}
      eventId="event-1"
      courts={6}
    />);

    const fieldsets = await screen.findAllByRole('group');
    expect(fieldsets).toHaveLength(6);
    const grid = fieldsets[0].closest('.court-color-grid');
    expect(grid).not.toBeNull();
    expect(fieldsets.every((fieldset) => fieldset.closest('.court-color-grid') === grid)).toBe(true);
    expect(fieldsets.map((fieldset) => fieldset.querySelector('legend')?.textContent)).toEqual(
      Array.from({ length: 6 }, (_, index) => `Court ${index + 1}`),
    );
    expect(screen.getByLabelText('Court 1 Team A colour')).toHaveValue('white');
    expect(screen.getByLabelText('Court 1 Team B colour')).toHaveValue('black');
    expect(screen.getAllByRole('img', { name: 'White colour swatch' })).toHaveLength(6);
    expect(screen.getAllByRole('img', { name: 'Black colour swatch' })).toHaveLength(6);
  });

  it('rejects duplicate team colours and keeps an archived assigned colour visible', async () => {
    const archived = { id: 'teal', name: 'Test Teal', hex: '#12AB34', archivedAt: '2026-10-01T00:00:00.000Z' };
    const setCourtColors = vi.fn();
    renderColors({
      listBibColors: vi.fn().mockResolvedValue([...colors, archived]),
      getCourtColors: vi.fn().mockResolvedValue([
        { court: 1, teamAColor: archived, teamBColor: colors[0] },
        { court: 2, teamAColor: null, teamBColor: null },
      ]),
      setCourtColors,
    });

    expect(await screen.findByLabelText('Court 1 Team A colour')).toHaveValue('teal');
    expect(screen.getByRole('option', { name: 'Test Teal (archived)' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Court 2 Team A colour'), { target: { value: 'white' } });
    fireEvent.change(screen.getByLabelText('Court 2 Team B colour'), { target: { value: 'white' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save court 2 colours' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/team a and team b colours must be different/i);
    expect(setCourtColors).not.toHaveBeenCalled();
  });
});
