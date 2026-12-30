import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom';
import { defaultAgeRange } from '@netball-trials/types';
import { ApiError, type ApiClient as Client } from '../api/client';
import { formatTrialDate } from '../formatTrialDate';
import { useUnsavedSignOut } from '../useUnsavedSignOut';
import { defaultRegistrationDeadline, melbourneDateTimeInput } from '../eventDeadline';

type FormState = Record<string, string>;

const EMPTY: FormState = {
  name: '', competitionYear: String(new Date().getFullYear() + 1), division: '', section: 'Ladies',
  eventDate: '', venue: '', startTime: '08:30', endTime: '12:00', gameStartTime: '09:00', registrationClosesAt: '',
  registrationFeeCents: '0', courts: '1', rank1Min: '2', rank2Min: '1', rank3Min: '1',
  playMinutes: '8', changeoverMinutes: '2', minAge: '5', maxAge: '99', policyUrl: '',
};

const NUMERIC = new Set([
  'competitionYear', 'courts', 'rank1Min', 'rank2Min', 'rank3Min', 'playMinutes',
  'changeoverMinutes', 'minAge', 'maxAge',
]);

// Changing any of these means a live plan's later rounds need updating.
const SCHEDULE_FIELDS = ['courts', 'playMinutes', 'changeoverMinutes', 'gameStartTime', 'endTime', 'rank1Min', 'rank2Min', 'rank3Min'];

const FIELD_GROUPS: { legend: string; fields: { name: string; label: string; type: string }[] }[] = [
  {
    legend: 'Event details',
    fields: [
      { name: 'name', label: 'Event name', type: 'text' },
      { name: 'competitionYear', label: 'Competition year', type: 'number' },
      { name: 'division', label: 'Division', type: 'text' },
      { name: 'section', label: 'Section', type: 'text' },
      { name: 'eventDate', label: 'Event date', type: 'date' },
      { name: 'venue', label: 'Venue', type: 'text' },
      { name: 'startTime', label: 'Arrival time', type: 'time' },
      { name: 'gameStartTime', label: 'Start time', type: 'time' },
      { name: 'endTime', label: 'Finish time', type: 'time' },
      { name: 'registrationClosesAt', label: 'Registration closes (Melbourne time)', type: 'datetime-local' },
      { name: 'registrationFeeCents', label: 'Registration fee (AUD)', type: 'number' },
    ],
  },
  {
    legend: 'Trial format',
    fields: [
      { name: 'courts', label: 'Courts', type: 'number' },
      { name: 'playMinutes', label: 'Playing minutes', type: 'number' },
      { name: 'changeoverMinutes', label: 'Changeover minutes', type: 'number' },
    ],
  },
  {
    legend: 'Selection settings',
    fields: [
      { name: 'rank1Min', label: 'Minimum games in first choice', type: 'number' },
      { name: 'rank2Min', label: 'Minimum games in second choice', type: 'number' },
      { name: 'rank3Min', label: 'Minimum games in third choice', type: 'number' },
      { name: 'minAge', label: 'Minimum age at 31 December', type: 'number' },
      { name: 'maxAge', label: 'Maximum age at 31 December', type: 'number' },
      { name: 'policyUrl', label: 'Selection policy link', type: 'url' },
    ],
  },
];
const FIELDS = FIELD_GROUPS.flatMap((group) => group.fields);

export function EventFormPage({ client }: { client: Client }) {
  const { id } = useParams();
  return <EventForm key={id ?? 'new'} client={client} id={id} />;
}

