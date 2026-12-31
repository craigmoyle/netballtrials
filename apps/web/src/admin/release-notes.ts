export type ReleaseNote = {
  date: string;
  title: string;
  changes: string[];
};

export const releaseNotes: ReleaseNote[] = [
  {
    date: '2026-12-31',
    title: 'Plan ahead for players who leave early',
    changes: [
      'You can now take a player out from a later round before you get there. They keep playing until then, even if you update the plan in between. Roster changes in Full Game List shows each player’s last round.',
      'Rounds are only marked complete when you choose Complete round. Rebuilding from a later round, or replacing an early leaver, no longer locks the rounds before it. This replaces yesterday’s warning about rounds being marked complete.',
      'Before you publish over a live plan, the app reminds you to complete rounds already played, because any other round can change.',
      'If someone in a round you want to keep is no longer checked in, the planner names them and says what to do.',
      'Once a player is marked as leaving, they aren’t guaranteed every court, their minimum games or an even share of games.',
      'If you have an unpublished draft from before this update, generate it again. The app won’t publish an old draft that would lock rounds nobody has completed.',
      'You can mark a player as leaving even if they have no games left. No games change, and later rebuilds won’t use them. Save or cancel before you leave the page or open Revision history.',
      'If you switch to Player Statistics or Player Reference and choose to discard an unsaved schedule edit, it’s now cleared. Before, the app kept warning you about it.',
      'If sending to associations is interrupted before any emails are prepared, the message now shows as failed and says it wasn’t sent to anyone. Write and preview it again to send it, so it only goes to contacts you’ve checked.',
    ],
  },
  {
    date: '2026-12-30',
    title: 'Clearer follow-up for families and Admins',
    changes: [
      'If a family registers again after their payment expired, or after withdrawing, we now email the address on file to say what to do next. Before, nothing was sent.',
      'Plan warnings you’ve accepted no longer come back to Needs attention each time you complete a round.',
      'Publishing a plan rebuilt from a later round now warns you which rounds it will mark complete.',
      'Club audit log can load older entries. Before, it stopped at the latest 250.',
      'Revision history shows whether each revision is a draft or published, and when. Draft schedules say Team A and Team B.',
    ],
  },
  {
    date: '2026-12-30',
    title: 'More varied opponents, and clearer times and totals',
    changes: [
      'Plans now give players far fewer repeat opponents. Court visits, positions and minimum games follow the same rules as before.',
      'Confirmation emails show both arrival time and start time, and the calendar entry now starts at arrival time.',
      'Families can’t start a payment once the event date has passed.',
      'Registration overview shows only today’s and upcoming events, and says “Today” all day. Past events count in the comparison even if registration was never closed by hand. Duplicates are left out.',
      'Player history now counts direct opponents only, the same way as Player Statistics, so its numbers may be lower than before.',
    ],
  },
  {
    date: '2026-12-30',
    title: 'Trial-day fixes',
    changes: [
      'Check-in search now finds names with apostrophes, hyphens and accents, however they’re typed. Registering the same player with a different style of apostrophe now counts as a duplicate.',
      'You can complete a round even if someone checked in late or was removed while it was played. Round planner and Full Game List tell you when who is playing no longer matches the live plan.',
      'Changing an event’s name, venue, date or times no longer locks its live plan. Later rounds use the new finish time and minimum games. Courts and game length still can’t change once a round is complete, and the app now warns you before you save.',
      'Selector sheets print the event’s current name, date and venue.',
      'Removing someone who never checked in no longer creates a new draft plan.',
      'Event communications opens faster when past emails had attachments.',
    ],
  },
  {
    date: '2026-12-30',
    title: 'Bring players back, and policy links in emails',
    changes: [
      'A player taken out of later rounds can come back. In Full Game List, open Roster changes and choose the player under Taken out of later rounds. They must have paid and be checked in. Games don’t change until you place the player or update the plan.',
      'Event emails to families now link to the selection policy instead of attaching the PDF. If the event has a policy PDF, the link is added for you. Use {{policyUrl}} to choose where it goes.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Reminder times you can set',
    changes: [
      'Admins can set when the first reminder and the final payment reminder go out in Settings. Defaults stay at 24 hours and 1 hour before arrival.',
      'The final payment reminder must be sooner than the first, so each reminder goes out once.',
      'Settings shows the send times for the hours you choose, using an example arrival time.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Clearer registration deadlines for families',
    changes: [
      'The home page and Privacy notice now explain that families have one hour to confirm. If an Admin corrects the email address, the hour starts again. We check every five minutes for expired registrations that were never confirmed and delete them.',
      'Families can see when they can edit or withdraw a pending or paid registration. This ends when registration closes, the player checks in or gets a number, or check-in closes.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Plainer wording across the site',
    changes: [
      'Screens and messages are shorter and use everyday words. For example, “Checkout” is now “payment”, check-in “Lookup” is now “Search”, and “Clone for next year” is now “Copy for next year”.',
      'Emails to families about signing in, changing an email address and paying use plainer words. The payment reminder now labels the time “Arrival time”.',
      'The audit log shows the parent’s email, or “Check-in volunteer”, instead of “Admin (account removed)”.',
      'Settings explains the Infisical terms. Round planner says why a round can’t be completed, and payment review notes show dollars, not cents.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Clearer privacy and security summary',
    changes: [
      'The home page’s privacy section is now “Privacy & security”: six short points with icons, including how sign-in links work, payments, how long details are kept and what families can change.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Stronger sign-in protection and a fuller audit log',
    changes: [
      'Deleting an empty event now keeps its audit history and records who deleted it.',
      'Sign-in link requests are now also limited per network, so changing the email address no longer gets around the limit.',
      'Printing or saving selector sheets, round handouts and Player Reference as PDF now records who did it. Printing waits for that record; if it fails, you’ll see a message and can try again.',
      'Club communications sent straight away now record the Admin, campaign and number of recipients in the audit log, without the message or email addresses.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'You’re told if removing old records fails',
    changes: [
      'If the daily job that removes old registrations, or their personal details, fails or skips an event, the club mailbox now gets an email. Pass it to whoever runs the server.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Privacy summary on the home page',
    changes: [
      'The home page now explains how children’s details are protected, and links to the Privacy notice and club email.',
      'Manage registrations now shows families their registration details, even after editing closes.',
      'While registration is open, parents can correct the date of birth and member association themselves. Age rules still apply and changes go in the audit log. A registration flagged for age is still yours to correct.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Confirming registrations, and privacy improvements',
    changes: [
      'Families now have one hour to confirm a registration with the emailed link and the player’s date of birth. After that it’s deleted and they can register again. This includes Day-of registration.',
      'Incomplete registrations only holds an unconfirmed family for that hour. If email is down for longer, ask families to register again; the failed email stays in Needs attention.',
      'Help now has a data breach response plan: who does what, what to do first, and when to tell the Privacy Commissioner. Print a copy.',
      'Registering for an All Abilities trial now asks families to agree to the club recording it, because it can reveal a disability. This includes Day-of registration.',
      'Five wrong dates of birth block more tries for an hour. Signing in or changing an email no longer confirms anything, and an email change only moves confirmed registrations.',
      'New check-in PINs can’t be a simple run or repeat. Existing PINs still work, so change any simple ones. After 30 wrong tries, only one guess every 30 seconds is checked.',
      'Volunteers can end check-in on a shared phone, and name searches need two characters.',
      'Ticket pages and the Open ticket link stop working a week after the trial.',
      'New Privacy notice page, linked from every public page and the confirmation emails.',
      'Player searches no longer put names or dates of birth in web addresses, Day-of registration no longer offers family contacts for autofill, and Admin note fields remind you not to record medical details.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Old records keep being removed',
    changes: [
      'Removing a registration with the reason Other no longer stops the daily job that removes personal details from old registrations.',
      'If that job has to skip an event, or one event fails, it now says so and still does the others.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Clearer messages on phones, safer sending and fewer dead ends',
    changes: [
      'Check-in no longer leaves the last player on screen after a failed scan or new search. Undo stays available and names the player.',
      'Save and payment messages in Manage registrations and on the registration form now appear where you can see them, and say what to fix.',
      '“Request a fresh link” now works on an expired link, and a ticket that won’t load offers Try again.',
      'You can’t send a scheduled message now while editing it. Publishing over a live schedule, deleting templates, cancelling scheduled messages and removing the policy PDF ask first.',
      'You’re now protected from losing unsent messages and unsaved settings by accident, and you’re told when your sign-in or check-in has ended.',
      'Phones have shorter headers, and bib colour buttons are no longer cut off.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Registration emails and payment checks',
    changes: [
      'Registration and parent sign-in now ignore spaces around an email address. Email changes include siblings whose registration was still saving.',
      'If the verification email limit is reached, families can request a link from Manage registrations. Admins can see the missed email in Needs attention.',
      'Payment checks slow down on shared Wi-Fi and resume by themselves after a pause. Confirmation emails have time to finish when the server restarts.',
      'Registering the same player again from a different email now gets the same reply as a new registration, so it doesn’t show the player is already registered.',
      'Association messages now reach older contacts whose email addresses were saved with capital letters.',
    ],
  },
  {
    date: '2026-12-21',
    title: 'Simpler registration, a tidier planner and a fixed roster on phones',
    changes: [
      'Registration lists who can register once, before the form. The extra section menu is gone and position choices are explained in one line.',
      'The Round planner now shows its buttons first. The full schedule is in the Full Game List, and a new draft stays open for review until you publish it.',
      'Admin check-in now says when it only opens on the day of the event, instead of offering a retry that can’t work.',
      'The Club audit log shows who made each change.',
      'Roster search and filters show on phones again, and the Event communications audience buttons show which one is selected.',
      'Public pages end with the club email for questions, and a wrong address now leads back to the trials list.',
      'Member association messages are now sent only from Communications in the top menu. Event communications is for that event’s families and links there.',
      'Simpler Admin menu: Events and Communications are direct links; Reports has Registration overview, Player history and the audit log; Club setup has associations, bib colours and Settings; Help is on the right. Opening one menu closes the others.',
      'The club logo is now sharp on every screen and printed sheet.',
      'Association messages now link to each event’s selection policy instead of attaching the PDF. Use {{eventList}} for every event, or {{policyUrl}} for one event.',
    ],
  },
  {
    date: '2026-12-21',
    title: 'Safer parent access, reliable Needs attention and steadier planning',
    changes: [
      'Parent sign-in matches the email address exactly, so one family can never reach another family’s registrations. Addresses are saved in lowercase, and typing capitals still works.',
      'An email that fails again after you resolved it now shows in Needs attention as a new item. Resolved items stay resolved.',
      'You can’t resolve a payment that needs review while the registration is still pending. Once it’s resolved, the parent can start payment again.',
      'Removing a pending registration now stops if a new payment page was created in the meantime. Only the Duplicate action marks duplicates, and it links the registration you keep.',
      'The planner no longer rejects some rosters that can be filled, and gives up after about 15 seconds on a roster it can’t solve instead of running on.',
      'Registration emails are capped per recipient, internal error details are no longer shown, and there’s a limit on how often payment status can be checked.',
    ],
  },
  {
    date: '2026-12-01',
    title: 'Faster planning, safer sending and clearer Admin menus',
    changes: [
      'Player Statistics and Player Reference have summary counts, search and player-by-player pages. Print and PDF still include the full report.',
      'Selector and round handout previews open one page at a time on screen; printing still produces every sheet you need.',
      'Event Communications now has three steps: choose recipients, write, then review and send. Selection counts stay visible.',
      'The planner now stays ready between runs and finishes the standard 100-player, six-court test in under 100 milliseconds.',
      'Messages, reminders and association campaigns now prepare emails the same way, with protection against duplicates and clashes.',
      'Every Admin page now has the same menus: Events, Admin areas, Help, Club setup and Sign out. Release notes have their own Help page.',
      'Public, parent, check-in and Admin wording is shorter and more direct, with the same Australian terms across the site.',
    ],
  },
  {
    date: '2026-11-30',
    title: 'Better selector sheets and trial reports for committee review',
    changes: [
      'Selector sheets support mirrored GS–GK / GK–GS, reversed, or GS–GK on both sides, and bib colours keep their printed samples and written names.',
      'Player Statistics labels Position 1/2/3, shows chosen positions beside each player, sorts on every column and makes repeat-opponent counts clearer.',
      'Player Reference uses the full width on wide screens, keeps event details above the table and keeps Player/Number in view while scrolling. It still prints and exports to PDF.',
      'Player Statistics counts direct position opponents only (GS–GK, GA–GD, WA–WD, C–C). Unique opponent games and Repeat-opponent games now add up to Games, and repeated pairing rows match both ways.',
      'The Club Admin menu has an audit log for events still on record, with an event filter.',
    ],
  },
  {
    date: '2026-11-29',
    title: 'Clearer registration steps and trial-day check-in',
    changes: [
      'Registration now shows Details, Verify email and Pay as one journey, including the confirmation and payment screens.',
      'Admin check-in keeps the event name visible and links straight to event operations and day-of registration. It’s clear when it’s busy or counts are out of date.',
      'Completed search results can’t be checked in again by mistake. Roster summaries are easier to scan, and repeated phone links are easier to tap.',
      'Closed trials can still be found, and Admin event pages leave unrelated site-wide links out of the way.',
    ],
  },
  {
    date: '2026-11-27',
    title: 'Registration and trial-day controls now follow the product rules',
    changes: [
      'Registration closes automatically at the event deadline; ineligible players can’t register or pay.',
      'Admins can copy an event, complete late arrivals, remove or mark duplicates, and keep finished rounds unchanged.',
      'Unpaid registration reminders go out 24 hours and one hour before arrival, with clear warnings if the payment page can’t be set up.',
      'Needs attention brings together payment, delivery, late-addition and planner issues. Important Admin actions are recorded in the audit log.',
    ],
  },
  {
    date: '2026-11-26',
    title: 'Safer hosting and separate deployments',
    changes: [
      'Trials is now deployed separately from Netball Stats on the shared server.',
      'Deployment now checks database and website health, that timers are on, and the trusted proxy setup.',
      'A code review led to fixes for planner completion, player history, selector sheets and TEST email simulation.',
    ],
  },
  {
    date: '2026-11-24',
    title: 'Admin corrections, messages and trial-day fixes',
    changes: [
      'Admins can correct date of birth and association details, with duplicate checks and history.',
      'You can edit scheduled messages before they send, and message incomplete registrations that have a verified email.',
      'Tighter volunteer PIN access, scanner camera permissions, reminder jobs and grouped email retention.',
      'Fixed opponent variety, repeat meetings and several problems found in code review.',
    ],
  },
  {
    date: '2026-11-23',
    title: 'Hosted TEST moved to a new server with stronger access controls',
    changes: [
      'Hosted Trials TEST and public Netball Stats moved to a virtual private server (VPS), with separate databases and roles.',
      'Admin sign-ins now end sooner, check-in PINs are stronger and payment and email service keys are kept off the app’s screens.',
      'Retired the Azure Trials setup and moved the operating instructions to the VPS setup.',
    ],
  },
];

export function releaseNoteDate(date: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Melbourne',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

