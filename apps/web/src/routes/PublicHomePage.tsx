import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PublicTrialDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { formatFee } from '../formatFee';
import { formatTrialDate } from '../formatTrialDate';
import { CLUB_EMAIL } from '../SiteNavigation';

const CHISHOLM_HOME = 'https://chisholmnetball.com/';

// State only what the code enforces, and keep it in step with the Privacy notice. Icons are 24px stroke paths.
const PRIVACY_POINTS = [
  {
    title: 'Only what trials need',
    icon: 'M9 4h6v3H9z M9 5H6v15h12V5h-3 M9 13l2 2 4-4',
    text: 'We ask for player and parent details to run the trials, and no medical information. There are no ads, analytics or tracking.',
  },
  {
    title: 'Encrypted, with limited access',
    icon: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3',
    text: 'This site uses an encrypted (HTTPS) connection. Full registration details are for committee Admins. Check-in volunteers don’t see dates of birth or parent contacts.',
  },
  {
    title: 'No password to lose',
    icon: 'M4 6h16v12H4z M4 7l8 6 8-6',
    text: 'We email you a sign-in link that works once and expires after 15 minutes. You stay signed in for up to 12 hours.',
  },
  {
    title: 'Payments through Stripe',
    icon: 'M3 6h18v12H3z M3 10h18 M7 15h4',
    text: 'You enter card details on Stripe’s payment page. The club’s system never receives or stores them.',
  },
  {
    title: 'Old details are cleared',
    icon: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8v4l3 2',
    text: 'You have one hour to confirm. If an Admin corrects your email address, the hour starts again. Every five minutes we delete unconfirmed registrations whose time is up. Unpaid: personal details removed after 30 days. Other registrations: personal details removed four years after the event. Payment records, sent emails and backups are kept separately.',
  },
  {
    title: 'You stay in control',
    icon: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M5 20a7 7 0 0 1 14 0',
    text: 'Parents and players can see their registration details. You can edit or withdraw a pending or paid registration while registration is open. This stops once the player checks in or gets a bib number, or when check-in closes. Withdrawing doesn’t erase the record or automatically refund the fee.',
  },
];

export function PublicHomePage({ client }: { client: Client }) {
  const [trials, setTrials] = useState<PublicTrialDTO[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setError(false);
    client.listPublicEvents()
      .then((loaded) => { if (active) setTrials(loaded); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [client, retry]);

  return (
    <main id="main-content" className="public-home-main" tabIndex={-1} aria-labelledby="upcoming-trials-heading">
      <div className="public-home-banner">
        <div className="public-home-banner-inner">
          <p className="public-home-club"><a href={CHISHOLM_HOME}>Chisholm Netball website</a></p>
          <h1 id="upcoming-trials-heading">Upcoming trials</h1>
        </div>
      </div>
      <div className="app-main">
        <div className="public-page">
          {error ? (
            <div role="alert">
              <p>We couldn’t load upcoming trials.</p>
              <button type="button" onClick={() => { setTrials(null); setRetry((count) => count + 1); }}>Try again</button>
            </div>
          ) : trials === null ? (
            <p role="status">Loading upcoming trials…</p>
          ) : trials.length === 0 ? (
            <p>No trials are scheduled right now.</p>
          ) : (
            <ul className="public-trials">
              {trials.map((trial) => (
                <li key={trial.id}>
                  <article className="public-trial">
                    <div>
                      <h2>{trial.name}</h2>
                      <p className="public-trial-category">{trial.division} · {trial.section}</p>
                      <dl className="public-trial-details">
                        <div><dt>Date</dt><dd>{formatTrialDate(trial.eventDate)}</dd></div>
                        <div><dt>Venue</dt><dd>{trial.venue}</dd></div>
                        <div><dt>Arrival time</dt><dd>{trial.startTime}</dd></div>
                        <div><dt>Start time</dt><dd>{trial.gameStartTime}</dd></div>
                        <div><dt>Registration fee</dt><dd>{formatFee(trial.registrationFeeCents, trial.currency)}</dd></div>
                      </dl>
                    </div>
                    <div className="public-trial-action">
                      {trial.status === 'OPEN' && !trial.registrationClosedAt && (!trial.registrationClosesAt || new Date(trial.registrationClosesAt).getTime() > Date.now()) ? (
                        <Link className="public-register-link" to={`/register/${trial.id}`} aria-label={`Register for ${trial.name}`}>Register</Link>
                      ) : (
                        <>
                          <span>Registration closed</span>
                          <Link className="public-register-link" to={`/register/${trial.id}`} aria-label={`View details for ${trial.name}`}>View details</Link>
                        </>
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
          <section aria-labelledby="registration-next-steps-heading">
            <h2 id="registration-next-steps-heading">What happens next</h2>
            <p>After you submit, open the confirmation link we email to the parent or guardian, then pay. You’re registered only once payment is confirmed. Use <Link to="/manage-registration">Manage registrations</Link> to see all your children’s registrations or finish paying.</p>
          </section>
          <section className="home-privacy" aria-labelledby="home-privacy-heading">
            <h2 id="home-privacy-heading">Privacy &amp; security</h2>
            <ul>
              {PRIVACY_POINTS.map(({ title, icon, text }) => (
                <li key={title}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
                  <div>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p><Link to="/manage-registration">Sign in to Manage registrations</Link></p>
            <p>To ask about your information, or correct something after registration closes, email the club.</p>
            <p><a href={`mailto:${CLUB_EMAIL}?subject=Privacy%20request`}>Email {CLUB_EMAIL}</a></p>
            <p><Link to="/privacy">Read the full Privacy notice</Link></p>
          </section>
        </div>
      </div>
    </main>
  );
}
