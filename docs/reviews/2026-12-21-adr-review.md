# ADR review: what is possible, what it costs, and the choices to make

Reviewed 21 December 2026 against `main`. Both ADRs are direction only; neither is scheduled, and **neither is required for Chisholm**. They matter only if the product is offered to other organisations. This note
records the facts, the options and the questions that need an answer before anyone schedules work.

## How to read the estimates

- **Session**: one focused working block (a few hours of agent work) followed by your review and merge.
  Calendar time assumes two to three sessions a week and a one-day review turnaround.
- Estimates are rough, about plus or minus 40%. They come from the size of the code that would change, not from a
  prototype. Line counts are non-test code unless stated.
- Today's code: API 13,800 lines, web 8,200, shared types 650, tests 19,300. 28 Prisma models, 41 migrations,
  121 route handlers, about 1,600 database call sites and 43 raw SQL statements. The built web app is 1.2 MB
  (largest script chunk 344 KB). The VPS gives the API 768 MB and one CPU.

## ADR 0001: trial series with weekly operations

**Purpose**: a trial runs over more than one week. Some players are cut after week 1 and the rest go through to week 2.
Today an Event is one date, so check-in, the plan, the PIN and attendance all live on the Event.

### What it touches

| Area that must become week-aware | API files | Web files | Test files |
| --- | --- | --- | --- |
| Event date and times | 59 (date), 32 (times) | 20 / 12 | 48 / 29 |
| Check-in state, PIN, sessions | 17 | 6 | 13 |
| Plans, published plan, frozen rounds | 17 | 5 | 12 |
| Courts, play minutes, rank minimums | 41 / 34 | 11 / 2 | 37 / 28 |
| Numbers and attendance | 42 / 31 | 8 / 2 | 36 / 21 |
| Registration deadlines | 17 | 7 | 14 |

Also affected: reminders (anchored to `startTime`), retention (four years after the event date), Player history,
the registration overview, tickets and the parent portal.

### Options

| | A. ADR as written | B. Advance into a linked second event | C. Run week 2 outside the software |
| --- | --- | --- | --- |
| Idea | New `TrialWeek` records; Event becomes the series | Week 2 is a normal Event. An "Advance players" action copies the players who were not cut into it | Admin clones the event and re-enters or re-invites players by hand |
| Effort | 10 to 15 sessions, 3 to 5 weeks | 2 to 4 sessions, about 1 week | none |
| Code size | API +1,500 to 2,500 lines (+11 to 18%), web +800 to 1,200 (+10 to 15%) | API +300 to 600 lines, web +200 to 400 | none |
| Bundle and speed | Bundle about +2%. Extra joins under 1 ms. Planner cost unchanged per week | Negligible | none |
| Database | 2 new tables (`TrialWeek`, weekly attendance), fields move off `Event`, one-way migration | 1 new column linking a registration to its week-1 registration | none |
| Keeps one payment and one ticket | yes | only by marking carried players paid without a Stripe payment, which `PRODUCT.md` forbids today. Needs a spec exception | no, families pay again or the Admin creates entries |
| Keeps the same Number | yes | yes if copied, but Numbers are per event today | no |
| Parent portal and reminders | one entry per series | two entries per player; reminders run per event | two separate registrations |
| Risk | Large regression surface (about 48 test files). Planner, check-in and reminders all change | Contradicts the rejected-alternative reasoning in the ADR (duplicate payments, tickets, reminders) | Manual error on trial day |
| Reversible | no, one-way migration | mostly | yes |

### Timing risk (no longer applies)

Chisholm's first trial is a single week and the ADR is not required for Chisholm, so nothing here delays production. For reference, the ADR said to record this before production cutover and not to run a compatibility-first migration. If the
first production trial is single-day and the second week comes later, option A then needs a real migration of live
data, which is the case the ADR wants to avoid. The cheapest moment for A is before production data exists.

### Gaps in the ADR itself (not covered, need answers)

- How the Admin records cuts: bulk entry by Number from the paper sheets, one by one, or an upload. Selector ratings stay on paper per `PRODUCT.md`.
- Whether cut players are told, and whether week 2 players get a new message, ticket or reminder.
- Whether the registration fee covers the whole series, and what happens to unpaid players in later weeks.
- Whether a week can change venue, courts or times (the ADR says yes), and whether the "every player on every court" rule is per week.
- What Player history and the registration overview show for a series.

## ADR 0002: managed multi-association platform

**Purpose**: possibly offer trials to a limited group, probably member associations, with separate Admins, data,
branding and provider credentials.

### What it touches