function EventForm({ client, id }: { client: Client; id: string | undefined }) {
  const mounted = useRef(false);
  const navigate = useNavigate();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedEventName, setSavedEventName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [policyDocumentName, setPolicyDocumentName] = useState<string | null>(null);
  const [policyDocumentBusy, setPolicyDocumentBusy] = useState(false);
  const [policyDocumentError, setPolicyDocumentError] = useState<string | null>(null);
  const [loadedEventId, setLoadedEventId] = useState<string | null>(null);
  const [hasLivePlan, setHasLivePlan] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const errorSummary = useRef<HTMLDivElement>(null);
  const savedForm = useRef<FormState>(EMPTY);
  const navigationBlocked = useRef(false);
  const allowedDestination = useRef<string | null>(null);
  const promptedLocation = useRef<string | null>(null);

  navigationBlocked.current = Object.entries(form).some(([field, value]) => savedForm.current[field] !== value);
  const shouldBlockNavigation = useCallback(({ nextLocation }: { nextLocation: { pathname: string } }) => {
    if (allowedDestination.current === nextLocation.pathname) {
      allowedDestination.current = null;
      return false;
    }
    return navigationBlocked.current;
  }, []);
  const blocker = useBlocker(shouldBlockNavigation);
  useUnsavedSignOut(navigationBlocked.current, 'You have unsaved event changes. Leave without saving?');

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      promptedLocation.current = null;
      return;
    }
    const destination = `${blocker.location.pathname}${blocker.location.search}${blocker.location.hash}`;
    if (promptedLocation.current === destination) return;
    promptedLocation.current = destination;
    if (window.confirm('You have unsaved event changes. Leave without saving?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  useEffect(() => {
    const confirmUnload = (event: BeforeUnloadEvent) => {
      if (!navigationBlocked.current) return;
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', confirmUnload);
    return () => window.removeEventListener('beforeunload', confirmUnload);
  }, []);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoadError(false);
    client
      .getEvent(id)
      .then((event) => {
        if (!active) return;
        setSavedEventName(event.name);
        setEventDate(event.eventDate);
        setHasLivePlan(Boolean(event.publishedPlanId));
        setPolicyDocumentName(event.policyDocumentName);
        const loadedForm: FormState = {
          name: event.name,
          competitionYear: String(event.competitionYear),
          division: event.division,
          section: event.section,
          eventDate: event.eventDate.slice(0, 10),
          venue: event.venue,
          startTime: event.startTime,
          gameStartTime: event.gameStartTime,
          endTime: event.endTime,
          registrationClosesAt: melbourneDateTimeInput(event.registrationClosesAt),
          registrationFeeCents: (event.registrationFeeCents / 100).toFixed(2),
          courts: String(event.courts),
          rank1Min: String(event.rank1Min),
          rank2Min: String(event.rank2Min),
          rank3Min: String(event.rank3Min),
          playMinutes: String(event.playMinutes),
          changeoverMinutes: String(event.changeoverMinutes),
          minAge: String(event.minAge),
          maxAge: String(event.maxAge),
          policyUrl: event.policyUrl ?? '',
        };
        savedForm.current = loadedForm;
        setForm(loadedForm);
        setLoadedEventId(id);
      })
      .catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [client, id, loadAttempt]);

  useEffect(() => {
    if (fieldErrors.length > 0) errorSummary.current?.focus();
  }, [fieldErrors]);

  function updateField(name: string, value: string) {
    if (busy) return;
    setForm((previous) => {
      const next = { ...previous, [name]: value };
      if (!id && name === 'division') {
        const range = defaultAgeRange(value);
        next.minAge = String(range.minAge);
        next.maxAge = String(range.maxAge);
      }
      if (!id && (name === 'eventDate' || name === 'startTime')) {
        next.registrationClosesAt = defaultRegistrationDeadline(next.eventDate, next.startTime);
      }
      return next;
    });
  }

  async function uploadPolicy(file: File | undefined) {
    if (!id || !file) return;
    if (!/\.pdf$/i.test(file.name) || file.type !== 'application/pdf' || file.size > 700 * 1024) {
      setPolicyDocumentError('Choose a PDF no larger than 700 KB.');
      return;
    }
    setPolicyDocumentBusy(true);
    setPolicyDocumentError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('file_read_failed'));
        reader.onload = () => {
          const result = String(reader.result ?? '');
          const comma = result.indexOf(',');
          if (comma < 0) reject(new Error('file_read_failed'));
          else resolve(result.slice(comma + 1));
        };
        reader.readAsDataURL(file);
      });
      const uploaded = await client.uploadPolicyDocument(id, { fileName: file.name, pdfBase64: base64 });
      setPolicyDocumentName(uploaded.policyDocumentName);
      setForm((current) => ({ ...current, policyUrl: uploaded.policyUrl }));
      savedForm.current = { ...savedForm.current, policyUrl: uploaded.policyUrl };
    } catch {
      setPolicyDocumentError('Could not upload the policy PDF. Check that it is a valid PDF under 700 KB and try again.');
    } finally {
      setPolicyDocumentBusy(false);
    }
  }

  async function removePolicyDocument() {
    if (!id || !policyDocumentName) return;
    if (!window.confirm(`Remove “${policyDocumentName}” from this event?`)) return;
    setPolicyDocumentBusy(true);
    setPolicyDocumentError(null);
    try {
      await client.deletePolicyDocument(id);
      setPolicyDocumentName(null);
      setForm((current) => ({ ...current, policyUrl: '' }));
      savedForm.current = { ...savedForm.current, policyUrl: '' };
    } catch {
      setPolicyDocumentError('Could not remove the policy PDF. Try again.');
    } finally {
      setPolicyDocumentBusy(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const missingNumbers = FIELDS
      .filter((field) => field.type === 'number' && (form[field.name] ?? '').trim() === '')
      .map((field) => field.name);
    if (missingNumbers.length > 0) {
      setFieldErrors(missingNumbers);
      setError('Please fix the highlighted fields.');
      return;
    }
    if (hasLivePlan && SCHEDULE_FIELDS.some((field) => form[field] !== savedForm.current[field]) &&
      !window.confirm('This event has a live round plan. If you change courts, game times or minimum games, you’ll need to update the plan. Courts and game length can’t change once a round is complete. Save anyway?')) return;
    setBusy(true);
    setError(null);
    setFieldErrors([]);

    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(form)) {
      if (key === 'policyUrl' && value.trim() === '') {
        if (id) payload[key] = null;
        continue;
      }
      if (key === 'registrationFeeCents') payload[key] = Math.round(Number(value) * 100);
      else payload[key] = NUMERIC.has(key) ? Number(value) : value;
    }

    try {
      if (id) await client.updateEvent(id, payload as never);
      else await client.createEvent(payload as never);
      if (!mounted.current) return;
      savedForm.current = form;
      navigationBlocked.current = false;
      allowedDestination.current = '/admin/events';
      navigate('/admin/events');
    } catch (err) {
      if (!mounted.current) return;
      if (err instanceof ApiError) {
        setFieldErrors(err.fields ?? []);
        setError(err.status === 400 ? 'Please fix the highlighted fields.'
          : err.status === 401 ? 'Your sign-in has ended. Open Admin sign-in in a new tab, sign in, then save again. Your changes are still here.'
            : 'Could not save the event. Your changes are still here. Try again.');
      } else {
        setError('Could not save the event. Your changes are still here. Try again.');
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function cancelEditing() {
    navigate('/admin/events');
  }

  async function removeEvent() {
    if (!id || busy) return;
    const confirmed = window.confirm(`Delete "${savedEventName}"? This permanently removes the event, its plans, court colours, policy document, check-in sign-ins and email history. You can’t delete an event with registrations or messages sent to associations.`);
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    setFieldErrors([]);
    try {
      await client.deleteEvent(id);
      if (!mounted.current) return;
      navigationBlocked.current = false;
      allowedDestination.current = '/admin/events';
      navigate('/admin/events');
    } catch (reason) {
      if (!mounted.current) return;
      if (reason instanceof ApiError && reason.status === 409 && reason.message === 'event_has_registrations') {
        setError('You can’t delete this event because it has registrations. Nothing was changed.');
      } else if (reason instanceof ApiError && reason.status === 409 && reason.message === 'event_has_communications') {
        setError('You can’t delete this event because messages sent to associations refer to it. Nothing was changed.');
      } else {
        setError('Couldn’t delete this event. Nothing was changed. Try again.');
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section>
      <p><Link to="/admin/events">Back to events</Link></p>
      <h1>{id ? 'Edit event' : 'New event'}</h1>
      {id && loadedEventId !== id ? (loadError ? (
        <>
          <p role="alert">Could not load the event.</p>
          <button type="button" className="button-secondary" onClick={() => { setLoadError(false); setLoadAttempt((attempt) => attempt + 1); }}>Try again</button>
        </>
      ) : <p role="status">Loading event details...</p>) : <>
      {id && savedEventName && eventDate ? <p className="event-form-context">{savedEventName} · {formatTrialDate(eventDate)}</p> : null}
      {id && loadedEventId === id ? (
        <section aria-labelledby="policy-document-heading" className="policy-document-controls">
          <h2 id="policy-document-heading">Selection policy PDF</h2>
          {policyDocumentName ? <p>Attached: <a href={`${import.meta.env.VITE_API_URL ?? ''}/api/public/events/${encodeURIComponent(id)}/policy-document`} target="_blank" rel="noreferrer">{policyDocumentName} (new tab)</a></p> : <p>No policy PDF attached.</p>}
          {policyDocumentError ? <p role="alert">{policyDocumentError}</p> : null}
          <p><label htmlFor="policy-pdf">Upload a selection policy PDF (max 700 KB)</label><input id="policy-pdf" type="file" accept="application/pdf,.pdf" disabled={policyDocumentBusy || busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void uploadPolicy(file); }} /></p>
          {policyDocumentName ? <button type="button" className="button-secondary" disabled={policyDocumentBusy || busy} onClick={() => void removePolicyDocument()}>{policyDocumentBusy ? 'Updating...' : 'Remove policy PDF'}</button> : null}
        </section>
      ) : null}
      {fieldErrors.length > 0 ? (
        <div ref={errorSummary} role="alert" aria-labelledby="event-errors-title" tabIndex={-1} className="error-summary">
          <h2 id="event-errors-title">Check these event details</h2>
          <ul>{fieldErrors.map((field) => <li key={field}><a href={`#${field}`}>{FIELDS.find((item) => item.name === field)?.label ?? field}</a></li>)}</ul>
        </div>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <form onSubmit={onSubmit} noValidate>
        {FIELD_GROUPS.map((group) => (
          <fieldset className="form-group" key={group.legend} disabled={busy}>
            <legend>{group.legend}</legend>
            {group.legend === 'Event details' ? <p className="field-group-help">Arrival time is when players should arrive. Start time is when games begin. Rounds are planned to end by the finish time.</p> : null}
            {group.legend === 'Trial format' ? <p className="field-group-help">Each court has two teams of seven. These times set how many rounds fit before the finish time.</p> : null}
            {group.legend === 'Selection settings' ? <p className="field-group-help">Each number is the fewest games a player should get in that position choice. The planner tells you if it can’t meet them all with the checked-in players.</p> : null}
            {group.fields.map((field) => {
              const invalid = fieldErrors.includes(field.name);
              return (
                <p key={field.name}>
                  <label htmlFor={field.name}>{field.label}</label>
                  <input
                    id={field.name}
                    name={field.name}
                    type={field.type}
                    required={field.name !== 'policyUrl'}
                    min={field.name === 'registrationFeeCents' ? '0' : undefined}
                    step={field.name === 'registrationFeeCents' ? '0.01' : undefined}
                    list={field.name === 'division' ? 'trial-divisions' : undefined}
                    value={form[field.name] ?? ''}
                    onChange={(changeEvent) => updateField(field.name, changeEvent.target.value)}
                    aria-invalid={invalid || undefined}
                    aria-describedby={[invalid ? `${field.name}-error` : '', field.name === 'policyUrl' ? 'policyUrl-hint' : ''].filter(Boolean).join(' ') || undefined}
                  />
                  {field.name === 'division' ? <datalist id="trial-divisions"><option value="15/U" /><option value="17/U" /><option value="Open" /><option value="All Abilities" /></datalist> : null}
                  {field.name === 'policyUrl' ? <span id="policyUrl-hint" className="field-hint">Leave blank to use the club’s default selection policy.</span> : null}
                  {invalid ? <span id={`${field.name}-error`}>{field.label} is not valid.</span> : null}
                </p>
              );
            })}
          </fieldset>
        ))}
        <p className="workflow-links">
          <button type="button" className="button-secondary" disabled={busy} onClick={cancelEditing}>Cancel</button>
          <button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save event'}</button>
        </p>
      </form>
      {id && loadedEventId === id ? (
        <section aria-labelledby="delete-event-heading">
          <h2 id="delete-event-heading">Delete event</h2>
          <p>Deleting an event removes its settings, plans, court colours, policy document, check-in sign-ins and email history. You can’t delete an event with any registrations, even withdrawn or pending ones.</p>
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void removeEvent()}>{busy ? 'Deleting...' : 'Delete event'}</button>
        </section>
      ) : null}
      </>}
    </section>
  );
}
