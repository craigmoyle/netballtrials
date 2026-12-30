import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AuditLogPage } from './AuditLogPage';

afterEach(cleanup);

describe('AuditLogPage', () => {
  it('shows all events and refilters by the selected event', async () => {
    const listAuditLog = vi.fn()
      .mockResolvedValueOnce({ events: [{ id: 'e1', name: '15/U' }, { id: 'e2', name: '17/U' }], records: [{ id: 'a1', eventId: 'e1', eventName: '15/U', registrationId: null, actorType: 'ADMIN', actorEmail: 'admin@example.test', action: 'EVENT_OPENED', entityType: 'Event', entityId: 'e1', reason: 'Ready to open', createdAt: '2026-09-01T01:00:00.000Z' }] })
      .mockResolvedValueOnce({ events: [{ id: 'e1', name: '15/U' }, { id: 'e2', name: '17/U' }], records: [] });
    render(<AuditLogPage client={{ listAuditLog } as any} />);

    expect(await screen.findByText('Event opened')).toBeInTheDocument();
    expect(screen.getByText('admin@example.test')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Event'), { target: { value: 'e2' } });
    expect(await screen.findByText(/no entries match this filter/i)).toBeInTheDocument();
    expect(listAuditLog).toHaveBeenLastCalledWith('e2');
  });

  it('loads older entries on request', async () => {
    const entry = (id: string, action: string) => ({ id, eventId: 'e1', eventName: '15/U', registrationId: null, actorType: 'SYSTEM', actorEmail: null, action, entityType: 'Event', entityId: 'e1', reason: null, createdAt: '2026-10-28T10:00:00.000Z' });
    const listAuditLog = vi.fn()
      .mockResolvedValueOnce({ events: [], records: [entry('2', 'NEWER')], hasMore: true })
      .mockResolvedValueOnce({ events: [], records: [entry('1', 'OLDER')], hasMore: false });
    render(<AuditLogPage client={{ listAuditLog } as any} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Load older entries' }));
    expect(await screen.findByText('Older')).toBeInTheDocument();
    expect(screen.getByText('Newer')).toBeInTheDocument();
    expect(listAuditLog).toHaveBeenLastCalledWith('', '2');
    expect(screen.queryByRole('button', { name: 'Load older entries' })).not.toBeInTheDocument();
  });

  it('names parents and volunteers instead of calling them a removed Admin', async () => {
    const entry = (id: string, actorType: string, actorEmail: string | null) => ({ id, eventId: 'e1', eventName: '15/U', registrationId: null, actorType, actorEmail, action: 'EVENT_OPENED', entityType: 'Event', entityId: 'e1', reason: null, createdAt: '2026-10-28T10:00:00.000Z' });
    const listAuditLog = vi.fn().mockResolvedValue({ events: [], records: [entry('1', 'PARENT', 'anne@example.test'), entry('2', 'PARENT', null), entry('3', 'VOLUNTEER', null), entry('4', 'ADMIN', null)] });
    render(<AuditLogPage client={{ listAuditLog } as any} />);

    expect(await screen.findByText('anne@example.test (parent)')).toBeInTheDocument();
    for (const who of ['Parent', 'Check-in volunteer', 'Admin (account removed)']) expect(screen.getByText(who)).toBeInTheDocument();
  });
});
