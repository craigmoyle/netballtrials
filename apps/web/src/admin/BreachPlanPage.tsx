import { Link } from 'react-router-dom';
import { CLUB_EMAIL } from '../SiteNavigation';

const OAIC_BREACH_FORM = 'https://webform.oaic.gov.au/prod?entitytype=DBN&layoutcode=DataBreachWF';
const SERVER_STEPS = 'https://github.com/craigmoyle/netballtrials/blob/main/deploy/vps/README.md#breach-containment';

// Roles only, never names or phone numbers: the site's JavaScript and the repository are public.
export function BreachPlanPage() {
  return (
    <article className="admin-help-page breach-plan-page">
      <Link className="release-notes-back-link no-print" to="/admin/help">Back to Admin help</Link>
      <h1>Data breach response plan</h1>
      <p>Draft for committee approval. Not legal advice. <strong>Print a copy and keep it somewhere safe</strong>: the app or the club mailbox may be what’s breached.</p>
      <p><button type="button" className="no-print button-secondary" onClick={() => window.print()}>Print plan / PDF</button></p>

      <section aria-labelledby="breach-what-heading">
        <h2 id="breach-what-heading">What counts</h2>
        <p>Personal information the region holds is seen by, sent to or lost to someone who shouldn’t have it. For example:</p>
        <ul>
          <li>an email to the wrong family, or showing other families’ addresses</li>
          <li>a lost selector sheet, laptop or volunteer phone</li>
          <li>someone else getting into the club mailbox, an Admin’s mailbox, Stripe or the server</li>
          <li>the physio’s notes going astray, if any are kept</li>
        </ul>
        <p>If you’re not sure, treat it as a breach and report it.</p>
      </section>

      <section aria-labelledby="breach-roles-heading">
        <h2 id="breach-roles-heading">Who does what</h2>
        <p><strong>Anyone who spots one tells the response lead straight away.</strong> Don’t investigate alone, and don’t delete anything that shows what happened.</p>
        <dl>
          <dt>Response lead: a committee member</dt>
          <dd>Runs the response, decides whether to notify and reports to the committee. Backup: another committee member.</dd>
          <dt>Technical lead: whoever operates the trials server</dt>
          <dd>Contains the breach, saves the evidence and finds what was exposed. Backup: a second person with server access.</dd>
          <dt>Communications: a committee Admin</dt>
          <dd>Writes to families and answers them from {CLUB_EMAIL}. Backup: another Admin.</dd>
        </dl>
      </section>

      <section aria-labelledby="breach-contain-heading">
        <h2 id="breach-contain-heading">1. Contain it now</h2>
        <dl>
          <dt>Wrong recipient</dt>
          <dd>Ask them to delete it without forwarding, and to confirm they have.</dd>
          <dt>Lost paper or device</dt>
          <dd>Try to recover it.</dd>
          <dt>Volunteer phone or check-in PIN</dt>
          <dd>Close check-in, which signs volunteers out, and set a new PIN.</dd>
          <dt>Admin account</dt>
          <dd>Secure their mailbox, then remove them in <Link to="/admin/settings">Settings</Link>, which signs them out.</dd>
          <dt>Club mailbox</dt>
          <dd>Change the password, sign out all other devices and check forwarding rules. The technical lead issues a new Gmail token (the app’s key to the mailbox) and signs everyone out.</dd>
          <dt>Stripe or another key</dt>
          <dd>Replace it with the company that issued it. The technical lead updates Infisical (where the app’s keys are stored) and restarts the app.</dd>
          <dt>Server or app</dt>
          <dd>The technical lead saves the logs, then restarts or stops the app.</dd>
        </dl>
        <p>Technical lead: follow the <a href={SERVER_STEPS} target="_blank" rel="noreferrer">server containment steps (new tab)</a>.</p>
      </section>

      <section aria-labelledby="breach-assess-heading">
        <h2 id="breach-assess-heading">2. Assess it, within 30 days at most</h2>
        <p>Write down what happened and when, when it was found, whose information and what kind, who could have it, and what’s been done.</p>
        <p>It <strong>must be notified</strong> if all three are true:</p>
        <ol>
          <li>Information was accessed or disclosed without authority, or lost in a way likely to lead to that.</li>
          <li>Serious harm to someone is likely (more probable than not): physical, psychological, emotional, financial or reputational.</li>
          <li>Action we’ve taken hasn’t removed that risk.</li>
        </ol>
        <p>Weigh how sensitive it is (children’s details, All Abilities entries and health information weigh heavily), how many people are affected, who has it and what they might do, how long it was exposed, and whether it was encrypted.</p>
      </section>

      <section aria-labelledby="breach-notify-heading">
        <h2 id="breach-notify-heading">3. Notify as soon as practicable</h2>
        <ul>
          <li><strong>Privacy Commissioner:</strong> lodge a statement with the <a href={OAIC_BREACH_FORM} target="_blank" rel="noreferrer">OAIC online form (new tab)</a>.</li>
          <li><strong>People affected:</strong> email the parent or guardian, and the player if 15 or over. Tell either everyone involved or only those at risk. If neither is practicable, publish the statement on the website and publicise it.</li>
          <li>Don’t send from a mailbox that may still be compromised.</li>
        </ul>
        <p>The statement must give:</p>
        <ul>
          <li>who we are and how to contact us: Chisholm Netball Region Inc, {CLUB_EMAIL}</li>
          <li>what happened: dates, how, and what we’ve done</li>
          <li>what information was involved, naming each kind, including health or disability information</li>
          <li>practical steps people should take.</li>
        </ul>
        <p>Also consider telling police or <a href="https://www.cyber.gov.au" target="_blank" rel="noreferrer">ReportCyber (new tab)</a> about theft or hacking, Netball Victoria, our insurer, and any provider or contractor involved, including the physio. Where two organisations hold the same information, agree who assesses and notifies.</p>
      </section>

      <section aria-labelledby="breach-after-heading">
        <h2 id="breach-after-heading">4. Afterwards</h2>
        <ul>
          <li>Record every incident, including those not notified, and why.</li>
          <li>Fix the cause, and note what in this plan didn’t work.</li>
          <li>Review this plan each year before State Titles with a practice scenario.</li>
        </ul>
      </section>

      <section aria-labelledby="breach-open-heading">
        <h2 id="breach-open-heading">Still to confirm</h2>
        <ul>
          <li>Who is the second person with server access.</li>
          <li>Whether the physio keeps notes, where, and who tells us if they’re breached.</li>
          <li>Whether our insurer or Netball Victoria must be told of a breach, and how soon.</li>
        </ul>
      </section>
    </article>
  );
}
