export type ReleaseNote = {
  date: string;
  title: string;
  changes: string[];
};

export const releaseNotes: ReleaseNote[] = [
  {
    date: '2026-11-30',
    title: 'Selector sheets and trial reports improved for committee review',
    changes: [
      'Selector sheets support mirrored GS–GK / GK–GS, reverse or GS–GK on both sides, and bib colors retain their printed swatches and written names.',
      'Player Statistics labels Position 1/2/3, shows chosen positions beside each player, supports sorting on every column and clarifies repeat-opponent counts.',
      'Player Reference keeps Player and Number visible while scrolling and can be printed or saved to PDF. Round handouts list players not playing in each round. Round editing now has distinct drag/target states and an explicit Not playing drop zone.',
      'Player Statistics measures direct position opponents only (GS–GK, GA–GD, WA–WD, C–C). Repeat meetings now matches the number of repeated direct-opponent pairings; the redundant Opponent games column was removed.',
      'The Club Admin menu now includes an audit log across retained events with an event filter.',
    ],
  },
  {
    date: '2026-11-29',
    title: 'Clearer registration steps and trial-day check-in context',
    changes: [
      'Registration now shows Details, Verify email and Pay as one journey, including the confirmation and payment screens.',
      'Admin check-in keeps its event identity and direct links to event operations and day-of registration, with clear busy and stale count feedback.',
      'Completed lookup rows cannot be checked in again accidentally, roster summaries are easier to scan, and repeated phone links have larger touch targets.',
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
      'Needs attention combines payment, delivery, late-addition and planner issues; consequential Admin actions are audited.',
    ],
  },
  {
    date: '2026-11-26',
    title: 'Safer hosted operations and separate product deployments',
    changes: [
      'Trials now deploys separately from Netball Stats on the shared VPS.',
      'Database and web health checks, timer activation and trusted-proxy boundaries are verified during deployment.',
      'Planner completion, player history, selector sheets and TEST email simulation were hardened after the repository audit.',
    ],
  },
  {
    date: '2026-11-24',
    title: 'Admin corrections, communications and trial-day hardening',
    changes: [
      'Admins can correct DOB and association details with duplicate checks and history.',
      'Scheduled messages can be edited before sending, and verified incomplete registrations can receive communications.',
      'Volunteer PIN access, scanner camera permissions, reminder jobs and grouped email retention were tightened.',
      'Opponent variety, repeat meetings and several code-review regressions were fixed.',
    ],
  },
  {
    date: '2026-11-23',
    title: 'Hosted TEST moved to the VPS with stronger access controls',
    changes: [
      'Hosted Trials TEST and public Netball Stats moved to the VPS with separate databases and roles.',
      'Admin sessions were shortened, check-in PINs were strengthened and provider credentials were kept out of the application UI.',
      'Azure Trials deployment was retired and the operating documentation was focused on the VPS site.',
    ],
  },
];

export function releaseNoteDate(date: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Melbourne',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

