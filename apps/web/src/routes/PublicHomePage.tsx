import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PublicTrialDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { formatFee } from '../formatFee';
import { formatTrialDate } from '../formatTrialDate';
import { CLUB_EMAIL } from '../SiteNavigation';

const CHISHOLM_HOME = 'https://chisholmnetball.com/';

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
            <p>After you submit, check the parent or guardian email and follow the confirmation link. Then finish secure Checkout. Registration is complete only after payment is confirmed. Use <Link to="/manage-registration">Manage registrations</Link> to view sibling registrations or continue a pending payment.</p>
          </section>
          {/* State only what the code enforces, and keep it in step with the Privacy notice. */}
          <section className="home-privacy" aria-labelledby="home-privacy-heading">
            <h2 id="home-privacy-heading">Privacy &amp; Child Data Protection</h2>
            <ul>
              <li><strong>You confirm it.</strong> A registration needs the emailed link and the player’s date of birth within one hour, or it’s deleted.</li>
              <li><strong>Less on show on the day.</strong> Check-in volunteers don’t see dates of birth or parent contact details.</li>
              <li><strong>Card details go to Stripe.</strong> We don’t store them.</li>
              <li><strong>No ads or tracking.</strong> We don’t use advertising, analytics or tracking tools.</li>
              <li><strong>Not kept forever.</strong> Registration details are removed or anonymised four years after the event, or after 30 days if unpaid. Sent emails and backups are handled separately.</li>
            </ul>
            <p>Parents and players: sign in with the email used to register to see your registration details, and to change them while registration is open. We email you a link, so there’s no password.</p>
            <p><Link to="/manage-registration">Sign in to Manage registrations</Link></p>
            <p>After registration closes, email the club to correct something.</p>
            <p><a href={`mailto:${CLUB_EMAIL}?subject=Privacy%20request`}>Email {CLUB_EMAIL}</a></p>
            <p><Link to="/privacy">Read the full Privacy notice</Link></p>
          </section>
        </div>
      </div>
    </main>
  );
}
