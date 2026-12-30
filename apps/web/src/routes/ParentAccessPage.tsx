import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { melbourneDateKey, POSITIONS, type ParentRegistrationDTO, type ParentRegistrationUpdateDTO, type PublicAssociationDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { CLUB_EMAIL } from '../SiteNavigation';
import { formatFee } from '../formatFee';
import { POSITION_LABELS } from '../positionLabels';
import { formatTrialDate } from '../formatTrialDate';
import { RegistrationProgress } from './RegistrationProgress';

type Mode = 'checking' | 'request' | 'sent' | 'confirm' | 'portal';
type RegistrationDraft = Required<ParentRegistrationUpdateDTO>;

function draftFrom(registration: ParentRegistrationDTO): RegistrationDraft {
  return {
    playerFirstName: registration.playerFirstName,
    playerLastName: registration.playerLastName,
    dateOfBirth: registration.dateOfBirth,
    memberAssociation: registration.memberAssociation,
    parentName: registration.parentName,
    parentMobile: registration.parentMobile,
    rank1Position: registration.rank1Position,
    rank2Position: registration.rank2Position,
    rank3Position: registration.rank3Position,
    optInExtraPositions: registration.optInExtraPositions,
  };
}

function checkoutClosed(registration: ParentRegistrationDTO): boolean {
  return registration.status === 'EXPIRED' || registration.status === 'FAILED' ||
    (registration.status === 'PENDING' && new Date(registration.expiresAt).getTime() <= Date.now());
}

function registrationStatus(registration: ParentRegistrationDTO): string {
  if (registration.status === 'PAID') return 'Complete. Payment confirmed.';
  if (registration.status === 'WITHDRAWN') return 'Withdrawn. No automatic refund was issued. Contact the club about the payment.';
  if (registration.status === 'DUPLICATE') return 'Duplicate registration. The other registration we kept is the active one.';
  if (registration.status === 'FAILED') return 'Payment failed. This registration isn’t complete.';
  if (registration.status === 'EXPIRED' || checkoutClosed(registration)) return 'The payment page expired. This registration isn’t complete.';
  return 'Email confirmed. Payment is still pending, so registration isn’t complete.';
}

// Everything held on the registration that a family gave us or is told about.
function RegistrationDetails({ registration }: { registration: ParentRegistrationDTO }) {
  const positions = [registration.rank1Position, registration.rank2Position, registration.rank3Position]
    .flatMap((position) => position ? [POSITION_LABELS[position]] : []);
  const rows: [string, string][] = [
    ['Player', registration.playerName],
    ['Date of birth', formatTrialDate(registration.dateOfBirth)],
    ['Member association', registration.memberAssociation],
    ['Parent or guardian', registration.parentName],
    ['Email', registration.parentEmail],
    ['Mobile', registration.parentMobile],
    ['Positions, in order', positions.join(', ')],
    ['Extra games', registration.optInExtraPositions ? 'Yes' : 'No'],
    ['Player number', registration.number === null ? 'Not assigned' : String(registration.number)],
    ['Checked in', registration.checkedInAt ? new Date(registration.checkedInAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne' }) : 'No'],
    ['Fee', formatFee(registration.amountCents, registration.currency)],
    ['Registered', formatTrialDate(registration.createdAt)],
  ];
  return (
    <details className="parent-registration-details">
      <summary>Registration details</summary>
      <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </details>
  );
}

function saveValidationMessage(fields: string[]): string {
  const problems = [
    fields.includes('parentMobile') ? 'Enter a mobile number using only digits, spaces, +, ( ) or -.' : '',
    fields.some((field) => field.startsWith('rank')) ? 'Choose a different position for each rank. A third choice also needs a second choice.' : '',
    fields.includes('dateOfBirth') ? 'Enter a real date of birth that isn’t in the future.' : '',
    fields.includes('memberAssociation') ? 'Choose a current member association.' : '',
    fields.some((field) => field.endsWith('Name')) ? 'Check the names. None can be blank or longer than the box allows.' : '',
  ].filter(Boolean);
  return `${problems.join(' ') || 'Check the details you entered.'} Your entries are still here.`;
}

// Shown next to the control that caused it, so it is not left off screen.
type Feedback = { id: string; slot: 'checkout' | 'actions'; failed: boolean; text: string; fields?: string[] };

export function ParentAccessPage({ client }: { client: Client }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [pendingLink, setPendingLink] = useState<{ token: string; action: 'verify' | 'sign-in' | 'email-change' | 'registration-email-change' } | null>(() => {
    const values = new URLSearchParams(location.hash.replace(/^#/, ''));
    const token = values.get('token');
    const action = values.get('action');
    return token ? { token, action: action === 'email-change' || action === 'sign-in' || action === 'registration-email-change' ? action : 'verify' } : null;
  });
  const token = pendingLink?.token ?? null;
  const emailChange = pendingLink?.action === 'email-change';
  const registrationEmailChange = pendingLink?.action === 'registration-email-change';
  const signInLink = pendingLink?.action === 'sign-in';
  const [mode, setMode] = useState<Mode>(token ? 'confirm' : 'checking');
  const [registrations, setRegistrations] = useState<ParentRegistrationDTO[]>([]);
  const [drafts, setDrafts] = useState<Record<string, RegistrationDraft>>({});
  const [associations, setAssociations] = useState<PublicAssociationDTO[]>([]);
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyRegistration, setBusyRegistration] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<{ registrationId: string; token: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkFailed, setLinkFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const feedbackRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    feedbackRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [feedback]);

  function clearMessages() {
    setError(null);
    setNotice(null);
    setFeedback(null);
  }

  async function loadRegistrations(): Promise<void> {
    const loaded = await client.listParentRegistrations();
    setRegistrations(loaded);
    setDrafts(Object.fromEntries(loaded.map((registration) => [registration.id, draftFrom(registration)])));
    setMode('portal');
  }

  useEffect(() => {
    if (pendingLink) {
      setMode('confirm');
      if (location.hash) navigate(location.pathname, { replace: true });
      return;
    }
    let active = true;
    client.listParentRegistrations()
      .then((loaded) => {
        if (!active) return;
        setRegistrations(loaded);
        setDrafts(Object.fromEntries(loaded.map((registration) => [registration.id, draftFrom(registration)])));
        setMode('portal');
      })
      .catch((reason: { status?: number }) => {
        if (!active) return;
        setMode('request');
        if (reason.status !== 401) setError('We couldn’t load your registrations. Check your connection, then try again.');
      });
    return () => { active = false; };
  }, [client, location.hash, location.pathname, navigate, pendingLink]);

  useEffect(() => {
    if (mode !== 'portal') return;
    let active = true;
    // Without the list, the current association stays selected and everything else still saves.
    client.listPublicAssociations().then((loaded) => { if (active) setAssociations(loaded); }).catch(() => {});
    return () => { active = false; };
  }, [client, mode]);

  async function requestLink(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await client.requestParentAccessLink(email.trim());
      setMode('sent');
    } catch {
      setError('We couldn’t request a sign-in link. Check your connection, then try again.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmLink() {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      if (emailChange) await client.confirmParentEmailChange(token);
      else {
        const verified = await (signInLink ? client.verifyParentAccessToken(token) : client.verifyParentAccessToken(token, dateOfBirth));
        if (verified?.checkout_status === 'failed') {
          setNotice('You’re signed in, but we couldn’t set up your payment. Your registration isn’t complete, and we’ve told the club.');
        }
      }
      setPendingLink(null);
      navigate('/manage-registration', { replace: true });
    } catch (reason) {
      const code = (reason as { message?: string }).message;
      setLinkFailed(code !== 'date_of_birth_mismatch' && code !== 'too_many_attempts');
      setError(code === 'date_of_birth_mismatch'
        ? 'That date of birth doesn’t match. Check it and try again. If you typed it wrong when you registered, register again with the correct date.'
        : code === 'too_many_attempts'
          ? 'Too many wrong dates of birth. Wait an hour, then register again, or contact the club.'
          : emailChange && code === 'email_change_busy'
        ? 'A message is still being sent to your current address. Wait a few minutes, then confirm the change again.'
        : emailChange && code === 'email_change_unavailable'
          ? 'We couldn’t use the new email for these registrations. Your current email is unchanged. Contact the club or request another email-change link.'
          : signInLink || emailChange
            ? 'This link is invalid, expired or already used. Request a fresh link, then try again.'
            : 'This link has expired or was already used. A registration not confirmed within one hour is removed, so you may need to register again.');
    } finally {
      setBusy(false);
    }
  }

  function sessionEnded(reason: unknown): boolean {
    if ((reason as { status?: number }).status !== 401) return false;
    clearMessages();
    setRegistrations([]);
    setMode('request');
    setError('Your sign-in has ended, so that change wasn’t saved. Request a new link to continue.');
    return true;
  }

  function updateDraft<K extends keyof RegistrationDraft>(registrationId: string, key: K, value: RegistrationDraft[K]) {
    setDrafts((current) => ({ ...current, [registrationId]: { ...current[registrationId], [key]: value } }));
  }

  async function saveRegistration(registrationId: string, event: FormEvent) {
    event.preventDefault();
    setBusyRegistration(registrationId);
    clearMessages();
    const report = (failed: boolean, text: string, fields?: string[]) => setFeedback({ id: registrationId, slot: 'actions', failed, text, fields });
    try {
      // Sent only when changed, so a page left open can't undo a correction the club made meanwhile.
      const { dateOfBirth: newDateOfBirth, memberAssociation, ...patch } = drafts[registrationId];
      const loaded = registrations.find((registration) => registration.id === registrationId)!;
      const updated = await client.updateParentRegistration(registrationId, {
        ...patch,
        ...(newDateOfBirth !== loaded.dateOfBirth ? { dateOfBirth: newDateOfBirth } : {}),
        ...(memberAssociation !== loaded.memberAssociation ? { memberAssociation } : {}),
      });
      setRegistrations((current) => current.map((registration) => registration.id === registrationId ? updated : registration));
      setDrafts((current) => ({ ...current, [registrationId]: draftFrom(updated) }));
      report(false, 'Registration details saved.');
    } catch (reason) {
      if (sessionEnded(reason)) return;
      const { status, message: code, fields = [] } = reason as { status?: number; message?: string; fields?: string[] };
      report(true, status === 429 && code === 'too_many_attempts'
        ? 'Too many date of birth changes today, so nothing was saved. Try again tomorrow, or contact the club.'
        : status === 422 && code === 'ineligible'
        ? 'That date of birth is outside the ages for this trial, so nothing was saved. Contact the club if the date is correct.'
        : status === 409 && code === 'age_review'
        ? 'The club is checking this player’s age, so only the club can change the date of birth.'
        : status === 409 && code === 'already_registered'
        ? 'These player details match another registration in this event. Contact the club if they need correcting.'
        : status === 400 && code === 'validation_failed'
          ? saveValidationMessage(fields)
          : status === 409
            ? 'Registration editing has closed. Contact the club if you need to make a correction.'
            : 'We couldn’t save these changes. Your entries are still here. Try again.', fields);
    } finally {
      setBusyRegistration(null);
    }
  }

  async function withdraw(registration: ParentRegistrationDTO) {
    if (!window.confirm(`Withdraw ${registration.playerName} from ${registration.event.name}? No automatic refund will be issued. Contact the club about the payment.`)) return;
    setBusyRegistration(registration.id);
    clearMessages();
    const report = (failed: boolean, text: string) => setFeedback({ id: registration.id, slot: 'actions', failed, text });
    try {
      const updated = await client.withdrawParentRegistration(registration.id);
      setRegistrations((current) => current.map((item) => item.id === registration.id ? updated : item));
      report(false, 'Registration withdrawn. No automatic refund was issued. Contact the club about the payment.');
    } catch (reason) {
      if (sessionEnded(reason)) return;
      const code = (reason as { message?: string }).message;
      report(true, code === 'checkout_in_progress'
        ? 'A payment is open or being processed. Finish it or wait for the payment page to expire before withdrawing.'
        : 'We couldn’t withdraw this registration. It may have been closed. Try again or contact the club.');
    } finally {
      setBusyRegistration(null);
    }
  }

  async function continueCheckout(registration: ParentRegistrationDTO) {
    setBusyRegistration(registration.id);
    clearMessages();
    try {
      const result = await client.continueParentCheckout(registration.id);
      if ('simulationToken' in result) setSimulation({ registrationId: registration.id, token: result.simulationToken });
      else window.location.assign(result.checkoutUrl);
    } catch (reason) {
      if (sessionEnded(reason)) return;
      setFeedback({ id: registration.id, slot: 'checkout', failed: true, text: 'We couldn’t open the payment page. Your registration isn’t complete. Try again or contact the club.' });
    } finally {
      setBusyRegistration(null);
    }
  }

  async function simulatePayment() {
    if (!simulation) return;
    setBusy(true);
    clearMessages();
    const report = (failed: boolean, text: string) => setFeedback({ id: simulation.registrationId, slot: 'checkout', failed, text });
    try {
      const result = await client.completeFakePayment(simulation.token);
      if (result.status !== 'paid') throw new Error('not_paid');
      setSimulation(null);
      report(false, 'Payment confirmed. Registration complete.');
      await loadRegistrations();
    } catch {
      report(true, 'The test payment couldn’t be completed. No payment was taken. Try again or contact the club.');
    } finally {
      setBusy(false);
    }
  }

  async function changeEmail(event: FormEvent) {
    event.preventDefault();
    const report = (failed: boolean, text: string) => setFeedback({ id: 'email-change', slot: 'actions', failed, text });
    clearMessages();
    if (newEmail.trim().toLowerCase() === registrations[0]?.parentEmail.toLowerCase()) {
      report(true, 'Enter an email address different from the current one.');
      return;
    }
    setBusy(true);
    try {
      await client.requestParentEmailChange(newEmail.trim());
      report(false, 'Check your new email inbox to confirm the change. Your current email stays active until you do.');
      setNewEmail('');
    } catch (reason) {
      if (sessionEnded(reason)) return;
      const status = (reason as { status?: number }).status;
      report(true, status === 429
        ? 'Too many email-change requests. Wait a little while, then try again.'
        : 'We couldn’t send the confirmation link. Your current email is unchanged. Try again later.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await client.logoutParent();
      setRegistrations([]);
      setMode('request');
      setNotice('You have signed out.');
    } catch {
      setError('We couldn’t confirm that you’re signed out. Refresh the page or try again.');
    }
  }

  if (mode === 'checking') return <p role="status">Loading your registrations…</p>;

  if (mode === 'confirm') {
    return (
      <section className="public-page">
        <h1>{emailChange ? 'Confirm your new email' : signInLink ? 'Sign in to manage registrations' : registrationEmailChange ? 'Confirm your email address' : 'Confirm your email'}</h1>
        {!emailChange && !signInLink ? <RegistrationProgress current="verify" /> : null}
        <p>{emailChange
          ? 'Confirm to change the email on all registrations linked to your current one. Open this link in the same browser you used to ask for the change.'
          : signInLink
            ? 'Continue to the registrations linked to this email address.'
            : registrationEmailChange
              ? 'The club updated an unconfirmed address. Confirm the new address to continue managing the registration.'
              : 'Confirm your email address and the player’s date of birth to continue the registration.'}</p>
        {error ? <p role="alert">{error}{linkFailed ? <> <Link to="/manage-registration" onClick={() => { setError(null); setMode('checking'); setPendingLink(null); }}>Request a fresh link</Link></> : null}</p> : null}
        <form onSubmit={(event) => { event.preventDefault(); void confirmLink(); }}>
          {/* An emailed link alone would let a mistyped address open a child's details. */}
          {!emailChange && !signInLink ? (
            <p><label htmlFor="confirm-date-of-birth">Player date of birth</label><span id="confirm-date-of-birth-hint" className="field-hint">As entered on the registration.</span><input id="confirm-date-of-birth" type="date" required autoComplete="off" aria-describedby="confirm-date-of-birth-hint" value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} /></p>
          ) : null}
          <button type="submit" disabled={busy}>{busy ? 'Confirming…' : emailChange ? 'Confirm email change' : signInLink ? 'Sign in and continue' : 'Confirm email and continue'}</button>
        </form>
      </section>
    );
  }

  if (mode === 'request' || mode === 'sent') {
    return (
      <section className="public-page parent-access-page">
        <h1>Manage registrations</h1>
        {mode === 'sent' ? (
          <>
            <p role="status">If this email matches a registration, a link will arrive shortly. Check your inbox and junk folder.</p>
            <button type="button" className="button-secondary" onClick={() => setMode('request')}>Use another email</button>
          </>
        ) : (
          <>
            <p>Get a sign-in link at the email address you registered with. No password needed.</p>
            <p>Can’t access that inbox, or entered the wrong address? <a href={`mailto:${CLUB_EMAIL}?subject=Trials%20registration`}>Contact the club</a> for help.</p>
            {error ? <p role="alert">{error}</p> : null}
            <form onSubmit={(event) => void requestLink(event)}>
              <p><label htmlFor="parent-access-email">Parent or guardian email</label><input id="parent-access-email" type="email" autoComplete="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} /></p>
              <button type="submit" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
            </form>
          </>
        )}
      </section>
    );
  }

  return (
    <section className="parent-access-page">
      <header className="parent-access-heading">
        <div>
          <h1>Manage registrations</h1>
          <p>Registrations linked to {registrations[0]?.parentEmail}.</p>
        </div>
        <button type="button" className="button-secondary" onClick={() => void signOut()}>Sign out</button>
      </header>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <h2>Player registrations</h2>
      {registrations.map((registration) => {
        const draft = drafts[registration.id] ?? draftFrom(registration);
        const checkoutNeedsRestart = checkoutClosed(registration);
        const eventOver = melbourneDateKey(new Date()) > registration.event.eventDate;
        const editingClosed = registration.status === 'PENDING' || registration.status === 'PAID' ||
          registration.event.status !== 'OPEN' || registration.checkedInAt !== null || registration.number !== null;
        const message = (slot: Feedback['slot']) => feedback?.id === registration.id && feedback.slot === slot
          ? <p ref={feedbackRef} role={feedback.failed ? 'alert' : 'status'}>{feedback.text}</p>
          : null;
        const invalid = (field: string) => (feedback?.id === registration.id && feedback.fields?.includes(field)) || undefined;
        return (
          <section className="parent-registration" key={registration.id} aria-labelledby={`parent-registration-${registration.id}`}>
            <h3 id={`parent-registration-${registration.id}`}>{registration.playerName} · {registration.event.name}</h3>
            {registration.status === 'PENDING' ? <RegistrationProgress current="pay" /> : null}
            <p>{formatTrialDate(registration.event.eventDate)} · {registration.event.venue} · Number {registration.number ?? 'Not assigned'}</p>
            <p role="status">{registrationStatus(registration)}</p>
            <RegistrationDetails registration={registration} />
            {registration.ticketPath ? <p><Link to={registration.ticketPath}>Open ticket</Link></p> : null}
            {registration.canContinueCheckout ? <p><button type="button" disabled={busyRegistration === registration.id} onClick={() => void continueCheckout(registration)}>Continue to payment</button></p> : null}
            {message('checkout')}
            {eventOver && ['PENDING', 'EXPIRED', 'FAILED'].includes(registration.status) ? <p>This trial is over, so you can’t pay for it now. Contact the club if you need help.</p> : null}
            {checkoutNeedsRestart && !eventOver && registration.event.status === 'OPEN' && !registration.canContinueCheckout
              ? <p>Contact the club to get a new payment link for this registration.</p>
              : null}
            {registration.canEdit ? (
              <form onSubmit={(event) => void saveRegistration(registration.id, event)}>
                <fieldset className="form-group" disabled={busyRegistration === registration.id}>
                  <legend>Update registration</legend>
                  <p><label htmlFor={`first-name-${registration.id}`}>Player first name</label><input id={`first-name-${registration.id}`} aria-invalid={invalid('playerFirstName')} required maxLength={80} value={draft.playerFirstName} onChange={(event) => updateDraft(registration.id, 'playerFirstName', event.target.value)} /></p>
                  <p><label htmlFor={`last-name-${registration.id}`}>Player last name</label><input id={`last-name-${registration.id}`} aria-invalid={invalid('playerLastName')} required maxLength={80} value={draft.playerLastName} onChange={(event) => updateDraft(registration.id, 'playerLastName', event.target.value)} /></p>
                  {registration.ageFlagged
                    ? <p>The club is checking this player’s age, so contact them to change the date of birth.</p>
                    : <p><label htmlFor={`date-of-birth-${registration.id}`}>Player date of birth</label><input id={`date-of-birth-${registration.id}`} type="date" autoComplete="off" aria-invalid={invalid('dateOfBirth')} required value={draft.dateOfBirth} onChange={(event) => updateDraft(registration.id, 'dateOfBirth', event.target.value)} /></p>}
                  <p>
                    <label htmlFor={`association-${registration.id}`}>Member association</label>
                    <select id={`association-${registration.id}`} aria-invalid={invalid('memberAssociation')} required value={draft.memberAssociation} onChange={(event) => updateDraft(registration.id, 'memberAssociation', event.target.value)}>
                      {associations.some((association) => association.name === draft.memberAssociation) ? null : <option value={draft.memberAssociation}>{draft.memberAssociation}</option>}
                      {associations.map((association) => <option key={association.id} value={association.name}>{association.name}</option>)}
                    </select>
                  </p>
                  <p><label htmlFor={`parent-name-${registration.id}`}>Parent or guardian name</label><input id={`parent-name-${registration.id}`} aria-invalid={invalid('parentName')} required maxLength={120} value={draft.parentName} onChange={(event) => updateDraft(registration.id, 'parentName', event.target.value)} /></p>
                  <p><label htmlFor={`parent-mobile-${registration.id}`}>Parent or guardian mobile</label><input id={`parent-mobile-${registration.id}`} aria-invalid={invalid('parentMobile')} type="tel" required maxLength={20} value={draft.parentMobile} onChange={(event) => updateDraft(registration.id, 'parentMobile', event.target.value)} /></p>
                  {([['First', 'rank1Position'], ['Second', 'rank2Position'], ['Third', 'rank3Position']] as const).map(([label, field]) => (
                    <p key={field}>
                      <label htmlFor={`${field}-${registration.id}`}>{label} position{field === 'rank1Position' ? ' (required)' : ' (optional)'}</label>
                      <select id={`${field}-${registration.id}`} aria-invalid={invalid(field)} required={field === 'rank1Position'} value={draft[field] ?? ''} onChange={(event) => updateDraft(registration.id, field, (event.target.value || null) as RegistrationDraft[typeof field])}>
                        {field !== 'rank1Position' ? <option value="">No preference</option> : <option value="">Choose a first position</option>}
                        {POSITIONS.map((position) => <option key={position} value={position}>{POSITION_LABELS[position]}</option>)}
                      </select>
                    </p>
                  ))}
                  <p><label htmlFor={`extra-games-${registration.id}`}><input id={`extra-games-${registration.id}`} type="checkbox" checked={draft.optInExtraPositions} onChange={(event) => updateDraft(registration.id, 'optInExtraPositions', event.target.checked)} /> Open to extra games outside my chosen positions</label></p>
                </fieldset>
                <button type="submit" disabled={busyRegistration === registration.id}>Save changes</button>
              </form>
            ) : editingClosed
              ? <p>Editing has closed. Contact the club if you need to make a correction.</p>
              : registration.status === 'WITHDRAWN' ? null
                : <p>This registration is inactive. Contact the club if it should still be active.</p>}
            {registration.canWithdraw ? <button type="button" className="button-secondary" disabled={busyRegistration === registration.id} onClick={() => void withdraw(registration)}>Withdraw registration</button> : null}
            {message('actions')}
          </section>
        );
      })}
      <section aria-labelledby="parent-email-change-heading">
        <h2 id="parent-email-change-heading">Parent or guardian email</h2>
        <p>After you confirm a new address, all registrations linked to the current one will use it.</p>
        <form onSubmit={(event) => void changeEmail(event)}>
          <p><label htmlFor="parent-new-email">New email address</label><input id="parent-new-email" type="email" autoComplete="email" required maxLength={320} value={newEmail} onChange={(event) => setNewEmail(event.target.value)} /></p>
          <button type="submit" className="button-secondary" disabled={busy || !newEmail.trim()}>Send confirmation link</button>
        </form>
        {feedback?.id === 'email-change' ? <p ref={feedbackRef} role={feedback.failed ? 'alert' : 'status'}>{feedback.text}</p> : null}
      </section>
      {simulation ? (
        <section className="message-confirmation" aria-labelledby="test-payment-heading">
          <h2 id="test-payment-heading">Test payment simulation</h2>
          <p>No real payment will be taken. Don’t enter card details.</p>
          <button type="button" disabled={busy} onClick={() => void simulatePayment()}>{busy ? 'Simulating payment…' : 'Simulate successful payment'}</button>
        </section>
      ) : null}
    </section>
  );
}