- Hard-coded Chisholm identity: 25 API files and 4 web files mention Chisholm (sender address, default policy URL, logo, copy). `env.ts` rejects production if the sender is not the Chisholm address.
- Melbourne time is assumed in 18 API files and 17 web files.
- Singletons that would need an owner: Admin roster (22 files), member associations (32), bib colours (10), email templates (10), Infisical settings (7), automatic email settings (10), Stripe and Gmail credentials (14), web origin (28).
- Three scheduled jobs (reminders, delivery reconcile, retention) and the Stripe webhook all run without a request, so each needs an explicit organisation.

### Options

| | A. Dedicated instance per association | C. Shared database with row-level security (the ADR's choice) | D. One database, one schema per association |
| --- | --- | --- | --- |
| Idea | Same code, one deployment and database per association | `organizationId` on about 20 tables, Postgres row-level security, one app | Same tables repeated in a schema per association; the app picks the schema from the hostname |
| Code change | Extract Chisholm identity, timezone, policy URL and branding into config: about 300 to 600 lines | Scope about 1,600 query sites and 43 raw statements, every job and webhook, plus cross-tenant tests: +20 to 30% code | Resolve a database client per hostname; most queries unchanged; run migrations per schema |
| Effort | 3 to 5 sessions, then about 1 session per new association | 15 to 25 sessions, 5 to 8 weeks | 6 to 10 sessions |
| Isolation | Strongest (separate database and process) | Strong if every path is covered; row-level security is the backstop | Strong (separate schema and database role) |
| Running cost | About 0.9 GB RAM and one CPU slice per association on the shared VPS | One deployment; per request overhead about 1 to 3 ms for the tenant setting; indexes about 10 to 20% larger | One deployment; one connection pool per association |
| Operations | Migrations, backups and secrets repeat per association | One set | Migrations repeat per schema; one backup |
| Cross-association reporting | none | easy | hard |
| Reversible | yes | no | mostly |

The ADR rejected A for operational reasons. For two or three associations that reasoning is weaker; for ten it
holds. The number of associations and whether any are committed decides this.

### Gaps in the ADR itself

- Who is the data controller. Operating other associations' registrations changes Chisholm's privacy and contract position.
- Who pays for hosting, who supports Admins, and the exit and data export process.
- Per-association Admin limits (hosted TEST allows five today).
- Whether "member associations" means they run their own trials in this app, or Chisholm runs trials and offers them to members. The second needs no tenancy.

## Questions that decide the work

1. Does "offer trials to member associations" mean they run their own trials here (tenancy), or Chisholm runs them (no tenancy)?
2. How many associations, and is any one committed? When?
3. When is the first trial that needs a second week, and does it come before or after production cutover?
4. Do players pay once for a series? Does the Number carry across weeks?
5. How are cuts decided and entered, and who tells the cut players?
6. Can week 2 differ in venue, courts and times?
7. Is a one-way migration acceptable, or do you want the smaller reversible option B for now?
8. For ADR 0002, would each association bring its own Stripe account, mailbox and domain?

## Decisions recorded (21 December 2026)

1. Member associations would run their own trials, so they need their own portal, branding and Admins (tenancy).
2. Up to five associations. Interest is not known and must be canvassed first.
3. When the first multi-week trial happens is unknown.
4. Players pay once for a series and keep their Number.
5. Cuts are entered in the app. Cut players are told either through the app or separately by the people running the trial.
6. The venue is the same each week; courts and times can change.
7. Cuts can be reversed (for example when a player pulls out). Late joiners must be supported. Chisholm's first trial is a single week. Neither ADR is required for Chisholm; they apply only if the product is offered to other organisations.
8. Weekly records (ADR 0001, option A) are preferred if multi-week trials are ever built. The linked-event option was rejected: it needs a payment exception, shows families two entries, and needs registration blocked on the second event.
9. Each association brings its own provider accounts and is the data controller for its registrations.

## Recommendation

- **Both ADRs**: park them. Neither is required for Chisholm, so build nothing for them on speculation.
- **If an association commits**: canvass first (questions below), then decide the isolation model (ADR 0002) and, only if their trials run over several weeks, ADR 0001. Weekly records are the preferred shape for ADR 0001, with reversible cuts and late joiners. If it is built after Chisholm is live, the migration (one event becomes a series with one week) is mechanical at this size.
- **Optional preparation, only once an association commits**: move Chisholm-specific values (sender address, default policy URL, logo, legal text, timezone) behind configuration.

## Questions to put to the associations

- How many trials a year, and how many players in each?
- Do they want their own domain, branding, Stripe account and mailbox, and who would administer it?
- Would they accept a shared hosted service operated by Chisholm, with a data-processing agreement and an exit process?
- What would they expect to pay, if anything, and what support do they expect?
- Do their trials run over more than one week?
- By when would they need it?
