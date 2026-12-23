import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { EventDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { formatTrialDate } from '../formatTrialDate';

export function EventsPage({ client }: { client: Client }) {
  const navigate = useNavigate();
  const [events, setEvents] = useState<EventDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cloneSource, setCloneSource] = useState<EventDTO | null>(null);
  const [cloneValues, setCloneValues] = useState({ competitionYear: '', eventDate: '', registrationClosesAt: '' });

  useEffect(() => {
    let active = true;
    client
      .listEvents()
      .then((data) => {
        if (active) { setEvents(data); setError(null); }
      })
      .catch(() => {
        if (active) setError('Could not load events.');
      });
    return () => {
      active = false;
    };
  }, [client, retry]);

  function promptToClone(event: EventDTO) {
    setActionError(null);
    setCloneValues({ competitionYear: '', eventDate: '', registrationClosesAt: '' });
    setCloneSource(event);
  }

  async function clone(event: FormEvent, source: EventDTO) {
    event.preventDefault();
    setBusyId(source.id);
    setActionError(null);
    try {
      const cloned = await client.cloneEvent(source.id, {
        competitionYear: Number(cloneValues.competitionYear),
        eventDate: cloneValues.eventDate,
        registrationClosesAt: cloneValues.registrationClosesAt,
      });
      navigate(`/admin/events/${cloned.id}`);
    } catch {
      setActionError('Couldn’t copy the event. Nothing was created. Check the new dates and try again.');
    } finally {
      setBusyId(null);
    }
  }

  if (error) {
    return <p role="alert">{error} <button type="button" onClick={() => { setEvents(null); setRetry((count) => count + 1); }}>Try again</button></p>;
  }

  if (!events) {
    return <p>Loading events...</p>;
  }

  return (
    <section className="events-page">
      <header className="events-masthead"><div><h1>Events</h1><p>Open an event to manage registrations, planning, trial day and communications.</p></div><Link className="events-new-action" to="/admin/events/new">New event</Link></header>
      {actionError ? <p role="alert">{actionError}</p> : null}
      {events.length === 0 ? (
        <p>No events yet.</p>
      ) : (
        <ul className="events-list">
          {events.map((event) => (
            <li key={event.id}>
              <Link className="events-list-name" to={`/admin/events/${event.id}`}>{event.name}</Link>
              <p>
                {formatTrialDate(event.eventDate)} · {event.division} {event.section} · {event.courts} courts
              </p>
              <span className="events-status">{event.status?.toLowerCase() ?? 'draft'}</span>
              {cloneSource?.id === event.id ? (
                <form className="event-clone-form" onSubmit={(submitEvent) => void clone(submitEvent, event)}>
                  <p>Enter new dates for the draft copy. The event format and policy PDF are copied.</p>
                  <p><label htmlFor="clone-competitionYear">New competition year</label><input id="clone-competitionYear" type="number" min="2000" max="2100" required value={cloneValues.competitionYear} onChange={(changeEvent) => setCloneValues((current) => ({ ...current, competitionYear: changeEvent.target.value }))} /></p>
                  <p><label htmlFor="clone-eventDate">New event date</label><input id="clone-eventDate" type="date" required value={cloneValues.eventDate} onChange={(changeEvent) => setCloneValues((current) => ({ ...current, eventDate: changeEvent.target.value }))} /></p>
                  <p><label htmlFor="clone-registrationClosesAt">New registration closing time</label><input id="clone-registrationClosesAt" type="datetime-local" required value={cloneValues.registrationClosesAt} onChange={(changeEvent) => setCloneValues((current) => ({ ...current, registrationClosesAt: changeEvent.target.value }))} /></p>
                  <p className="workflow-links"><button type="button" className="button-secondary" disabled={busyId !== null} onClick={() => setCloneSource(null)}>Cancel copy</button><button type="submit" disabled={busyId !== null}>{busyId === event.id ? 'Copying...' : 'Create draft copy'}</button></p>
                </form>
              ) : <button type="button" className="button-secondary" disabled={busyId !== null} onClick={() => promptToClone(event)}>Copy for next year</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
