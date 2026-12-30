import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { CheckInSummary } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { CHECK_IN_UPDATED_EVENT } from './refresh';
import { ClubLogoLink, SkipToMainLink } from '../SiteNavigation';
import { checkInSessionEnded, SESSION_ENDED } from './session';

export function CheckInLayout({ client }: { client: Client }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [summary, setSummary] = useState<CheckInSummary | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [endFailed, setEndFailed] = useState(false);

  async function endCheckIn() {
    setEndFailed(false);
    try {
      await client.closeCheckInSession();
      navigate('/check-in', { replace: true });
    } catch {
      setEndFailed(true);
    }
  }
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [retry, setRetry] = useState(0);
  const latestRequest = useRef(0);

  useEffect(() => {
    let active = true;
    const load = () => {
      const requestId = ++latestRequest.current;
      const current = () => active && requestId === latestRequest.current;
      setRefreshing(true);
      client
        .checkInSummary()
        .then((loaded) => {
          if (!current()) return;
          if (loaded.closed) navigate('/check-in', SESSION_ENDED);
          else {
            setSummary(loaded);
            setLastUpdated(new Date());
            setRefreshError(false);
          }
        })
        .catch((error) => {
          if (!current()) return;
          if (checkInSessionEnded(error, true)) navigate('/check-in', SESSION_ENDED);
          else setRefreshError(true);
        })
        .finally(() => { if (current()) setRefreshing(false); });
    };
    load();
    const refreshInterval = window.setInterval(load, 15_000);
    window.addEventListener(CHECK_IN_UPDATED_EVENT, load);
    return () => {
      active = false;
      window.clearInterval(refreshInterval);
      window.removeEventListener(CHECK_IN_UPDATED_EVENT, load);
    };
  }, [client, navigate, retry]);

  return (
    <>
      <SkipToMainLink />
      <header className="app-header checkin-header">
        <ClubLogoLink />
        <div className="checkin-context">
          <p className="checkin-session-label">{summary?.adminSession ? 'Admin check-in' : 'Volunteer check-in'}</p>
          <h1>{summary ? summary.eventName : 'Check-in'}</h1>
          {summary ? <p className="checkin-summary">{summary.checkedIn} of {summary.registered} checked in</p> : null}
          {lastUpdated ? <p className="checkin-updated" role={refreshError ? 'status' : undefined}>{refreshing ? 'Updating count…' : refreshError ? `Count may be out of date. Last updated ${lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : `Updated ${lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}{refreshError ? ' ' : ''}{refreshError ? <button type="button" className="button-text" onClick={() => setRetry((count) => count + 1)}>Retry count</button> : null}</p> : refreshError ? <p className="checkin-updated" role="alert">Check-in count unavailable. <button type="button" className="button-text" onClick={() => setRetry((count) => count + 1)}>Retry count</button></p> : null}
        </div>
        <nav className="app-nav" aria-label="Check-in">
          {summary?.adminSession ? <Link to={`/admin/events/${summary.eventId}/operations`}>Event operations</Link> : null}
          {summary?.adminSession ? <Link to={`/admin/events/${summary.eventId}/day-of-registration`}>Add day-of player</Link> : null}
          <Link to="/check-in/scan" aria-current={pathname === '/check-in/scan' ? 'page' : undefined}>Scan</Link>
          <Link to="/check-in/lookup" aria-current={pathname === '/check-in/lookup' ? 'page' : undefined}>Search</Link>
          {summary && !summary.adminSession ? <button type="button" className="button-secondary" onClick={() => void endCheckIn()}>End check-in on this phone</button> : null}
        </nav>
        {endFailed ? <p role="alert">Couldn’t end check-in. Check the connection, then try again.</p> : null}
      </header>
    </>
  );
}
