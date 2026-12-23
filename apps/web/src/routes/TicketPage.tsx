import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { TicketDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { formatTrialDate } from '../formatTrialDate';

export function TicketPage({ client, token }: { client: Client; token: string }) {
  const [ticket, setTicket] = useState<TicketDTO | null>(null);
  const [failure, setFailure] = useState<'missing' | 'unavailable' | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setFailure(null);
    client
      .getTicket(token)
      .then((loaded) => { if (active) setTicket(loaded); })
      .catch((reason: { status?: number }) => { if (active) setFailure(reason.status === 404 ? 'missing' : 'unavailable'); });
    return () => { active = false; };
  }, [client, token, attempt]);

  if (failure === 'missing') return (
    <section className="public-page">
      <h1>Ticket not found</h1>
      <p role="alert">We couldn’t find this ticket. Check the link in your confirmation email. Tickets stop showing a week after the trial.</p>
      <p><Link to="/manage-registration">Manage registrations</Link></p>
    </section>
  );
  if (failure) return (
    <section className="public-page">
      <h1>We couldn’t load your ticket</h1>
      <p role="alert">Check your connection, then try again. Your registration isn’t affected.</p>
      <button type="button" onClick={() => setAttempt((count) => count + 1)}>Try again</button>
    </section>
  );
  if (!ticket) return <p role="status">Loading your ticket…</p>;

  return (
    <section className="public-page">
      <h1>{ticket.playerName}</h1>
      <p>{ticket.event.name}</p>
      {ticket.event.eventDate ? <p>{formatTrialDate(ticket.event.eventDate)}</p> : null}
      {ticket.event.startTime ? <p>Arrival time {ticket.event.startTime}</p> : null}
      {ticket.event.gameStartTime ? <p>Start time {ticket.event.gameStartTime}</p> : null}
      {ticket.event.venue ? <p>{ticket.event.venue}</p> : null}
      {ticket.bibNumber ? <p>Number {ticket.bibNumber}</p> : null}
      <img className="ticket-qr" src={ticket.qrCode} alt={`Check-in QR code for ${ticket.playerName}`} />
      <p>Show this QR code to a volunteer when you check in. It is a bearer code, so don’t share it with other people.</p>
      <p><a href={client.ticketCalendarUrl(token)} download>Download trial calendar invite</a></p>
      <p><Link to="/manage-registration">Manage registrations</Link></p>
    </section>
  );
}
