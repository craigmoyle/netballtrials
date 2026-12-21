import { useEffect, useState } from 'react';
import type { AuditEventDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';

function actionLabel(action: string): string {
  return action.toLowerCase().replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());
}

export function AuditLogPage({ client }: { client: Client }) {
  const [eventId, setEventId] = useState('');
  const [events, setEvents] = useState<Array<{ id: string; name: string }>>([]);
  const [records, setRecords] = useState<AuditEventDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    client.listAuditLog(eventId)
      .then((loaded) => {
        if (!active) return;
        setEvents(loaded.events);
        setRecords(loaded.records);
      })
      .catch(() => { if (active) setError('Could not load the audit log. Retry to continue.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, eventId, retry]);

  return (
    <section className="audit-log-page">
      <h1>Club audit log</h1>
      <p>Changes to retained events, with who made them. Payment identifiers and read-only page views are excluded.</p>
      <p>
        <label htmlFor="audit-event-filter">Event</label>
        <select id="audit-event-filter" value={eventId} onChange={(event) => setEventId(event.target.value)}>
          <option value="">All events</option>
          {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
        </select>
      </p>
      {loading ? <p role="status">Loading audit events...</p> : null}
      {error ? <p role="alert">{error} <button type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button></p> : null}
      {!loading && !error && records.length === 0 ? <p>No audit events match this filter.</p> : null}
      {!loading && !error && records.length > 0 ? (
        <div className="table-scroll" role="region" aria-label="Audit log" tabIndex={0}>
          <table className="audit-log-table">
            <caption>Recent Admin and system actions</caption>
            <thead><tr><th scope="col">When</th><th scope="col">Event</th><th scope="col">Actor</th><th scope="col">Action</th><th scope="col">Record</th><th scope="col">Reason</th></tr></thead>
            <tbody>{records.map((record) => (
              <tr key={record.id}>
                <td><time dateTime={record.createdAt}>{new Date(record.createdAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'medium', timeStyle: 'short' })}</time></td>
                <td>{record.eventName ?? 'Club administration'}</td>
                <td>{record.actorEmail ?? (record.actorType === 'SYSTEM' ? 'System' : 'Admin (account removed)')}</td>
                <td>{actionLabel(record.action)}</td>
                <td>{record.entityType.replace(/([a-z])([A-Z])/g, '$1 $2')}</td>
                <td>{record.reason ?? '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
