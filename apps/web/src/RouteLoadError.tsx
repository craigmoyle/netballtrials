import { Link } from 'react-router-dom';

export function RouteLoadError() {
  return (
    <main className="app-load-error">
      <div role="alert">
        <h1>This page didn’t load</h1>
        <p>Reload the page. If it still fails, return to the upcoming trials page or your Admin Events page.</p>
      </div>
      <div className="app-load-error-actions">
        <button type="button" className="button-primary" onClick={() => window.location.reload()}>Reload page</button>
        <Link to="/">Upcoming trials</Link>
        <Link to="/admin/events">Admin Events</Link>
      </div>
    </main>
  );
}
