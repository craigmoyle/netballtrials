import { useEffect, useState, type FormEvent } from 'react';
import type { AutomaticEmailSettingsDTO, IntegrationStatusDTO } from '@netball-trials/types';
import { reminderTimingPreview } from './reminderTiming';
import { ApiError, type ApiClient as Client } from '../api/client';
import { HelpTip } from './HelpTip';
import { emailPreview } from './automatic-email-preview';
import { TestEmailOutboxPanel } from './TestEmailOutboxPanel';
import { StaffAccessPage } from './StaffAccessPage';
import { useUnsavedWarning } from '../useUnsavedSignOut';

export function SettingsPage({ client }: { client: Client }) {
  const [settings, setSettings] = useState<IntegrationStatusDTO | null>(null);
  const [automaticEmail, setAutomaticEmail] = useState<AutomaticEmailSettingsDTO | null>(null);
  const [testIntegrationsEnabled, setTestIntegrationsEnabled] = useState(false);
  const [infisicalApiUrl, setInfisicalApiUrl] = useState('https://us.infisical.com');
  const [infisicalProjectId, setInfisicalProjectId] = useState('');
  const [infisicalEnvironment, setInfisicalEnvironment] = useState('');
  const [infisicalSecretPath, setInfisicalSecretPath] = useState('/');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ form: 'infisical' | 'email'; failed: boolean; text: string } | null>(null);
  const [emailEdited, setEmailEdited] = useState(false);
  const [infisicalEdited, setInfisicalEdited] = useState(false);
  useUnsavedWarning(emailEdited || infisicalEdited, 'You have unsaved settings. Leave without saving?');
  const outcome = (form: 'infisical' | 'email') => result?.form === form
    ? <p role={result.failed ? 'alert' : 'status'}>{result.text}</p>
    : null;

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [loaded, loadedEmail] = await Promise.all([client.getIntegrationSettings(), client.getAutomaticEmailSettings()]);
      setSettings(loaded);
      setAutomaticEmail(loadedEmail);
      setTestIntegrationsEnabled(loaded.mode === 'infisical' && loaded.infisical.environment?.trim().toLowerCase() === 'test');
      if (loaded.infisical.configured) {
        setInfisicalApiUrl(loaded.infisical.apiUrl ?? 'https://us.infisical.com');
        setInfisicalProjectId(loaded.infisical.projectId ?? '');
        setInfisicalEnvironment(loaded.infisical.environment ?? '');
        setInfisicalSecretPath(loaded.infisical.secretPath ?? '/');
      }
    } catch {
      setError('Could not load the connection settings. Try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [client]);

  async function saveInfisical(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!infisicalProjectId.trim() || !infisicalEnvironment.trim() || !infisicalSecretPath.trim() || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const updated = await client.updateInfisicalConnection({
        apiUrl: infisicalApiUrl,
        projectId: infisicalProjectId.trim(),
        environment: infisicalEnvironment.trim(),
        secretPath: infisicalSecretPath.trim(),
      });
      setSettings(updated);
      setInfisicalEdited(false);
      setResult({ form: 'infisical', failed: false, text: 'Infisical connection verified and saved. The Universal Auth ID and secret are still set on the server.' });
    } catch {
      setResult({ form: 'infisical', failed: true, text: 'Could not verify or save Infisical settings. Check what the server’s Infisical sign-in (its “machine identity”) can access, and that both STRIPE_INTEGRATION and GMAIL_INTEGRATION exist at the chosen path.' });
    } finally {
      setBusy(false);
    }
  }

  async function saveAutomaticEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!automaticEmail || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const { updatedAt: _updatedAt, ...input } = automaticEmail;
      setAutomaticEmail(await client.updateAutomaticEmailSettings(input));
      setEmailEdited(false);
      setResult({ form: 'email', failed: false, text: 'Automatic email settings saved. Emails already queued or sent keep their old wording.' });
    } catch (reason) {
      const text = reason instanceof ApiError && reason.message === 'invalid_email_template'
        ? `Check the fields in ${reason.fields?.join(', ') || 'the email templates'}. Required event details must stay in the message.`
        : 'Could not save automatic email settings. Check the message fields and try again.';
      setResult({ form: 'email', failed: true, text });
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p role="status">Loading site settings…</p>;

  return (
    <section className="site-settings-page">
      <h1>Settings</h1>
      <p>Manage Admin access and connections to other services. Set dates, fees and eligibility on each event.</p>
      <StaffAccessPage client={client} />
      {error ? <p role="alert">{error}</p> : null}
      {settings?.mode === 'fake' ? (
        <p className="message-confirmation">This test setup uses fake payment and email services. Real credentials and Infisical settings are disabled here. Set them up on the live API server.</p>
      ) : null}
      {settings?.mode === 'environment' ? (
        <section className="site-settings-section" aria-labelledby="infisical-integration-heading">
          <h2 id="infisical-integration-heading">Infisical secret manager</h2>
          <p>Infisical isn’t turned on for this server, so you can’t edit the connection here. To turn it on, set these four variables on the API service: <code>INFISICAL_UNIVERSAL_AUTH_CLIENT_ID</code>, <code>INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET</code>, <code>INFISICAL_PROJECT_ID</code> and <code>INFISICAL_ENVIRONMENT</code>.</p>
          <p>Keep the Universal Auth client ID and secret in your host’s secret settings, not in this form. After setting these on the live server, restart or redeploy the API. You can then change the Infisical region, project, environment and secret path here.</p>
        </section>
      ) : null}
      {settings?.mode === 'infisical' ? (
        <section className="site-settings-section" aria-labelledby="infisical-integration-heading">
          <h2 id="infisical-integration-heading">Infisical secret manager</h2>
          <p>Infisical is the service that stores the app’s Stripe and Gmail keys. The region, project, environment and path aren’t secret, so they’re saved here. The server’s own sign-in to Infisical (its Universal Auth client ID and secret) stays in the server’s secret settings. It’s never shown or stored in the app’s database.</p>
          <p>{settings.infisical.connected ? 'Connected to Infisical.' : 'Can’t connect to Infisical with these settings. Update them below to reconnect.'}</p>
          <p>Stripe and Gmail credentials are managed in Infisical, not on this page.</p>
          {settings.infisical.connected ? <p>Stripe credentials: {settings.stripe.configured ? 'configured' : 'missing'}. Gmail OAuth credentials: {settings.gmail.configured ? 'configured' : 'missing'}.</p> : null}
          {settings.infisical.connected && (settings.stripe.updatedAt || settings.gmail.updatedAt) ? <p>Credentials last changed in Infisical: {[
            ['Stripe', settings.stripe.updatedAt], ['Gmail', settings.gmail.updatedAt],
          ].filter(([, at]) => at).map(([name, at]) => `${name} ${new Date(at!).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', timeZoneName: 'short' })}`).join('; ')}. A changed credential takes effect after the next deploy or restart.</p> : null}
          {settings.infisical.updatedAt ? <p>Infisical settings last updated {new Date(settings.infisical.updatedAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', timeZoneName: 'short' })}.</p> : null}
          <form onSubmit={(event) => void saveInfisical(event)} onChange={() => setInfisicalEdited(true)}>
            <label htmlFor="infisical-api-url">Infisical Cloud region</label>
            <select id="infisical-api-url" value={infisicalApiUrl} disabled={busy} onChange={(event) => setInfisicalApiUrl(event.target.value)}>
              <option value="https://us.infisical.com">United States</option>
              <option value="https://eu.infisical.com">Europe</option>
            </select>
            <label htmlFor="infisical-project-id">Project ID</label>
            <input id="infisical-project-id" aria-describedby="infisical-project-id-help" value={infisicalProjectId} maxLength={200} disabled={busy} onChange={(event) => setInfisicalProjectId(event.target.value)} />
            <p id="infisical-project-id-help" className="template-field-help">Infisical’s ID for this app’s project. It’s in the project’s settings.</p>
            <label htmlFor="infisical-environment">Environment slug</label>
            <input id="infisical-environment" aria-describedby="infisical-environment-help" value={infisicalEnvironment} maxLength={100} disabled={busy} onChange={(event) => setInfisicalEnvironment(event.target.value)} />
            <p id="infisical-environment-help" className="template-field-help">Infisical’s short name for an environment, such as test or prod.</p>
            <label htmlFor="infisical-secret-path">Secret path</label>
            <input id="infisical-secret-path" aria-describedby="infisical-secret-path-help" value={infisicalSecretPath} maxLength={500} disabled={busy} onChange={(event) => setInfisicalSecretPath(event.target.value)} />
            <p id="infisical-secret-path-help" className="template-field-help">The folder in Infisical that holds the keys. / means the top folder.</p>
            <button type="submit" disabled={busy || !infisicalProjectId.trim() || !infisicalEnvironment.trim() || !infisicalSecretPath.trim()}>{busy ? 'Testing connection…' : 'Test connection and save'}</button>
            {outcome('infisical')}
          </form>
        </section>
      ) : null}
      <section className="site-settings-section" aria-labelledby="payment-reminder-heading">
        <h2 id="payment-reminder-heading">Automatic payment reminders</h2>
        <p>Unpaid registrations with a verified email get reminders {automaticEmail ? (automaticEmail.reminderLeadHours === 1 ? '1 hour' : `${automaticEmail.reminderLeadHours} hours`) : '24 hours'} and {automaticEmail ? (automaticEmail.finalReminderLeadHours === 1 ? '1 hour' : `${automaticEmail.finalReminderLeadHours} hours`) : '1 hour'} before arrival time. Siblings with the same parent email are grouped, so each household gets one reminder each time.</p>
        <p>Paid registrations don’t get them. If the payment page can’t be created for the final payment reminder, the parent is warned without a broken link and the club mailbox gets safe error details.</p>
      </section>
      <section className="site-settings-section automatic-email-settings" aria-labelledby="automatic-email-heading">
        <div className="admin-page-title-row"><h2 id="automatic-email-heading">Automatic email messages</h2><HelpTip label="Confirmation and reminder emails">Sent after payment and before a trial. Ticket links, the QR code and calendar file are always kept.</HelpTip></div>
        <p>Use the listed fields to add event and player details.</p>
        {automaticEmail ? (
          <form onSubmit={(event) => void saveAutomaticEmail(event)} onChange={() => setEmailEdited(true)}>
            <fieldset disabled={busy}>
              <legend>Successful registration</legend>
              <p className="template-field-help">Required in the message: <code>{'{{playerName}}'}</code>, <code>{'{{eventName}}'}</code>, <code>{'{{eventDate}}'}</code>, <code>{'{{gameStartTime}}'}</code> and <code>{'{{venue}}'}</code>. Arrival and start times, links to the ticket, the policy and managing the registration, the QR code and the calendar file are added automatically.</p>
              <label htmlFor="confirmation-email-subject">Confirmation subject</label>
              <input id="confirmation-email-subject" maxLength={200} value={automaticEmail.confirmationSubject} onChange={(event) => setAutomaticEmail({ ...automaticEmail, confirmationSubject: event.target.value })} />
              <label htmlFor="confirmation-email-body">Message</label>
              <textarea id="confirmation-email-body" rows={5} maxLength={3000} value={automaticEmail.confirmationBody} onChange={(event) => setAutomaticEmail({ ...automaticEmail, confirmationBody: event.target.value })} />
              <details className="automatic-email-preview">
                <summary>Preview with sample details</summary>
                <p><strong>{emailPreview(automaticEmail, 'confirmation').subject}</strong></p>
                <pre>{emailPreview(automaticEmail, 'confirmation').body}</pre>
                <p>The sent email also has arrival and start times, ticket links, the QR code and a calendar file.</p>
              </details>
            </fieldset>
            <fieldset disabled={busy}>
              <legend>Event reminder</legend>
              <p className="template-field-help">Use <code>{'{{eventName}}'}</code>, <code>{'{{eventDate}}'}</code>, <code>{'{{startTime}}'}</code> and <code>{'{{venue}}'}</code>. The calendar file is added automatically.</p>
              <label htmlFor="reminder-email-subject">Reminder subject</label>
              <input id="reminder-email-subject" maxLength={200} value={automaticEmail.reminderSubject} onChange={(event) => setAutomaticEmail({ ...automaticEmail, reminderSubject: event.target.value })} />
              <label htmlFor="reminder-email-body">Message</label>
              <textarea id="reminder-email-body" rows={4} maxLength={3000} value={automaticEmail.reminderBody} onChange={(event) => setAutomaticEmail({ ...automaticEmail, reminderBody: event.target.value })} />
              <details className="automatic-email-preview">
                <summary>Preview with sample details</summary>
                <p><strong>{emailPreview(automaticEmail, 'reminder').subject}</strong></p>
                <pre>{emailPreview(automaticEmail, 'reminder').body}</pre>
              </details>
              <div className="automatic-email-label-row"><label htmlFor="reminder-lead-hours">Send first reminder (hours before arrival time)</label><HelpTip label="Reminder timing">Event details go to paid families, and the first payment reminder goes to unpaid families, once arrival time is this many hours away. Keep the reminder job running at least every 15 minutes. An email can go up to 15 minutes after that point.</HelpTip></div>
              <input id="reminder-lead-hours" type="number" min={1} max={168} step={1} value={automaticEmail.reminderLeadHours} onChange={(event) => setAutomaticEmail({ ...automaticEmail, reminderLeadHours: Number(event.target.value) })} />
              <div className="automatic-email-label-row"><label htmlFor="final-reminder-lead-hours">Send final payment reminder (hours before arrival time)</label><HelpTip label="Final payment reminder">Sent to unpaid families once arrival time is this many hours away. It must be less than the first reminder time.</HelpTip></div>
              <input id="final-reminder-lead-hours" type="number" min={1} max={167} step={1} value={automaticEmail.finalReminderLeadHours} onChange={(event) => setAutomaticEmail({ ...automaticEmail, finalReminderLeadHours: Number(event.target.value) })} />
            </fieldset>
            <p className="template-field-help" aria-live="polite">{reminderTimingPreview(automaticEmail.reminderLeadHours, automaticEmail.finalReminderLeadHours) ?? 'Set the first reminder from 1 to 168 hours, and the final reminder to less than the first.'}</p>
            <button type="submit" disabled={busy || !automaticEmail.confirmationSubject.trim() || !automaticEmail.confirmationBody.trim() || !automaticEmail.reminderSubject.trim() || !automaticEmail.reminderBody.trim() || automaticEmail.reminderLeadHours < 1 || automaticEmail.reminderLeadHours > 168 || automaticEmail.finalReminderLeadHours < 1 || automaticEmail.finalReminderLeadHours >= automaticEmail.reminderLeadHours}>{busy ? 'Saving…' : 'Save automatic email settings'}</button>
            {outcome('email')}
          </form>
        ) : <p role="status">Automatic email settings are unavailable. Reload the page to try again.</p>}
        {automaticEmail?.updatedAt ? <p>Last updated {new Date(automaticEmail.updatedAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', timeZoneName: 'short' })}.</p> : null}
      </section>
      {testIntegrationsEnabled ? <TestEmailOutboxPanel client={client} /> : null}

    </section>
  );
}
