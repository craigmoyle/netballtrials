import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { POSITIONS, melbourneDateKey, type EventDTO, type MemberAssociationDTO, type PlannerGapDTO, type PlanningChangeDTO, type Position, type RosterDTO, type RosterRegistrationDTO } from '@netball-trials/types';
import { ApiError, type ApiClient as Client } from '../api/client';
import { formatFee } from '../formatFee';
import { formatTrialDate } from '../formatTrialDate';

function PositionCounts({ title, counts }: { title: string; counts: Partial<Record<Position, number>> }) {
  return (
    <section className="position-count-group">
      <h3>{title}</h3>
      <dl>
        {POSITIONS.map((position) => <div key={position}><dt>{position}</dt><dd>{counts[position] ?? 0}</dd></div>)}
      </dl>
    </section>
  );
}

type CorrectionValues = Pick<RosterRegistrationDTO, 'dateOfBirth' | 'memberAssociation'>;
type RosterFilter = 'all' | 'attention' | 'not-checked-in' | 'paid' | 'withdrawn' | 'duplicate';
type ActionMode = 'arrival' | 'remove' | 'duplicate';
type RowFeedback = { registrationId: string; message: string; draftPlanId: string | null };

function needsAttention(registration: RosterRegistrationDTO) {
  return !registration.checkedInAt && (registration.status === 'PENDING' || registration.ageFlagged);
}

function attentionLabels(registration: RosterRegistrationDTO) {
  const labels: string[] = [];
  if (registration.ageFlagged) labels.push('Eligibility review');
  if (registration.status === 'PENDING') labels.push('Payment pending');
  if (registration.status === 'EXPIRED') labels.push('Payment expired');
  if (registration.status === 'FAILED') labels.push('Payment failed');
  if (registration.status === 'PAID' && !registration.checkedInAt) labels.push('Late arrival available');
  return labels;
}

function closeRowMenu(registrationId: string) {
  const menu = document.getElementById(`roster-manage-${registrationId}`);
  if (menu instanceof HTMLDetailsElement) menu.open = false;
}

function focusManageButton(registrationId: string) {
  window.setTimeout(() => document.querySelector<HTMLElement>(`#roster-manage-${registrationId} > summary`)?.focus(), 0);
}

