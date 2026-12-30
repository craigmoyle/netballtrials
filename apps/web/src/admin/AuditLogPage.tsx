import { useEffect, useRef, useState } from 'react';
import type { AuditEventDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';

function actionLabel(action: string): string {
  return action.toLowerCase().replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());
}

function actorLabel(type: string, email?: string | null): string {
  if (email) return type === 'PARENT' ? `${email} (parent)` : email;
  if (type === 'PARENT') return 'Parent';
  if (type === 'VOLUNTEER') return 'Check-in volunteer';
  return type === 'SYSTEM' ? 'System' : 'Admin (account removed)';
}

export function AuditLogPage({ client }: { client: Client }) {
  const [eventId, setEventId] = useState('');
  const [events, setEvents] = useState<Array<{ id: string; name: string }>>([]);
  const [records, setRecords] = useState<AuditEventDTO[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState(false);
  const currentEvent = useRef(eventId);
  currentEvent.current = eventId;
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
        setHasMore(loaded.hasMore);
        setOlderError(false);
      })
      .catch(() => { if (active) setError('Could not load the audit log. Try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, eventId, retry]);

  async function loadOlder() {
    setLoadingOlder(true);
    setOlderError(false);
    try {
      const loaded = await client.listAuditLog(eventId, records.at(-1)!.id);
      if (currentEvent.current !== eventId) return;
      setRecords((current) => [...current, ...loaded.records]);
      setHasMore(loaded.hasMore);
    } catch {
      if (currentEvent.current === eventId) setOlderError(true);
    } finally {
      setLoadingOlder(false);
    }
  }

  return (
    <section className="audit-log-page">
      <h1>Club audit log</h1>
      <p>Changes to events still on record, and who made them. Payment ID numbers and simply viewing a page aren’t included.</p>
      <p>
        <label htmlFor="audit-event-filter">Event</label>
        <select id="audit-event-filter" value={eventId} onChange={(event) => setEventId(event.target.value)}>
          <option value="">All events</option>
          {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
        </select>
      </p>
      {loading ? <p role="status">Loading the audit log...</p> : null}
      {error ? <p role="alert">{error} <button type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button></p> : null}
      {!loading && !error && records.length === 0 ? <p>No entries match this filter.</p> : null}
      {!loading && !error && records.length > 0 ? (
        <div className="table-scroll" role="region" aria-label="Audit log" tabIndex={0}>
          <table className="audit-log-table">
            <caption>Recent Admin and system actions</caption>
            <thead><tr><th scope="col">When</th><th scope="col">Event</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Record</th><th scope="col">Reason</th></tr></thead>
            <tbody>{records.map((record) => (
              <tr key={record.id}>
                <td><time dateTime={record.createdAt}>{new Date(record.createdAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'medium', timeStyle: 'short' })}</time></td>
                <td>{record.eventName ?? 'Club administration'}</td>
                <td>{actorLabel(record.actorType, record.actorEmail)}</td>
                <td>{actionLabel(record.action)}</td>
                <td>{record.entityType.replace(/([a-z])([A-Z])/g, '$1 $2')}</td>
                <td>{record.reason ?? '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : null}
      {!loading && !error && hasMore ? (
        <p>Showing the latest {records.length} entries. <button type="button" className="button-secondary" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? 'Loading…' : 'Load older entries'}</button></p>
      ) : null}
      {olderError ? <p role="alert">Could not load older entries. Try again.</p> : null}
    </section>
  );
}
