export type ReleaseNote = {
  date: string;
  title: string;
  changes: string[];
};

export const releaseNotes: ReleaseNote[] = [
  {
    date: '2026-12-23',
    title: 'Stronger sign-in protection and a fuller audit log',
    changes: [
      'Deleting an empty event now keeps its audit history and records who deleted it.',
      'Sign-in link requests are now also limited per network, so changing the email address no longer gets around the limit.',
      'Selector sheets, round handouts and Player Reference print/PDF actions now record who exported them. Printing waits for the audit record; if it fails, you’ll see a message and can try again.',
      'Immediate Club communications sends now record the Admin, campaign and recipient count without copying message content or email addresses into the audit log.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'You’re told if data retention fails',
    changes: [
      'If the daily job that removes or anonymises old registrations fails or skips an event, the club mailbox now gets an email. Pass it to whoever runs the server.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Privacy summary on the home page',
    changes: [
      'The home page now summarises how children’s details are protected, and links to the Privacy notice and the club email.',
      'Manage registrations now shows families their registration details, even after editing closes.',
      'While registration is open, parents can correct the date of birth and member association themselves. The age rules still apply, changes are in the audit log, and a registration flagged for age is still yours to correct.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Confirming registrations, and privacy improvements',
    changes: [
      'Families now confirm a registration with the emailed link and the player’s date of birth, within one hour. After that the registration is deleted and they can register again. This includes Day-of registration.',
      'Incomplete registrations only holds an unconfirmed family for that hour. If email sending is down for longer, ask families to register again; the failed send stays in Needs attention.',
      'Help now has a data breach response plan: who does what, what to do first, and when to tell the Privacy Commissioner. Print a copy.',
      'Registering for an All Abilities trial now asks families to agree to the club recording it, because it can reveal a disability. This includes Day-of registration.',
      'Five wrong dates of birth stop further tries for an hour. Signing in or changing an email no longer confirms anything, and an email change moves only confirmed registrations.',
      'New check-in PINs can’t be a simple run or repeat. Existing PINs still work, so change any simple ones. After 30 wrong tries only one guess every 30 seconds is checked.',
      'Volunteers can end check-in on a shared phone, and a name search needs two characters.',
      'Ticket pages and the Open ticket link stop a week after the trial.',
      'There is now a Privacy notice page, linked from every public page and from the confirmation emails.',
      'Player searches no longer put names or dates of birth in web addresses, Day-of registration no longer offers family contacts for autofill, and Admin note fields remind you not to record medical details.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Data retention keeps running',
    changes: [
      'Removing a registration with the reason Other no longer stops the daily job that anonymises old registrations.',
      'If retention has to skip an event, or one event fails, it now says so and still processes the others.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Clearer messages on phones, safer sending and fewer dead ends',
    changes: [
      'Check-in no longer leaves the previous player on screen after a failed scan or a new search. Undo stays available and names the player.',
      'Save and payment messages in Manage registrations and on the registration form now appear where you can see them, and say which detail needs fixing.',
      '“Request a fresh link” now works on an expired link, and a ticket that cannot load offers Try again.',
      'You can’t send a scheduled message now while editing it. Publishing over a live schedule, deleting templates, cancelling scheduled messages and removing the policy PDF ask first.',
      'Unsent messages and unsaved settings are kept from being lost by accident, and an ended sign-in or check-in session says so.',
      'Phones have shorter headers, and bib colour buttons are no longer cut off.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'Registration emails and payment checks',
    changes: [
      'Registration and parent sign-in now ignore spaces around an email address. Email changes include siblings whose registration was already being saved.',
      'If the verification email limit is reached, families can request a link from Manage registrations. Admins can see the missed email in Needs attention.',
      'Payment checks slow down on shared Wi-Fi and resume automatically after a pause. Confirmation emails have time to finish during a server restart.',
      'A second registration for the same player from a different email now gets the same reply as a new one, so it does not show that the player is already registered.',
      'Association messages now reach older contacts whose email addresses were saved with capital letters.',
    ],
  },
  {
    date: '2026-12-21',
    title: 'Simpler registration, a tidier planner and a fixed roster on phones',
    changes: [
      'Registration lists who can register once, before the form. The extra section menu is gone and the position choices are explained in one line.',
      'The Round planner now shows its buttons first. The full schedule lives in the Full Game List, and a new draft stays open for review until you publish it.',
      'Admin check-in now says when it only opens on the day of the event, instead of offering a retry that cannot work.',
      'The Club audit log shows who made each change.',
      'The roster search and filters show on phones again, and the Event communications audience buttons show which one is selected.',
      'Public pages end with the club email for questions, and a wrong address now leads back to the trials list.',
      'Member association messages are now sent only from Communications in the top menu. Event communications is for that event\'s families and links there.',
      'The Admin menu is simpler: Events and Communications are direct links, Reports holds Registration overview, Player history and the audit log, Club setup holds associations, bib colours and Settings, and Help sits on the right. Opening one menu closes the others.',
      'The club logo is now a vector image, sharp on every screen and on printed sheets.',
      'Association messages now link to each event\'s selection policy instead of attaching the PDF. Use {{eventList}} for every event, or {{policyUrl}} for a single event.',
    ],
  },
  {
    date: '2026-12-21',
    title: 'Safer parent access, reliable Needs attention and steadier planning',
    changes: [
      'Parent sign-in matches the email address exactly, so one family can never reach another family\'s registrations. Addresses are stored in lowercase and typing capitals still works.',
      'A delivery that fails again after you resolved it now appears in Needs attention as a new item. Resolved items stay resolved.',
      'A payment that needs review cannot be resolved while the registration is still pending. Once it is resolved, the parent can start Checkout again.',
      'Removing a pending registration now stops if a new Checkout was created in the meantime. Duplicates are marked only with the Duplicate action, which links the registration you keep.',
      'The planner no longer rejects some rosters that can be filled, and it gives up after about fifteen seconds on a roster it cannot solve instead of running on.',
      'Registration emails are capped per recipient, internal error details are no longer shown, and checkout status checks are rate limited.',
    ],
  },
  {
    date: '2026-12-01',
    title: 'Faster planning, safer delivery and clearer Admin navigation',
    changes: [
      'Player Statistics and Player Reference include summary counts, search and player-by-player pagination. Print and PDF output still contains the full report.',
      'Selector and round-handout previews open one page at a time for screen review; printing still produces every required sheet.',
      'Event Communications now runs through Audience and recipients, Compose, then Review and send. Selection counts stay visible.',
      'The planner now reuses a warmed worker and completes the representative 100-player, six-court benchmark in under 100 milliseconds.',
      'Email delivery preparation now uses one idempotent path across messages, reminders and association campaigns, with explicit concurrent conflict protection.',
      'Admin navigation now uses the same menus on every page: Events, Admin areas, Help, Club setup and Sign out. Release notes have their own Help page.',
      'Public, parent, check-in and Admin wording is shorter and more direct, with the same Australian terminology across the site.',
    ],
  },
  {
    date: '2026-11-30',
    title: 'Selector sheets and trial reports improved for committee review',
    changes: [
      'Selector sheets support mirrored GS–GK / GK–GS, reverse or GS–GK on both sides, and bib colours retain their printed swatches and written names.',
      'Player Statistics labels Position 1/2/3, shows chosen positions beside each player, supports sorting on every column and clarifies repeat-opponent counts.',
      'Player Reference uses the full wide-screen report width, keeps event context above the table and holds Player/Number in view while scrolling. It still prints and exports to PDF.',
      'Player Statistics uses direct position opponents only (GS–GK, GA–GD, WA–WD, C–C). Unique opponent games and Repeat-opponent games now sum to Games, and repeated pairing rows are symmetric.',
      'The Club Admin menu includes an audit log for retained events, with an event filter.',
    ],
  },
  {
    date: '2026-11-29',
    title: 'Clearer registration steps and trial-day check-in context',
    changes: [
      'Registration now shows Details, Verify email and Pay as one journey, including the confirmation and payment screens.',
      'Admin check-in keeps the event identity visible and links directly to event operations and day-of registration. Busy and stale-count states are clear.',
      'Completed lookup rows cannot be checked in again by mistake. Roster summaries are easier to scan, and repeated phone links have larger touch targets.',
      'Closed trials remain discoverable, and Admin event pages keep unrelated global destinations out of the main work path.',
    ],
  },
  {
    date: '2026-11-27',
    title: 'Registration and trial-day controls now match the product rules',
    changes: [
      'Registration closes automatically at the event deadline; ineligible players cannot register or pay.',
      'Admins can clone an event, complete late arrivals, remove or mark duplicates, and keep completed rounds unchanged.',
      'Pending-payment reminders run 24 hours and one hour before arrival, with clear warnings when secure Checkout cannot be prepared.',
      'Needs attention combines payment, delivery, late-addition and planner issues. Consequential Admin actions are audited.',
    ],
  },
  {
    date: '2026-11-26',
    title: 'Safer hosted operations and separate product deployments',
    changes: [
      'Trials now deploys separately from Netball Stats on the shared VPS.',
      'Database and web health checks, timer activation and trusted-proxy boundaries are verified during deployment.',
      'The repository audit led to fixes for planner completion, player history, selector sheets and TEST email simulation.',
    ],
  },
  {
    date: '2026-11-24',
    title: 'Admin corrections, communications and trial-day hardening',
    changes: [
      'Admins can correct DOB and association details with duplicate checks and history.',
      'Scheduled messages can be edited before sending, and verified incomplete registrations can receive communications.',
      'Tightened volunteer PIN access, scanner camera permissions, reminder jobs and grouped email retention.',
      'Opponent variety, repeat meetings and several code-review regressions were fixed.',
    ],
  },
  {
    date: '2026-11-23',
    title: 'Hosted TEST moved to the VPS with stronger access controls',
    changes: [
      'Hosted Trials TEST and public Netball Stats moved to the VPS with separate databases and roles.',
      'Admin sessions were shortened, check-in PINs were strengthened and provider credentials were kept out of the application UI.',
      'Retired the Azure Trials deployment and moved the operating documentation to the VPS setup.',
    ],
  },
];

export function releaseNoteDate(date: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Melbourne',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

