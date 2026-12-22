import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { RegistrationStatus, TicketDTO } from '@netball-trials/types';
import { ApiError, type ApiClient as Client } from '../api/client';
import { formatTrialDate } from '../formatTrialDate';
import { RegistrationProgress } from './RegistrationProgress';

export function RegistrationPendingPage({
  client,
  checkoutSessionId,
}: {
  client: Client;
  checkoutSessionId: string;
}) {
  const [status, setStatus] = useState<RegistrationStatus | null>(null);
  const [ticket, setTicket] = useState<TicketDTO | null>(null);
  const [ticketPath, setTicketPath] = useState<string | null>(null);
  const [calendarUrl, setCalendarUrl] = useState<string | null>(null);
  const [error, setError] = useState<'limited' | 'failed' | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    let delay = 3000;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        const result = await client.getRegistrationStatus(checkoutSessionId);
        if (!active) return;
        setStatus(result.status);
        setError(null);
        if (result.status === 'PAID') {
          setTicket(result.ticket ?? null);
          setTicketPath(result.ticketPath ?? null);
          setCalendarUrl(result.calendarUrl ?? null);
        } else if (result.status === 'PENDING') {
          timer = setTimeout(poll, delay);
          delay = Math.min(delay * 2, 15_000);
        }
      } catch (cause) {
        if (!active) return;
        const limited = cause instanceof ApiError && cause.status === 429;
        setError(limited ? 'limited' : 'failed');
        timer = setTimeout(poll, limited ? 60_000 : 5000);
      }
    };

    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [client, checkoutSessionId, retry]);

  if (status === 'PAID') {
    return (
      <section className="public-page">
        <h1>Payment confirmed</h1>
        <RegistrationProgress current="complete" />
        {ticket ? (
          <>
            <p>{ticket.playerName} is registered for {ticket.event.name}.</p>
            <img className="ticket-qr" src={ticket.qrCode} alt={`Check-in QR code for ${ticket.playerName}`} />
            <p>{ticket.event.eventDate ? formatTrialDate(ticket.event.eventDate) : null} · arrival {ticket.event.startTime} · {ticket.event.venue}</p>
            {ticketPath ? <p><Link to={ticketPath}>Open ticket</Link></p> : null}
            {calendarUrl ? <p><a href={calendarUrl} download>Download calendar invite</a></p> : null}
          </>
        ) : (
          <p>Check your email for the QR ticket and calendar invite.</p>
        )}
        <p>Keep the QR code ready for check-in. Don’t share it with anyone else.</p>
        <p><Link to="/manage-registration">Manage registrations</Link></p>
      </section>
    );
  }

  if (status === 'EXPIRED' || status === 'FAILED') {
    return (
      <section className="public-page">
        <h1>Payment not completed</h1>
        <RegistrationProgress current="pay" />
        <p>That Checkout has closed. Open <Link to="/manage-registration">Manage registrations</Link> to continue this registration with a fresh Checkout link, or contact the club.</p>
      </section>
    );
  }

  if (status === 'WITHDRAWN' || status === 'DUPLICATE') {
    return (
      <section className="public-page">
        <h1>Registration inactive</h1>
        <p>This registration is no longer active{status === 'DUPLICATE' ? ' because another event-local registration is retained' : ''}. Contact the club if you need help.</p>
      </section>
    );
  }

  return (
    <section className="public-page">
      <h1>We’re confirming your payment</h1>
      <RegistrationProgress current="pay" />
      <p>Registration isn’t complete until email verification and payment are confirmed. This page updates automatically. Don’t start another payment while it’s pending.</p>
      {error === 'limited' ? <p role="status">Payment checks are busy. We’ll check again in one minute.</p> : null}
      {error === 'failed' ? <p role="alert">We couldn’t check the payment status. You can retry here. Don’t pay again while we’re checking it.</p> : null}
      <button type="button" disabled={error === 'limited'} onClick={() => { setError(null); setRetry((count) => count + 1); }}>Check payment again</button>
      <p><Link to="/manage-registration">Manage registrations</Link></p>
    </section>
  );
}
