import { Link } from 'react-router-dom';

export function AdminHelpPage() {
  return (
    <article className="admin-help-page">
      <h1>Admin help</h1>
      <p>From setting up a trial to trial day, with links to each screen.</p>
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
        <p>Before opening registration, set the event date, arrival time, game start, finish, courts and position minimums. Arrival time is when players should get there; game start is when rounds begin.</p>
        <p><Link to="/admin/events">Open events</Link> · <Link to="/admin/registrations">View registration totals</Link></p>
        <p>The registration overview compares paid totals with past events in the same division and section, at the same time before each trial. Current paid withdrawals are shown separately; past totals include players who paid and later withdrew. A low count can help you decide whether to promote the event.</p>
        <p>Use the event roster and Needs attention list to check registrations, messages and planner problems. Registration is complete once an authorised person confirms the details, the parent confirms the emailed link with the player’s date of birth, and payment is confirmed. Verifying an email shows the person can use that inbox, not that they’re the guardian.</p>
      </section>

      <section id="planning-and-printing" aria-labelledby="planning-help-heading">
        <h2 id="planning-help-heading">Planning and printing</h2>
        <p>The planner only uses checked-in players. Generate a draft, check its warnings and preview, then publish it to make it the live schedule.</p>
        <p><Link to="/admin/events">Open event planning tools</Link></p>
        <p>Choose the selector sheet position order when you generate a draft. By default it’s GS–GK down Team A and GK–GS down Team B. You can reverse that or use GS–GK on both sides. Round handouts list who isn’t playing that round.</p>
        <p>When you drag players in a round, green means a court position, amber means swapping with a resting player and red is the Not playing area. If you can’t drag, use the player and destination menus.</p>
        <p>Player Statistics shows Position 1/2/3 assignments and chosen positions beside each player. You can sort any column; phones show a card for each player. Direct opponents are GS–GK, GA–GD, WA–WD and C–C only. Unique opponent games counts appearances against opponents faced once. Repeat-opponent games counts every appearance against opponents faced more than once. Together they equal Games. Player Reference keeps Player and Number in view while you scroll, and has its own print/PDF view.</p>
        <p><Link to="/admin/audit-log">Open Club audit log</Link> to see who changed what in events still on record. Filter by event to follow Admin, registration, payment review, message and planner actions.</p>
        <p>Use <strong>Round handouts</strong> to print one round per page so players can find their court, position and team. Choose portrait or landscape to suit the number of courts. Selector sheets are for selectors and print one court per page.</p>
      </section>

      <section id="communications" aria-labelledby="communications-help-heading">
        <h2 id="communications-help-heading">Communications</h2>
        <p>Event communications, inside an event, messages that event's families. Filter, choose people, then preview the final list before sending or scheduling. The preview is your last chance to check who gets it.</p>
        <p>To message member association contacts about one or more events, use Communications in the top menu.</p>
        <p><Link to="/admin/communications">Open Communications</Link></p>
        <p>Templates use the fields beside the message editor. Use <code>{'{{playerNames}}'}</code> when a parent may have more than one player. Schedules use Melbourne time. If plans change, cancel a scheduled message before it starts sending.</p>
      </section>

      <section id="settings-and-access" aria-labelledby="settings-help-heading">
        <h2 id="settings-help-heading">Settings and Admin access</h2>
        <p><Link to="/admin/settings">Open Settings</Link> to manage Admin access, edit the automatic confirmation and reminder emails, check the fixed 24-hour reminder timing, and manage the Infisical connection (Infisical stores the app’s keys).</p>
        <p>Stripe and Gmail credentials are managed in Infisical and can’t be edited here. The Universal Auth ID and secret stay in the server’s secret settings. Reminder timing counts back from the event’s arrival time, not a set clock time; keep the reminder job running at least every 15 minutes.</p>
        <p>Invite a committee member once. After their first sign-in, they can request their own links. Sign-in links work once and expire, so each Admin needs their email to sign in.</p>
      </section>

      <section id="privacy" aria-labelledby="privacy-help-heading">
        <h2 id="privacy-help-heading">Privacy and records</h2>
        <p>Use player history only to look for possible matches between registrations. Check each match yourself; the app doesn’t merge people or create permanent player profiles.</p>
        <p>A registration not confirmed with the emailed link and the player’s date of birth within one hour is deleted. Confirmed but unpaid registrations have personal details removed after 30 days. Registration details for completed events are kept for four calendar years after the event. Keep required financial records separately.</p>
        <p>If personal information goes to the wrong person, is lost or is accessed without permission, follow the <Link to="/admin/help/data-breach">data breach response plan</Link> straight away.</p>
      </section>
    </article>
  );
}
