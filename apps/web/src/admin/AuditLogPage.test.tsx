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
    expect(await screen.findByText(/no audit events match/i)).toBeInTheDocument();
    expect(listAuditLog).toHaveBeenLastCalledWith('e2');
  });
});
