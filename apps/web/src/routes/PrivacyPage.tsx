import { CLUB_EMAIL } from '../SiteNavigation';

// Keep this in step with the code: it describes what is collected, who sees it and when it is removed.
export function PrivacyPage() {
  const email = <a href={`mailto:${CLUB_EMAIL}?subject=Privacy%20request`}>{CLUB_EMAIL}</a>;
  return (
    <section className="public-page privacy-page">
      <h1>Privacy notice</h1>
      <p>Chisholm Netball Region Inc (ABN 41 649 079 458) runs these trials and is responsible for the details you give us. Last updated 23 December 2026.</p>

      <h2>What we collect</h2>
      <ul>
        <li>About the player: name, date of birth, member association, preferred positions and whether they are open to extra games.</li>
        <li>About the parent or guardian: name, email address and mobile number.</li>
        <li>About the registration: payment status and amount, check-in time and player number, changes made, and emails we have sent.</li>
      </ul>
      <p>We don’t ask for medical information, so please don’t send it to us. Registering for an All Abilities trial can reveal a disability. We ask you to agree to that when you register.</p>

      <h2>Why we use it</h2>
      <p>To register the player, check eligibility, take payment, run check-in, plan trial games, print selector sheets and send you information about the event. Committee Admins can also search past registrations by exact name and date of birth to see earlier participation.</p>
      <p>We need the required details to register a player. Without them we can’t accept the registration.</p>

      <h2>Who can see it</h2>
      <ul>
        <li>Committee Admins can see registration details.</li>
        <li>Check-in volunteers can see a player’s name, player number, whether they have checked in and whether to refer them to the committee. They can’t see dates of birth or parent contact details.</li>
        <li>Coaches and selectors get printed sheets with player names, numbers and position choices.</li>
      </ul>

      <h2>Other organisations we use</h2>
      <p>Stripe takes card payments. Card details go to Stripe and we don’t store them, and we don’t send Stripe the player’s name or date of birth. Google (Gmail) sends and holds our email. Our hosting provider runs the server that holds the registration records. The database is backed up daily, encrypted before it leaves the server, to Backblaze, which does not hold the key. These providers may process information outside Australia. Contact the club for current details.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li>You have one hour to confirm the email address and the player’s date of birth. If an Admin corrects your email address, the hour starts again. We check every five minutes and delete unconfirmed registrations once that time is up.</li>
        <li>A confirmed registration that isn’t paid for has its personal details removed after 30 days.</li>
        <li>We remove personal details from other registrations four calendar years after the event date.</li>
        <li>Payment and tax records may be kept separately for longer.</li>
        <li>Emails in the club’s Gmail Sent folder are outside this schedule.</li>
        <li>Your ticket page stops showing the player’s details a week after the trial.</li>
        <li>Backups are kept for about five weeks, so details removed from the system can remain in a backup until then.</li>
      </ul>

      <h2>Cookies and your device</h2>
      <p>We use cookies only to keep people signed in. While you fill in the registration form, a draft is saved in that browser tab for up to an hour. We don’t use advertising, analytics or tracking tools.</p>

      <h2>Seeing and correcting your information</h2>
      <p>Parents and players can sign in to <a href="/manage-registration">Manage registrations</a> with the email used to register, to see their registration details. You can edit or withdraw a pending or paid registration while registration is open. This stops once the player checks in or gets a bib number, or when check-in closes.</p>
      <p>For anything else we hold, such as the emails we have sent, or to correct something after registration closes, email {email}.</p>

      <h2>Complaints</h2>
      <p>Email the club first at {email}. If you aren’t satisfied with our response, you can contact the Office of the Australian Information Commissioner at <a href="https://www.oaic.gov.au/">oaic.gov.au</a>.</p>
    </section>
  );
}