export function RosterPage({ client, eventId }: { client: Client; eventId: string }) {
  const [roster, setRoster] = useState<RosterDTO | null>(null);
  const [event, setEvent] = useState<EventDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<RosterFilter>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [correction, setCorrection] = useState<CorrectionValues | null>(null);
  const [associations, setAssociations] = useState<MemberAssociationDTO[] | null>(null);
  const [loadingAssociations, setLoadingAssociations] = useState(false);
  const [associationError, setAssociationError] = useState<string | null>(null);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<ActionMode | null>(null);
  const [removalReason, setRemovalReason] = useState('');
  const [removalNote, setRemovalNote] = useState('');
  const [retainedId, setRetainedId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [planningGaps, setPlanningGaps] = useState<PlannerGapDTO[]>([]);
  const [savingAction, setSavingAction] = useState(false);
  const [rowFeedback, setRowFeedback] = useState<RowFeedback | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    client.getRoster(eventId)
      .then((result) => { if (active) setRoster(result); })
      .catch(() => { if (active) setError('Could not load the roster. Check your connection and retry.'); })
      .finally(() => { if (active) setLoading(false); });
    if (typeof client.getEvent === 'function') {
      client.getEvent(eventId)
        .then((result) => { if (active) setEvent(result); })
        .catch(() => { if (active) setEvent(null); });
    }
    return () => { active = false; };
  }, [client, eventId, retry]);

  useEffect(() => {
    const targetId = editingId ? `roster-editor-${editingId}` : actionId ? `roster-action-${actionId}` : null;
    if (targetId) window.setTimeout(() => document.getElementById(targetId)?.focus(), 0);
  }, [editingId, actionId, actionMode]);

  async function loadAssociations() {
    setLoadingAssociations(true);
    setAssociationError(null);
    try {
      setAssociations((await client.listAssociations()).filter((association) => association.active));
    } catch {
      setAssociationError('Could not load active member associations. Retry to continue.');
    } finally {
      setLoadingAssociations(false);
    }
  }

  function startCorrection(registration: RosterRegistrationDTO) {
    closeRowMenu(registration.id);
    setActionId(null);
    setActionMode(null);
    setEditingId(registration.id);
    setCorrection({ dateOfBirth: registration.dateOfBirth, memberAssociation: registration.memberAssociation });
    setCorrectionReason('');
    setCorrectionError(null);
    setRowFeedback(null);
    if (associations === null) void loadAssociations();
  }

  async function saveCorrection(event: FormEvent<HTMLFormElement>, original: RosterRegistrationDTO) {
    event.preventDefault();
    if (!correction) return;
    if (correctionReason.trim().length < 3) {
      setCorrectionError('Record who confirmed the correction and how.');
      return;
    }
    const unchanged = correction.dateOfBirth === original.dateOfBirth && correction.memberAssociation === original.memberAssociation;
    if (unchanged) {
      setCorrectionError('Change the player date of birth or member association before saving.');
      return;
    }
    const patch: { dateOfBirth?: string; memberAssociation?: string; reason: string } = { reason: correctionReason.trim() };
    if (correction.dateOfBirth !== original.dateOfBirth) patch.dateOfBirth = correction.dateOfBirth;
    if (correction.memberAssociation !== original.memberAssociation) patch.memberAssociation = correction.memberAssociation;

    setSavingCorrection(true);
    setCorrectionError(null);
    try {
      const updated = await client.correctRegistration(eventId, original.id, patch);
      setRoster((current) => current ? {
        ...current,
        registrations: current.registrations.map((registration) => registration.id === updated.id ? updated : registration),
      } : current);
      setEditingId(null);
      setCorrection(null);
      setRowFeedback({ registrationId: updated.id, message: `${updated.playerName}'s registration details corrected.`, draftPlanId: null });
      focusManageButton(updated.id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setCorrectionError('There is already an active registration for this exact player name and date of birth in this event.');
      } else if (err instanceof ApiError && err.status === 422) {
        setCorrectionError('That date of birth is outside the age range recorded in this registration’s policy snapshot.');
      } else if (err instanceof ApiError && err.status === 400) {
        if (err.fields?.includes('dateOfBirth')) setCorrectionError('Enter a valid date of birth.');
        else if (err.fields?.includes('memberAssociation')) setCorrectionError('Choose an active member association.');
        else setCorrectionError('Check the corrected registration details and try again.');
      } else if (err instanceof ApiError && err.status === 404) {
        setCorrectionError('This registration no longer exists. Reload the roster before trying again.');
      } else {
        setCorrectionError('Could not correct the registration. Check your connection and try again.');
      }
    } finally {
      setSavingCorrection(false);
    }
  }

  function beginAction(registration: RosterRegistrationDTO, mode: ActionMode) {
    closeRowMenu(registration.id);
    setEditingId(null);
    setCorrection(null);
    setActionId(registration.id);
    setActionMode(mode);
    setRemovalReason('');
    setRemovalNote('');
    setRetainedId('');
    setActionError(null);
    setRowFeedback(null);
    setPlanningGaps([]);
  }

  function showPlanning(registrationId: string, planning: PlanningChangeDTO, savedMessage: string) {
    setPlanningGaps(planning.gaps);
    setRowFeedback({ registrationId, message: savedMessage, draftPlanId: planning.draftPlanId });
  }

  function revealChangedRow() {
    setSearch('');
    setFilter('all');
  }

  async function completeArrival(registration: RosterRegistrationDTO) {
    setSavingAction(true);
    setActionError(null);
    setPlanningGaps([]);
    try {
      const result = await client.completeLateArrival(eventId, registration.id);
      setRoster((current) => current ? {
        ...current,
        registrations: current.registrations.map((row) => row.id === registration.id
          ? { ...row, bibNumber: result.bibNumber ?? row.bibNumber, checkedInAt: new Date().toISOString() }
          : row),
      } : current);
      setActionId(null);
      setActionMode(null);
      revealChangedRow();
      showPlanning(registration.id, result.planning, `${registration.playerName} is checked in. Attendance was saved.`);
      focusManageButton(registration.id);
    } catch {
      setActionError('Could not complete this late arrival. Confirm payment and email verification, then try again.');
    } finally {
      setSavingAction(false);
    }
  }

  async function saveRosterAction(event: FormEvent<HTMLFormElement>, registration: RosterRegistrationDTO) {
    event.preventDefault();
    if (actionMode === 'arrival') {
      await completeArrival(registration);
      return;
    }
    if (actionMode === 'remove' && removalReason === '') return;
    if (actionMode === 'remove' && removalReason === 'Other' && !removalNote.trim()) {
      setActionError('Add a note when the removal reason is Other.');
      return;
    }
    if (actionMode === 'duplicate' && !retainedId) {
      setActionError('Choose the retained registration.');
      return;
    }
    setSavingAction(true);
    setActionError(null);
    setPlanningGaps([]);
    try {
      const result = actionMode === 'remove'
        ? await client.removeRegistration(eventId, registration.id, { reason: removalReason, note: removalNote })
        : await client.markRegistrationDuplicate(eventId, registration.id, {
            duplicateOfRegistrationId: retainedId, reason: 'Duplicate', note: removalNote,
          });
      setRoster((current) => current ? {
        ...current,
        registrations: current.registrations.map((row) => row.id === registration.id ? {
          ...row,
          status: result.status,
          removedAt: new Date().toISOString(),
          removalReason: actionMode === 'remove' ? removalReason : 'Duplicate',
          removalNote,
          duplicateOfRegistrationId: actionMode === 'duplicate' ? retainedId : row.duplicateOfRegistrationId,
        } : row),
      } : current);
      setActionId(null);
      setActionMode(null);
      revealChangedRow();
      showPlanning(registration.id, result.planning, `${registration.playerName} was removed from future planning. Registration and payment history were preserved.`);
      focusManageButton(registration.id);
    } catch {
      setActionError('Could not save this roster change. Confirm the reason and retained registration, then try again.');
    } finally {
      setSavingAction(false);
    }
  }

  function cancelCorrection(registrationId: string) {
    setEditingId(null);
    setCorrection(null);
    setCorrectionError(null);
    focusManageButton(registrationId);
  }

  function cancelAction(registrationId: string) {
    setActionId(null);
    setActionMode(null);
    setActionError(null);
    focusManageButton(registrationId);
  }

  async function print() {
    setPrinting(true);
    setExportError(null);
    try {
      await client.recordRosterPrint(eventId);
      window.print();
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        setExportError('The roster print period has ended under the data-retention policy.');
      } else {
        setExportError('Could not prepare the roster for printing. Try again.');
      }
    } finally {
      setPrinting(false);
    }
  }

  if (loading) return <p role="status">Loading roster...</p>;
  if (error) {
    return (
      <section>
        <h1>Event roster</h1>
        <p role="alert">{error}</p>
        <button type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button>
      </section>
    );
  }
  if (!roster) return null;

  const query = search.trim().toLocaleLowerCase();
  const registrationMatches = (registration: RosterRegistrationDTO) => {
    const searchTarget = `${registration.playerName} ${registration.bibNumber ?? ''} ${registration.parentName} ${registration.memberAssociation}`.toLocaleLowerCase();
    if (query && !searchTarget.includes(query)) return false;
    if (filter === 'attention') return needsAttention(registration);
    if (filter === 'not-checked-in') return !registration.checkedInAt && !registration.removedAt;
    if (filter === 'paid') return registration.status === 'PAID';
    if (filter === 'withdrawn') return registration.status === 'WITHDRAWN';
    if (filter === 'duplicate') return registration.status === 'DUPLICATE';
    return true;
  };
  const matchingIds = new Set(roster.registrations.filter(registrationMatches).map((registration) => registration.id));
  const checkedInCount = roster.registrations.filter((registration) => registration.checkedInAt).length;
  const attentionCount = roster.registrations.filter(needsAttention).length;
  const filtersActive = Boolean(query) || filter !== 'all';

  return (
    <section className="roster-page">
      <header className="roster-page-header no-print">
        <div>
          <h1>Event roster</h1>
          <p className="roster-summary">{roster.registrations.length} registrations · {checkedInCount} checked in · {attentionCount} need attention</p>
        </div>
        <button type="button" disabled={printing} onClick={print}>{printing ? 'Preparing roster…' : 'Print roster'}</button>
      </header>
      <header className="roster-print-heading no-screen" aria-hidden="true">
        <p className="roster-print-title">Event roster</p>
        <p>{event ? `${event.name} · ${event.division} ${event.section} · ${formatTrialDate(event.eventDate)}` : `Event ${eventId}`}</p>
        <p>Admin working copy. Guardian contacts, dates of birth, payment details and history are excluded. Store or dispose securely.</p>
      </header>

      <section className="roster-position-summary no-print" aria-labelledby="position-counts-heading">
        <h2 id="position-counts-heading">Position choices</h2>
        <div className="position-counts">
          <PositionCounts title="First choice" counts={roster.positionCounts.rank1} />
          <PositionCounts title="Second choice" counts={roster.positionCounts.rank2} />
          <PositionCounts title="Third choice" counts={roster.positionCounts.rank3} />
          <p>Extra-position opt-in <strong>{roster.positionCounts.extraOptIn}</strong></p>
        </div>
      </section>

      <p className="roster-print-note no-print">Admin-only roster. Printed copies omit guardian contacts, dates of birth, payment details and history. Store or dispose of copies securely.</p>
      {exportError ? <p className="roster-message no-print" role="alert">{exportError}</p> : null}
      {planningGaps.length > 0 ? <div className="roster-planning-warning no-print" role="alert"><h2>Future plan needs attention</h2><ul>{planningGaps.map((gap, index) => <li key={`${gap.code}-${index}`}>{gap.message}</li>)}</ul><p>Completed rounds and saved attendance were not changed.</p></div> : null}

      {roster.registrations.length === 0 ? (
        <div className="roster-empty-state">
          <h2>No registrations yet</h2>
          <p>No registrations for this event. Check that registration is open, or add a player from the event day-of-registration flow.</p>
          <Link to={`/admin/events/${eventId}/day-of-registration`}>Add a day-of registration</Link>
        </div>
      ) : (
        <>
          <section className="roster-workbar no-print" aria-label="Roster search and filters">
            <label htmlFor="roster-search">Find player, Number, guardian or association
              <input id="roster-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Player name or Number" />
            </label>
            <div className="roster-filter-group" role="group" aria-label="Filter roster">
              {([
                ['all', 'All'], ['attention', `Needs attention (${attentionCount})`], ['not-checked-in', 'Not checked in'],
                ['paid', 'Paid'], ['withdrawn', 'Withdrawn'], ['duplicate', 'Duplicate'],
              ] as const).map(([value, label]) => <button type="button" key={value} className="roster-filter-button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
            </div>
            <p className="roster-result-count" aria-live="polite">Showing {matchingIds.size} of {roster.registrations.length} registrations.</p>
          </section>
          <p className="scroll-region-note no-print">Scroll sideways to see all roster details.</p>
          <div className="table-scroll" role="region" aria-label="Event roster" tabIndex={0}>
            <table className="roster-table">
              <caption>Registrations, payment status and trial-day attendance</caption>
              <thead>
                <tr><th scope="col">Player</th><th scope="col" className="roster-number-column">Number</th><th scope="col" className="roster-detail-column roster-screen-only">Parent or guardian</th><th scope="col" className="roster-detail-column">Association</th><th scope="col" className="roster-detail-column">Positions</th><th scope="col" className="roster-detail-column roster-screen-only">Payment</th><th scope="col">Check-in</th><th scope="col" className="roster-screen-only">Actions</th><th scope="col" className="roster-history-column roster-screen-only">History</th></tr>
              </thead>
              <tbody>
                {roster.registrations.map((registration) => {
                  const amount = formatFee(registration.amountCents, registration.currency);
                  const positions = [registration.rank1Position, registration.rank2Position, registration.rank3Position].filter(Boolean).join(', ');
                  const attendance = registration.checkedInAt ? 'Checked in'
                    : registration.bibNumber !== null ? 'Check-in undone'
                      : 'Not checked in';
                  const currentAssociationInactive = associations !== null && !associations.some((association) => association.name === registration.memberAssociation);
                  const labels = attentionLabels(registration);
                  const isVisible = matchingIds.has(registration.id);
                  const feedback = rowFeedback?.registrationId === registration.id ? rowFeedback : null;
                  return (
                    <Fragment key={registration.id}>
                      <tr className={isVisible ? '' : 'roster-filter-hidden'}>
                        <th scope="row">
                          <div className="roster-player-identity">
                            <span>{registration.playerName}</span>
                            <span className="roster-mobile-number">Number {registration.bibNumber ?? 'not assigned'}</span>
                            {labels.map((label) => <span className="roster-attention-label" key={label}>{label}</span>)}
                            <span className="roster-screen-only">DOB {registration.dateOfBirth}</span>
                            {feedback ? <span className="roster-row-feedback no-print" role="status">{feedback.message}{feedback.draftPlanId ? <> <Link to={`/admin/events/${eventId}/plan`}>Review draft plan</Link></> : null}</span> : null}
                          </div>
                        </th>
                        <td className="roster-number-column">{registration.bibNumber ?? 'Not assigned'}</td>
                        <td className="roster-detail-column roster-screen-only">{registration.parentName}<br /><a href={`mailto:${registration.parentEmail}`}>{registration.parentEmail}</a><br />{registration.parentMobile}</td>
                        <td className="roster-detail-column">{registration.memberAssociation}</td>
                        <td className="roster-detail-column">{positions}{registration.optInExtraPositions ? ' · extra positions opted in' : ''}</td>
                        <td className="roster-detail-column roster-screen-only">{registration.status}<br />{amount}</td>
                        <td><span className={`roster-attendance ${registration.checkedInAt ? 'is-checked-in' : ''}`}>{attendance}</span></td>
                        <td className="roster-screen-only">
                          <details id={`roster-manage-${registration.id}`} className="roster-player-menu">
                            <summary aria-label={`Manage player ${registration.playerName}`}>Manage</summary>
                            <div>
                              <div className="roster-mobile-details">
                                <strong>Player details</strong>
                                <span>{registration.parentName}</span>
                                <a href={`mailto:${registration.parentEmail}`}>{registration.parentEmail}</a>
                                <span>{registration.parentMobile}</span>
                                <span>{registration.memberAssociation}</span>
                                <span>{positions || 'No positions selected'}</span>
                                <span>{registration.status} · {amount}</span>
                              </div>
                              <button type="button" aria-label={`Correct details for ${registration.playerName}`} onClick={() => startCorrection(registration)}>Correct DOB / association</button>
                              {registration.status === 'PAID' && !registration.checkedInAt ? <button type="button" disabled={savingAction} aria-label={`Complete late arrival for ${registration.playerName}`} onClick={() => beginAction(registration, 'arrival')}>Complete late arrival</button> : null}
                              {registration.status !== 'WITHDRAWN' && registration.status !== 'DUPLICATE' ? <>
                                <button type="button" aria-label={`Remove player ${registration.playerName}`} onClick={() => beginAction(registration, 'remove')}>Remove</button>
                                <button type="button" aria-label={`Mark duplicate for ${registration.playerName} (${registration.parentEmail})`} onClick={() => beginAction(registration, 'duplicate')}>Mark as duplicate</button>
                              </> : null}
                              <Link to={`/admin/events/${eventId}/roster/${registration.id}/changes`}>View changes</Link>
                            </div>
                          </details>
                        </td>
                        <td className="roster-history-column roster-screen-only"><Link to={`/admin/events/${eventId}/roster/${registration.id}/changes`}>View changes</Link></td>
                      </tr>
                      {actionId === registration.id && actionMode ? (
                        <tr className={`roster-correction-row${isVisible ? '' : ' roster-filter-hidden'}`}>
                          <td colSpan={9}>
                            <form className="roster-correction-form" onSubmit={(event) => void saveRosterAction(event, registration)}>
                              <h3 id={`roster-action-${registration.id}`} tabIndex={-1}>{actionMode === 'arrival' ? `Confirm late arrival for ${registration.playerName}` : actionMode === 'remove' ? `Remove ${registration.playerName}` : `Mark ${registration.playerName} as a duplicate`}</h3>
                              {actionMode === 'arrival' ? <><p>Confirm that this is {registration.playerName}, and that the paid registration should now be checked in.</p><p>{registration.bibNumber === null ? 'A Number will be assigned when attendance is saved.' : `Number ${registration.bibNumber} will remain assigned.`}</p></> : <p><strong>No automatic refund.</strong> Removing a paid player does not issue a refund. Handle any refund separately through the club.</p>}
                              {actionError ? <p role="alert">{actionError}</p> : null}
                              {actionMode === 'remove' ? <>
                                <p><label htmlFor={`removal-reason-${registration.id}`}>Removal reason</label><select id={`removal-reason-${registration.id}`} required autoFocus value={removalReason} onChange={(event) => setRemovalReason(event.target.value)}>
                                  <option value="">Choose a reason</option>
                                  <option>Unable to attend</option><option>Late withdrawal</option><option>Ineligible correction</option><option>Did not arrive</option><option>Other</option>
                                </select></p>
                                <p><label htmlFor={`removal-note-${registration.id}`}>Reason note</label><textarea id={`removal-note-${registration.id}`} aria-describedby={`removal-note-hint-${registration.id}`} maxLength={2000} aria-required={removalReason === 'Other'} value={removalNote} onChange={(event) => setRemovalNote(event.target.value)} /><span id={`removal-note-hint-${registration.id}`} className="field-hint">Don’t record medical or other sensitive details.</span></p>
                              </> : actionMode === 'duplicate' ? <>
                                <p><label htmlFor={`retained-${registration.id}`}>Retained registration</label><select id={`retained-${registration.id}`} required autoFocus value={retainedId} onChange={(event) => setRetainedId(event.target.value)}>
                                  <option value="">Choose the registration to retain</option>
                                  {roster.registrations.filter((candidate) => candidate.id !== registration.id &&
                                    (candidate.status === 'PENDING' || candidate.status === 'PAID') && !candidate.ageFlagged && !candidate.removedAt &&
                                    candidate.playerName.toLocaleLowerCase() === registration.playerName.toLocaleLowerCase() && candidate.dateOfBirth === registration.dateOfBirth
                                  ).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.playerName} ({candidate.parentEmail})</option>)}
                                </select></p>
                                <p><label htmlFor={`duplicate-note-${registration.id}`}>Duplicate note (optional)</label><textarea id={`duplicate-note-${registration.id}`} aria-describedby={`duplicate-note-hint-${registration.id}`} maxLength={2000} value={removalNote} onChange={(event) => setRemovalNote(event.target.value)} /><span id={`duplicate-note-hint-${registration.id}`} className="field-hint">Don’t record medical or other sensitive details.</span></p>
                              </> : null}
                              <p className="roster-correction-actions"><button type="submit" disabled={savingAction}>{actionMode === 'arrival' ? 'Confirm late arrival' : actionMode === 'remove' ? 'Confirm removal' : 'Confirm duplicate'}</button> <button type="button" className="button-secondary" disabled={savingAction} onClick={() => cancelAction(registration.id)}>Cancel</button></p>
                            </form>
                          </td>
                        </tr>
                      ) : null}
                      {editingId === registration.id && correction ? (
                        <tr className={`roster-correction-row${isVisible ? '' : ' roster-filter-hidden'}`}>
                          <td colSpan={9}>
                            <form className="roster-correction-form" onSubmit={(event) => saveCorrection(event, registration)}>
                              <h3 id={`roster-editor-${registration.id}`} tabIndex={-1}>Correct registration details for {registration.playerName}</h3>
                              <p>Correct only the date of birth or member association. Payment, Number and check-in stay unchanged.</p>
                              {associationError ? <p role="alert">{associationError} <button type="button" onClick={() => void loadAssociations()}>Retry</button></p> : null}
                              {correctionError ? <p role="alert">{correctionError}{correctionError.includes('no longer exists') ? <> <button type="button" onClick={() => { setRetry((count) => count + 1); cancelCorrection(registration.id); }}>Reload roster</button></> : null}</p> : null}
                              <div className="roster-correction-fields">
                                <p>
                                  <label htmlFor={`correction-dob-${registration.id}`}>Player date of birth</label>
                                  <input id={`correction-dob-${registration.id}`} type="date" required max={melbourneDateKey(new Date())} value={correction.dateOfBirth} onChange={(event) => setCorrection({ ...correction, dateOfBirth: event.target.value })} />
                                </p>
                                <p>
                                  <label htmlFor={`correction-association-${registration.id}`}>Member association</label>
                                  <select id={`correction-association-${registration.id}`} required disabled={loadingAssociations || associations === null} value={correction.memberAssociation} onChange={(event) => setCorrection({ ...correction, memberAssociation: event.target.value })}>
                                    {currentAssociationInactive ? <option value={registration.memberAssociation} disabled>{registration.memberAssociation} (inactive)</option> : null}
                                    {associations?.map((association) => <option key={association.id} value={association.name}>{association.name}</option>)}
                                  </select>
                                  {loadingAssociations ? <span>Loading active member associations...</span> : null}
                                </p>
                              </div>
                              <p><label htmlFor={`correction-reason-${registration.id}`}>Who confirmed the correction, and how?</label><input id={`correction-reason-${registration.id}`} aria-describedby={`correction-reason-hint-${registration.id}`} required minLength={3} maxLength={500} value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} placeholder="For example: guardian confirmed by phone on 12 September" /><span id={`correction-reason-hint-${registration.id}`} className="field-hint">Don’t record medical or other sensitive details.</span></p>
                              <p className="roster-correction-actions">
                                <button type="submit" disabled={savingCorrection || loadingAssociations}>{savingCorrection ? 'Saving...' : 'Save correction'}</button>
                                <button className="button-secondary" type="button" disabled={savingCorrection} onClick={() => cancelCorrection(registration.id)}>Cancel</button>
                              </p>
                            </form>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
                {matchingIds.size === 0 ? <tr className="roster-no-matches no-print"><td colSpan={9}><strong>No players match these filters.</strong><br /><button type="button" className="button-secondary" onClick={() => { setSearch(''); setFilter('all'); }}>Clear search and filters</button></td></tr> : null}
              </tbody>
            </table>
          </div>
          {filtersActive ? <p className="roster-print-filter-note no-print">Printing still includes the full roster, not only the current filters.</p> : null}
        </>
      )}
    </section>
  );
}
