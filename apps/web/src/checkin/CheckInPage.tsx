import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import type { PublicTrialDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { formatTrialDate } from '../formatTrialDate';

export function CheckInPage({ client }: { client: Client }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const eventIdFromQuery = searchParams.get('eventId') ?? '';
  const [eventIdInput, setEventIdInput] = useState(eventIdFromQuery);
  const [eventPreview, setEventPreview] = useState<PublicTrialDTO | null>(null);
  const [previewState, setPreviewState] = useState<'loading' | 'verified' | 'unverified' | null>(null);
  const [publicEvents, setPublicEvents] = useState<PublicTrialDTO[]>([]);
  const [publicEventsState, setPublicEventsState] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [eventListAttempt, setEventListAttempt] = useState(0);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isGenericEntry = !eventIdFromQuery;
  const sessionEnded = Boolean((useLocation().state as { sessionEnded?: boolean } | null)?.sessionEnded);

  useEffect(() => setEventIdInput(eventIdFromQuery), [eventIdFromQuery]);

  useEffect(() => {
    let active = true;
    setPublicEventsState('loading');
    if (eventIdFromQuery) {
      setEventPreview(null);
      setPreviewState('loading');
    }
    client.listPublicEvents()
      .then((events) => {
        if (!active) return;
        setPublicEvents(events);
        setPublicEventsState('loaded');
        if (eventIdFromQuery) {
          const match = events.find((trial) => trial.id === eventIdFromQuery);
          setEventPreview(match ?? null);
          setPreviewState(match ? 'verified' : 'unverified');
        }
      })
      .catch(() => {
        if (!active) return;
        setPublicEventsState('error');
        if (eventIdFromQuery) setPreviewState('unverified');
      });
    return () => { active = false; };
  }, [client, eventIdFromQuery, eventListAttempt]);

  const verifiedEvent = previewState === 'verified' && eventPreview?.id === eventIdInput
    ? eventPreview
    : null;

  async function onSubmit(submitEvent: FormEvent) {
    submitEvent.preventDefault();
    setError(null);
    if (!eventIdInput.trim()) {
      setError(isGenericEntry ? 'Choose a trial before starting check-in.' : 'Enter the Event ID.');
      return;
    }
    if (!pin.trim()) {
      setError('Enter the Event PIN.');
      return;
    }
    if (!/^\d{6,8}$/.test(pin)) {
      setError('The PIN must be 6 to 8 digits.');
      return;
    }
    setBusy(true);
    try {
      await client.openCheckIn(eventIdInput, pin);
      navigate('/check-in/scan');
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) setError('That PIN is incorrect. Check it and try again.');
      else if (status === 429) setError('Too many attempts. Wait a few minutes, then try again.');
      else if (status === 409) setError('Check-in has closed for this event.');
      else setError('We couldn’t start check-in. Check the trial and PIN, then try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Check-in</h1>
      {sessionEnded ? <p role="alert">You’ve been signed out of check-in. Start check-in again. If you’d just scanned or tapped a player, search their name to make sure they’re checked in.</p> : null}
      <p>{isGenericEntry ? 'Choose the trial, then enter the Event PIN.' : 'Enter the Event ID and PIN for your trial. Ask your event coordinator if you don’t have them.'}</p>
      {isGenericEntry && publicEventsState === 'loading' ? <p role="status">Loading upcoming trials…</p> : null}
      {isGenericEntry && publicEventsState === 'error' ? (
        <p role="alert">
          We couldn’t load upcoming trials. Try again, or ask your event coordinator for a direct check-in link.{' '}
          <button type="button" onClick={() => setEventListAttempt((attempt) => attempt + 1)}>Try again</button>
        </p>
      ) : null}
      {isGenericEntry && publicEventsState === 'loaded' && publicEvents.length === 0 ? (
        <p role="status">No trials are available for check-in. Ask your event coordinator for a direct check-in link.</p>
      ) : null}
      {eventIdFromQuery ? (
        verifiedEvent ? <p role="status">{verifiedEvent.name} · {formatTrialDate(verifiedEvent.eventDate)}</p>
          : previewState === 'loading' && eventIdInput === eventIdFromQuery
            ? <p role="status">Checking trial details…</p>
            : <p role="status">We couldn’t check this Event ID. Confirm it with your coordinator before you start check-in.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <form onSubmit={onSubmit} noValidate>
        {eventIdFromQuery ? (
          <p>
            <label htmlFor="eventId">Event ID</label>
            <input
              id="eventId"
              required
              value={eventIdInput}
              onChange={(e) => {
                const value = e.target.value;
                setEventIdInput(value);
                if (value !== eventIdFromQuery) {
                  setEventPreview(null);
                  setPreviewState('unverified');
                }
              }}
            />
          </p>
        ) : (
          <p>
            <label htmlFor="eventId">Trial</label>
            <select
              id="eventId"
              required
              value={eventIdInput}
              disabled={publicEventsState !== 'loaded' || publicEvents.length === 0}
              onChange={(e) => {
                setEventIdInput(e.target.value);
                setError(null);
              }}
            >
              <option value="">Choose a trial</option>
              {publicEvents.map((trial) => (
                <option key={trial.id} value={trial.id}>
                  {trial.name} · {formatTrialDate(trial.eventDate)} · {trial.venue}
                </option>
              ))}
            </select>
          </p>
        )}
        <p>
          <label htmlFor="pin">Event PIN</label>
          <input
            id="pin"
            type="password"
            required
            inputMode="numeric"
            autoComplete="off"
            minLength={6}
            maxLength={8}
            pattern="[0-9]{6,8}"
            aria-describedby="pin-hint"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
          />
          <small id="pin-hint">Use 6 to 8 digits.</small>
        </p>
        <button type="submit" disabled={busy || (isGenericEntry && (publicEventsState !== 'loaded' || publicEvents.length === 0))}>
          {busy ? 'Starting check-in…' : 'Start check-in'}
        </button>
      </form>
    </section>
  );
}
