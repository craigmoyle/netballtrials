import { useEffect, useState } from 'react';
import type { TestEmailOutboxDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';

function sameOriginLinks(text: string): string[] {
  const links = [...text.matchAll(/https?:\/\/[^\s<>]+/g)]
    .map(([url]) => url.replace(/[.,;)]*$/, ''));
  return [...new Set(links.filter((url) => {
    try { return new URL(url).origin === window.location.origin; }
    catch { return false; }
  }))];
}

export function TestEmailOutboxPanel({ client }: { client: Client }) {
  const [messages, setMessages] = useState<TestEmailOutboxDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    setNotice(null);
    try { setMessages(await client.listTestEmailOutbox()); }
    catch { setError('Could not load simulated messages. Try again.'); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, [client]);

  async function copyLink(url: string) {
    setError(null);
    setNotice(null);
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Test email link copied. Send it straight to the person it’s for.');
    } catch { setError('Could not copy the link. Select it from the message above and copy it yourself.'); }
  }

  async function clear() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await client.clearTestEmailOutbox();
      setMessages([]);
    } catch { setError('Could not clear the simulated outbox. Try again.'); }
    finally { setBusy(false); }
  }

  return (
    <section className="site-settings-section test-email-outbox" aria-labelledby="test-email-outbox-heading">
      <h2 id="test-email-outbox-heading">Simulated email outbox</h2>
      <p>Emails to anyone who isn’t a current Admin appear here instead of being sent. Current Admins get real email from the TEST mailbox. Links expire as usual, and messages here disappear after 24 hours.</p>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {loading ? <p role="status">Loading simulated messages…</p> : messages.length === 0 ? <p>No simulated messages.</p> : (
        <>
          <ul>{messages.map((message) => {
            const links = sameOriginLinks(message.body);
            return (
              <li key={message.id}>
                <details>
                  <summary>{message.subject} — {message.to} — {new Date(message.createdAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', timeZoneName: 'short' })}</summary>
                  <pre>{message.body}</pre>
                  {message.htmlPresent ? <p>Includes a formatted (HTML) version.</p> : null}
                  {message.attachmentMetadata?.length ? <div><p>Attachments that would be sent:</p><ul>{message.attachmentMetadata.map((attachment) => <li key={attachment.filename}>{attachment.filename} — {attachment.contentType} — {attachment.sizeBytes.toLocaleString()} bytes</li>)}</ul></div> : null}
                  {message.inlineImageMetadata?.length ? <p>Includes {message.inlineImageMetadata.length} image{message.inlineImageMetadata.length === 1 ? '' : 's'} shown in the email.</p> : null}
                  {links.length > 0 ? <ul aria-label="Links in simulated email">{links.map((url) => <li key={url}><button type="button" className="button-secondary" onClick={() => void copyLink(url)}>Copy test email link</button></li>)}</ul> : null}
                </details>
              </li>
            );
          })}</ul>
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void clear()}>{busy ? 'Clearing…' : 'Clear simulated outbox'}</button>
        </>
      )}
      {!loading && error ? <button type="button" className="button-secondary" disabled={busy} onClick={() => void load()}>Retry</button> : null}
    </section>
  );
}
