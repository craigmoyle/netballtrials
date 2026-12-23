import { Link } from 'react-router-dom';

export function AdminHelpPage() {
  return (
    <article className="admin-help-page">
      <h1>Admin help</h1>
      <p>Run a trial from setup through trial day. Each section links to the screen you need.</p>
      <nav aria-label="Help topics">
        <a href="#events-and-registrations">Events and registrations</a>
        <a href="#planning-and-printing">Planning and printing</a>
        <a href="#communications">Communications</a>
        <a href="#settings-and-access">Settings and staff access</a>
        <a href="#privacy">Privacy and records</a>
        <Link to="/admin/help/data-breach">Data breach plan</Link>
        <Link to="/admin/help/release-notes">Release notes</Link>
      </nav>

      <section id="events-and-registrations" aria-labelledby="events-help-heading">
        <h2 id="events-help-heading">Events and registrations</h2>
        <p>Set the event date, arrival time, game start, finish, courts and position minimums before opening registration. Arrival time is when players should get there; game start is when rounds begin.</p>
        <p><Link to="/admin/events">Open events</Link> · <Link to="/admin/registrations">View registration totals</Link></p>
        <p>The registration overview compares paid totals with previous events in the same division and section at the same time before each trial. Current paid withdrawals are shown separately; historical totals include payments from players who later withdrew. A low count against that history can help decide whether to promote the event.</p>
        <p>Use the event roster and Needs attention queue to check registrations, messages and planner exceptions. Registration is complete after an authorised person confirms the details, the parent confirms the emailed link with the player’s date of birth, and payment is confirmed. Email verification proves control of the inbox, not guardianship.</p>
      </section>

      <section id="planning-and-printing" aria-labelledby="planning-help-heading">
        <h2 id="planning-help-heading">Planning and printing</h2>
        <p>Only checked-in players are available to the planner. Generate a draft, review its warnings and preview, then publish it to make it the active schedule.</p>
        <p><Link to="/admin/events">Open event planning tools</Link></p>
        <p>Choose the selector-sheet position order when generating a draft. The default runs GS–GK down Team A and GK–GS down Team B. You can reverse that order or use GS–GK on both sides. Round handouts list players who are not playing that round.</p>
        <p>When editing a round, dragging uses different target colours: green for a court position, amber for replacing a resting player and red for the explicit Not playing zone. Use the player and destination menus if drag is not available.</p>
        <p>Player Statistics shows Position 1/2/3 assignments and chosen positions beside each player. Columns are sortable and phone layouts use readable player cards. Direct opponents pair GS–GK, GA–GD, WA–WD and C–C only. Unique opponent games counts appearances against opponents faced once. Repeat-opponent games counts every appearance against opponents faced more than once. Together they equal Games. Player Reference keeps Player and Number visible while scrolling and has a dedicated print/PDF view.</p>
        <p><Link to="/admin/audit-log">Open Club audit log</Link> to review attributable changes across retained events. Filter by event to trace Admin, registration, payment review, communication and planner actions.</p>
        <p>Use <strong>Round handouts</strong> for one complete round per printed sheet so players can find their court, position and team. Choose portrait or landscape to fit your court count. Selector sheets are different: they are for selectors and print one court per page.</p>
      </section>

      <section id="communications" aria-labelledby="communications-help-heading">
        <h2 id="communications-help-heading">Communications</h2>
        <p>Event communications, inside an event, message that event's families. Filter, select recipients, then preview the final list before sending or scheduling. The preview is the last chance to check who will receive the message.</p>
        <p>Message member association contacts from Communications in the top menu, which can cover one or more events.</p>
        <p><Link to="/admin/communications">Open Communications</Link></p>
        <p>Templates use the fields beside the message editor. Use <code>{'{{playerNames}}'}</code> when one parent may have more than one registered player. Schedules use Australia/Melbourne time. Cancel a scheduled message before it starts if plans change.</p>
      </section>

      <section id="settings-and-access" aria-labelledby="settings-help-heading">
        <h2 id="settings-help-heading">Settings and Admin access</h2>
        <p><Link to="/admin/settings">Open Settings</Link> to manage Admin access, edit automatic confirmation and event reminder copy, review the fixed 24-hour reminder timing, and manage the non-secret Infisical connection.</p>
        <p>Stripe and Gmail credentials are managed in Infisical and are not editable here. Universal Auth credentials stay in deployment secret settings. Reminder timing is a lead window, not a clock time; keep the scheduled job running at least every 15 minutes.</p>
        <p>Invite a committee member once. After their initial sign-in, they can request their own links. Sign-in links are single-use and expire; each Admin needs access to their email inbox to sign in.</p>
      </section>

      <section id="privacy" aria-labelledby="privacy-help-heading">
        <h2 id="privacy-help-heading">Privacy and records</h2>
        <p>Use player history only to review possible matches across event registrations. Verify a match yourself; the app does not merge people or create permanent player profiles.</p>
        <p>A registration not confirmed with the emailed link and the player’s date of birth within one hour is deleted. Confirmed but unpaid submissions are anonymised after 30 days. Completed event registration data is retained for four calendar years after the event. Keep required financial records separately.</p>
        <p>If personal information goes to the wrong person, is lost or is accessed without permission, follow the <Link to="/admin/help/data-breach">data breach response plan</Link> straight away.</p>
      </section>
    </article>
  );
}
