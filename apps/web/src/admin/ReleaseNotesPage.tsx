import { Link } from 'react-router-dom';
import { releaseNoteDate, releaseNotes } from './release-notes';

export function ReleaseNotesPage() {
  return (
    <article className="admin-help-page release-notes-page">
      <Link className="release-notes-back-link" to="/admin/help">Back to Admin help</Link>
      <h1>Release notes</h1>
      <p className="release-notes-intro">Recent operator-visible changes, grouped by release and kept separate from the task guide.</p>
      <ol className="release-notes-list">
        {releaseNotes.map((release) => (
          <li key={release.date}>
            <article>
              <h2>{release.title}</h2>
              <p className="release-note-date"><time dateTime={release.date}>{releaseNoteDate(release.date)}</time></p>
              <ul>{release.changes.map((change) => <li key={change}>{change}</li>)}</ul>
            </article>
          </li>
        ))}
      </ol>
    </article>
  );
}
