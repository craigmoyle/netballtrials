# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

The web app uses React, TypeScript and Vite. The API uses Fastify and TypeScript, with PostgreSQL and Prisma for persistence. The user chose this stack to match the sibling `netball-scoring` project. The operating entity is Chisholm Netball Region Inc (ABN 41 649 079 458).

Hosted TEST runs at `https://trials-test.statsball.net` with its own `_test` database. The production destination is `https://trials.chisholmnetball.com` on the current VPS. TEST is expected to remain through the short-term stabilisation period, then retire after a completed production trial and an explicit committee/operator decision that the system is settled. Local and CI fake integrations remain useful after hosted TEST is retired.

Email uses the Gmail API with OAuth. TEST uses the approved test mailbox; production uses `chisholmnetball@gmail.com` as sender and reply-to. TEST always shows a clear TEST indication and uses Stripe test credentials. Never copy production and TEST data, sessions, payment references or tickets between environments. At production cutover, carry only configuration and an explicitly reviewed Admin roster. Do not carry TEST registrations or operational history.

## Users

- **Parents and guardians** register a player and pay, usually on a phone. Many do this for the first time each year and are not technical. Some may have accessibility needs even when the child does not.
- **Committee Admins** are a small, trusted subset of the Chisholm Netball Region committee. They have one full Admin role: all Admins can manage events, associations, registrations, policy documents, check-in, plans, communications, settings and review items. There are no separate registrar, planner, communications or super-Admin permissions in scope.
- **Event-day check-in helpers** are committee members given limited, temporary access by event PIN. They may check players in during the Melbourne event date but cannot access parent contacts, payments, planning, history, communications or settings. Public volunteer access is never a substitute for an Admin account.
- **Coaches and selectors** work from printed landscape sheets only. They do not use an application account. Paper ratings and notes are disposed of under club practice and are not copied, uploaded or retained in the application.

## Product Purpose

Run Chisholm Netball Region's annual State Titles trials, usually held in September, from strict registration and online payment through QR check-in, constrained round generation and printable selector sheets.

Success is a trial that runs on time, with every court full at 14 players where constraints permit, clear explanations when they do not, and fewer complaints from parents. The product is Chisholm-specific and is not for sale. Neither `docs/adr/0001-trial-series-with-weekly-operations.md` (multi-week trials with cuts) nor `docs/adr/0002-managed-multi-association-platform.md` (other organisations) is required for Chisholm. Chisholm's first trial is a single week. Both matter only if the product is offered to other organisations: member associations (up to five) would run their own trials, each with its own portal, branding and Admins and as data controller for its own registrations. Their interest has not been canvassed. Do not add multi-week or multi-organisation structure until an association commits.

## Positioning

The club controls how rounds are built. Players choose up to three ranked positions, the committee sets minimum games for each rank, every active player should be seen on every court, and the application explains any unsatisfied requirement instead of relaxing it silently.

This specificity is the product's advantage over a generic trials platform. It brings one club's selection policy, roles, communications, timing, payment rules and paper selector workflow into one Chisholm-specific workflow.

## Operating Context

- One event per age group or division, including 15/U, 17/U, Open, All Abilities and occasional boys trials; one date per event.
- Typical scale: 60 to 100 players, 4 to 6 courts, a handful of Admins and event-day helpers.
- Event `startTime` means the published arrival/start time and controls automatic registration deadlines and reminders. `gameStartTime` controls planner and round timing only. Calendar entries start at `startTime`, and the confirmation email states both times.
- Events use Australia/Melbourne time. Competition age is measured at 31 December of the event's explicit `competitionYear`.
- Eligibility rules come from the club's published selection policy: <https://chisholmnetball.com/selection-policy/>. The policy reviewed on 27 August 2025 is current evidence, not permission to invent later changes.
- Public registration uses the exact event link. The emailed link and the player's date of birth confirm the parent; the submitter separately confirms authority for the child's details.
- Stripe handles all card data and payment truth. The application never accepts a payment-status bypass.
- Internet access is assumed at check-in. There is no offline mode.
- Public registration and day-of Admin additions are separate workflows. A closed event never needs public registration reopened merely to add a late player.

## Environments and Operational Boundary

- Hosted TEST and production are isolated by domain, database, credentials and mailbox/provider mode.
- Production uses `trials.chisholmnetball.com`; TEST remains at `trials-test.statsball.net` only while hosted TEST is required.
- TEST data is never production data and may not be copied to production except for reviewed configuration: association setup, bib colours, templates, current event-independent settings and explicitly confirmed Admins.
- Production Admins are reviewed individually and use fresh one-time sign-in links. TEST Admin membership alone does not grant production access.
- Production promotion does not require extra approval gates or multiple organisation roles. It remains an operator-controlled, reviewed-commit deployment with validated rollback steps.
- Emergency recovery restores the mailbox, Admin account or infrastructure through provider/committee controls. The application must not contain a shared password, hidden backdoor, bypass link or production reset function.
- Stripe and Gmail credentials live in Infisical. Admin Settings shows when each was last changed there. The running API reads them at startup, so a changed credential (for example a rotated Gmail refresh token) takes effect after the next deploy or restart.

## Capabilities and Constraints

### Event lifecycle and registration deadline

Each event starts as `DRAFT`. Opening an event is a deliberate Admin action. A current-year event clone must not inherit OPEN/CLOSED state, dates, registrations, plans, check-in data, sent messages, PINs or payment sessions.

Every event requires `registrationClosesAt` in Australia/Melbourne time. The Admin confirms it before opening registration. The suggested default is 24 hours before `startTime`, and the deadline cannot be after `startTime`.

When `registrationClosesAt` arrives, public registration closes automatically. An existing accepted registration continues through verification and payment within its own valid deadlines. Closure blocks only new public submissions.

The following states remain conceptually separate even if the UI presents them together operationally:

- Registration acceptance: open or closed by the deadline/manual Admin action.
- Event status: DRAFT, OPEN or CLOSED.
- Check-in: open or closed by an event-day Admin action.
- Plan state: draft, published, and frozen through a completed round.

An Admin may move the deadline earlier or later, provided it remains `<= startTime`. If registration has closed and the Admin wants more public applications, they must set a future deadline and explicitly confirm reopening. On event day, use the Admin late-add workflow instead of reopening public registration.

The public event list shows no DRAFT event. OPEN events accept registration while their deadline permits. CLOSED events can show their public details and policy without allowing a new public registration.

### Eligibility and selection policy

The event stores its `competitionYear`, age limits, policy reference and an effective policy identifier/version. Age is calculated at 31 December of that explicit competition year. Minimum and maximum ages are inclusive.

Eligibility is strict and absolute:

- A player who is outside the event's permitted age range is rejected before a registration record is created, before email verification, before Stripe Checkout and before a hold is established.
- The parent-facing error says why the player is ineligible, including the competition year and applicable age range.
- Admin-assisted entry follows the same rule.
- Admins may not override age eligibility. A different policy requires correcting the event configuration and, where necessary, closing the event and handling any affected payment through the explicit payment-review path.
- An association-only correction neither clears an age flag nor is blocked by one. The flag clears only when an Admin corrects the date of birth to an eligible one.
- An event's effective policy snapshot and eligibility rules stay stable for its existing registrations. Do not silently apply a policy change to an open historical event.
- The public registration form states the eligibility criteria once, before any data entry, and asks for a single confirmation at the end. It does not repeat the criteria beside the confirmation or add a second section menu next to the Details, Verify email and Pay steps.

A submission without valid, complete identity details is rejected. The Admin may not create an estimated DOB or placeholder player identity.

### Registration state and authority

A registration is complete only after:

1. A person authorised to submit the details confirms their authority.
2. The guardian confirms the emailed link with the player's date of birth, within one hour of submitting.
3. Stripe confirms the expected payment amount and currency.

Confirmation proves control of the inbox and knowledge of the player's date of birth, not guardianship, so the separate authority confirmation remains required. Never grant a second address access just because it appears to belong to another guardian. An Admin handles and records disputes.

Use one explicit registration lifecycle. The principal states and transitions are:

| State | Meaning | Principal next actions |
| --- | --- | --- |
| Pending email | Details accepted; emailed link and player date of birth not yet confirmed | Confirm within one hour, Admin-correct email, or be deleted |
| Pending payment | Email verified; Stripe payment not confirmed | Continue/resend Checkout, pay, expire, withdraw |
| Paid | Stripe confirms the exact amount/currency | Check in, withdraw/remove, enter review if a later correction invalidates the record |
| Expired / Failed | Accepted attempt did not complete | Retry with valid Checkout within policy, withdraw, or anonymise |
| Withdrawn | No longer active for the event | Keep history and payment evidence; event-local duplicate/withdrawal reason is recorded |
| Checked in | Paid and physically admitted | Appear in plan, undo check-in where operationally allowed, remove as an early leaver |
| Duplicate | A separate submission identified as the same event/player | Link event-locally to retained registration; keep both records and payment evidence; exclude duplicate from check-in/planning |
| Anonymised | Retention cutoff reached | No public/parent/Admin personal use; retained non-personal aggregates only |

Confirmation and the one-hour limit:

- Confirming needs both the emailed link and the player's date of birth, so a mistyped address does not give a stranger a child's details. Five wrong dates of birth for an address stop further tries for an hour; right answers do not count.
- Families have one hour from submission to confirm, including for day-of additions. Resending the original confirmation does not extend the deadline. If an Admin corrects the email address, the new link gives the family one hour from the correction.
- Confirmation stops at the deadline. Every five minutes the API deletes expired, unconfirmed registrations and their links.
- A failed verification email stays in Needs attention after the registration is deleted, because it can mean the mail provider is down.

When a family submits a player who already has a registration for the event, the screen says the same thing every time. Any help goes by email to the address on file, never to the address just typed. An unpaid registration gets the way to pay, and a withdrawn one says to contact the club.

Duplicate matching uses the event plus exact player name and DOB. A duplicate is not merged into a permanent identity. The retained record remains authoritative for operations, and the duplicate record is marked with an event-local reference and reason. A registration or payment is never resurrected automatically from a late Stripe event; any exceptional reinstatement is an explicit, audited Admin action.

### Parent and guardian portal

- Passwordless sign-in links are single-use, expire after 15 minutes and require an explicit Continue step.
- Sign-in link requests are limited to 3 per address and 30 per network in 15 minutes. Registration verification emails are limited to 10 per address per hour. Limits apply to Admin and parent sign-in alike.
- A parent sign-in lasts up to 12 hours.
- Confirmation links are single-use and last 60 minutes.
- A verified email may manage all confirmed registrations linked to it, including siblings. An unconfirmed registration is not shown, and signing in or changing email never confirms it.
- Parent email addresses are trimmed and lowercased when stored and matched exactly. No character in an address acts as a wildcard, so one family can never reach another family's registrations. Typing capitals when signing in still works.
- Parents can edit or withdraw only confirmed `PENDING` or `PAID` registrations while registration is open. Both actions stop as soon as the player checks in, receives a number, or check-in closes.
- Parents can edit permitted contact and player details and position choices. Before withdrawal, explain that the record stays on file and any fee is not automatically refunded.
- While editing is open, parents may also correct date of birth and member association. The API applies the Admin correction rules (age inside the event's range, no duplicate, active association) and records change history and an audit entry. Date of birth changes are limited to three a day per email and per network, so the duplicate reply can't be used to guess another child's date of birth. A registration flagged for age is corrected only by an Admin. After editing closes, corrections go through the club.
- Manage registrations shows the registration details, including after editing closes.
- Payment status is never parent-editable.
- Email changes require verification at the new address. They update confirmed linked registrations together, notify the old address, invalidate unsuitable old links, preserve reviewable audit history and safely rebind pending Checkout or confirmation work.
- Logout affects only that session. Admin removal or a security response may revoke all relevant sessions.
- Completed registrations state "Complete. Payment confirmed." in words. The Details, Verify email and Pay steps show only while a registration is still pending.
- Parent-facing messages tell families to "contact the club", so every public page ends with the club's email address. An unknown address leads back to Upcoming trials and Manage a registration, never to Admin sign-in.

### Payments

- Card data is never stored; Stripe handles it.
- Stripe is the payment source of truth. No Admin workflow marks a registration paid without confirmed Stripe evidence.
- A registration is complete only after Stripe confirms the expected amount and currency. A mismatch creates a payment review item for manual resolution or refund handling.
- There are no automatic refunds. Removing or withdrawing a paid player does not call Stripe and does not promise a refund; the confirmation copy tells the guardian to contact the club about the payment.
- After a valid confirmation, the application automatically creates or reuses Stripe Checkout and durably sends the secure continuation link. It must not send a known-expired or unusable Checkout link.
- Repeated Checkout links remain governed by the normal hold and expiry rules. A new Checkout may be created after a prior session is confirmed expired, without reopening public registration.
- No new or recovered Checkout is created after the event date (Melbourne time). Payment on the day still works.
- An ambiguous Stripe outcome blocks a second payment attempt until the Admin checks the provider outcome.
- If valid Checkout cannot be created at the final payment reminder, send the parent and the configured Admin mailbox (`chisholmnetball@gmail.com` in production) a clear warning that payment has not been received and the registration is incomplete; provide no dead link and tell both parties to contact the committee immediately.

### Admin late additions and removals

Late additions are Admin-only and do not reopen public registration. The Admin takes complete details from the family on the day and follows the same trust/payment sequence:

1. Validate complete identity details and strict age eligibility.
2. Confirm submitter/guardian authority.
3. Send the confirmation link and await the family's date of birth within one hour; allow resend under the normal rate limit. If the confirmation window expires, the Admin must enter the addition again.
4. Automatically create/reuse Stripe Checkout and send the secure link.
5. Receive confirmed Stripe payment.
6. Admin checks the player in, assigns the next Number and makes them planner-eligible.

A pending day-of addition stays in an Admin queue that shows whether confirmation or payment is missing, until the confirmation window expires or the family pays. It cannot be checked in or added to a plan. After the email is sent and the address is verified, the Admin may show a secure same-origin Checkout QR or link on screen. They must never display card data or bypass verification.

A paid late arrival may be checked in through the Admin workflow even after normal check-in is closed. Public registration and volunteer PIN access remain closed.

A player removed on the day retains their registration, payment evidence and historical rounds. A paid removal does not refund payment. The Admin records a reason (`Duplicate`, `Unable to attend`, `Late withdrawal`, `Ineligible correction`, `Did not arrive` or `Other` with a note), removes the player from future planning, and preserves completed/frozen assignments.
`Duplicate` is not a plain removal or withdrawal reason. Use the duplicate action, which validates the retained registration (same event, exact name and DOB, active and eligible) and records the link. A pending registration cannot be marked a duplicate. Removing or withdrawing a pending registration stops with a conflict if its Checkout session changed after the Admin's request expired the earlier one, so a live provider session is never left behind. Removal and duplicate marking, like corrections, are refused once the event is past its retention cutoff.

The day-of form does not offer family contact details to the Admin browser's autofill.

If removing or adding a player makes the current plan invalid, the Admin sees the exact shortfall. A late addition or removal regenerates only future rounds and never silently changes completed rounds. A removal that doesn't change who is playing leaves the plan alone.

### Check-in and Numbers

- Check-in helpers use a six-to-eight-digit event PIN, available only during the Melbourne event date while check-in is open. A new PIN cannot be a simple run or repeat. After 30 wrong PINs, only one guess every 30 seconds is checked. Existing PINs keep working.
- A volunteer can end check-in on their own phone, and a name search returns nothing until two characters are typed. Search and duplicate matching ignore case, accents, hyphens and straight or curly apostrophes.
- Admin check-in does not need the event PIN but has the same event-day restriction.
- When Admin check-in is opened on any other date, the screen says it only opens on the day of the event (Melbourne time) and offers no retry. A closed check-in says so and points to Event operations.
- QR codes contain only a random token; identifying data is retrieved server-side.
- A paid player is assigned an event-specific Number on check-in. A volunteer never sees parent contacts or payment identifiers.
- Check-in can be closed explicitly by an Admin. Reopening it is an explicit, confirmed operational action.
- Public/PIN check-in closure does not disable Admin late-add completion.
- Closing check-in revokes active volunteer sessions and is audited. There is no separate roster snapshot: the audit log records late additions, removals and duplicate marking with before and after states, and each plan keeps its own record of who played each round. Do not reintroduce persisted roster snapshots without a named user and a screen that reads them.
- A player's Number is unique within an event and never reused there, enforced by the database. Removed players keep their Number; only unassigned players share an empty one.

### Planner and selector sheets

- Seven positions: GS, GA, WA, C, WD, GD, GK. A full court is 14 players per round.
- Players enter up to three distinct ranked position choices; the third is optional.
- Extra-position opt-in is explicit and assignments outside chosen positions are labelled.
- Every active player should be seen on every court. The planner enforces minimum games for each chosen rank, balances extra-position appearances and varies opponents where feasible.
- Never silently relax a constraint. Return the exact shortage, surplus, missing court or position, or time-window problem. Ask the Admin to adjust settings, or accept an explicit warning only where policy allows it.
- Completed rounds are frozen. Manual changes apply only to unfrozen rounds. An Admin may complete/freeze the next round, and regenerate future rounds after a late arrival or early leaver.
- Completing a round records what was played, so a later roster or settings change never blocks it. The planner says when who is playing no longer matches the live plan.
- Event name, venue, date, times and minimum games may change while a plan is live: later rounds are checked against the current values, and printed sheets show the current name, date and venue. Courts, game length and changeover can't change once a round is frozen. The Admin is warned before saving a change that affects the schedule.
- An Admin may take a player out from any later round, in advance. The plan records the last round they play. Until then they can be scheduled in every rebuild and hand edit, but the rules for a full trial (every court, minimum games, even game counts) no longer apply to them. This works for a player with no later games too, without changing any assignment.
- Only completing a round freezes it. Rebuilding from a later round keeps the rounds before it without freezing them. It is refused if someone in those rounds is no longer checked in. A draft can only be published if its frozen rounds match the live plan's.
- An Admin may return a player who was taken out of later rounds, once the player is paid and checked in. Returning them publishes a revision with unchanged assignments and records what they still need as warnings. The Admin then places them by hand or updates the plan under the normal rules.
- Full Game List, Player Statistics and Player Reference are the three planning views. A separate Position View is not maintained because the Full Game List already shows every court and position.
- Player Statistics is sortable by every column and responsive as player summary cards on narrower screens. It labels ranked position counts as Position 1, Position 2 and Position 3 and shows each player's selected positions beside their name.
- Opponent statistics use direct position matchups only: GS–GK, GA–GD, WA–WD and C–C. Unique opponent games counts appearances against opponents faced exactly once. Repeat-opponent games counts every appearance against opponents faced more than once. Together they equal Games. Repeated pairing rows show the number of meetings for each symmetric pair. Other opposing-team players are excluded. Player history uses the same counts.
- The on-screen schedule, statistics and player-reference views support operational decisions; printed selector sheets are the final selection workspace.
- Selector sheets are A4 landscape and show round/court/event header, Team A/Team B written bib-colour names and swatches, position, player Number/name, ranked choices, rating and notes/feedback. When a draft is generated, the Admin chooses selector-sheet position order: default Team A GS–GK / Team B GK–GS, the reverse Team A GK–GS / Team B GS–GK, or GS–GK on both sides. This changes selector-sheet display order only, not generated assignments.
- Round handouts include a Not playing this round list with each resting player's name and Number.
- Player Reference is responsive and uses the full wide-screen report width, with event context above the table and Player/Number frozen while scrolling across rounds. It can be printed or saved to PDF without storing completed selections in the application.
- Round editing supports distinct visual states for dragging, dropping onto a position, substituting a resting player, and dropping into an explicit Not playing zone.
- Blank game sheets provide the same writable selection fields as selector sheets.
- Export formats are print/PDF only. Do not create editable selector-sheet exports, CSV selection records, digital ratings or persisted post-trial selections.
- The Round planner puts its actions first: generate and publish a draft, then complete, reconcile or regenerate during the trial. A draft's schedule preview stays open until it is published. The published schedule is read in the Full Game List; the planner links to it rather than repeating the full table.
- The planner stops trying further round counts after about fifteen seconds. A roster not solved in that time returns the usual no-solution explanation and never relaxes a rule. The forbidden-seat penalty always outweighs any quota bonus, so a feasible roster is not rejected because an owed position pulled an ineligible player into a seat.

### Communications and reminders

Event communications (inside an event) reach that event's families. Association contacts are messaged only from Club communications (`/admin/communications`), which can cover one or more events. The event screen points there and offers no association audience. Admins can preview every selected registration/recipient, with a distinct-email count and visible household grouping, before sending or scheduling. Scheduled sends revalidate eligibility at dispatch; immediate sends must use the reviewed snapshot and reject a changed recipient set. An immediate send interrupted before its deliveries are prepared fails and needs a new preview.

Reusable templates and scheduled messages remain editable only while scheduled. Delivery state and safe retry history are visible in Communications.

Automatic reminders use this schedule in relation to `startTime`:

| Reminder | Audience | Trigger | Conditions and failure behaviour |
| --- | --- | --- | --- |
| Event details | Paid registrations | Lead time 1 before arrival (default 24 hours) | Send once per event/household. Recheck payment before send. Paid status is enough; check-in is not required. |
| Payment completion 1 | Verified, unpaid, non-withdrawn registrations with a valid/recoverable Checkout | Lead time 1 before arrival (default 24 hours) | System-controlled copy says registration is incomplete until payment. Group siblings by verified email. |
| Payment completion 2 | Same audience, if still unpaid | Lead time 2 before arrival (default 1 hour) | Suppressed if paid. If valid Checkout cannot be created, send a parent warning and an Admin warning to the configured Admin mailbox (`chisholmnetball@gmail.com` in production) with no dead link. |

Reminder timing counts back from the event’s arrival time. Admins can set lead time 1 and lead time 2 in Settings, each from 1 to 168 hours. The defaults are 24 hours and 1 hour. Lead time 2 must be less than lead time 1. Changes apply to reminders not yet sent, and each household still receives each stage once. Scheduler timing is window-based because the job runs about every 15 minutes. Each stage has its own idempotency key and sends only once. One Admin manual payment reminder is permitted per registration/state; a changed Checkout or unrelated edit does not reset it.

Reminder copy keeps system-controlled statements such as “registration is incomplete until payment is received”. Event details, dates and venue may be templated. A guardian warning tells them no payment has been received and to contact the club. The Admin warning contains the event, player, registration ID and safe error category, but not Stripe credentials or card data.

An unresolved, failed or ambiguous delivery appears in the Needs attention/Communications workflow. Never automatically retry a delivery with an ambiguous provider outcome. An Admin must first confirm that they accept the risk of a duplicate message.

Association messages link to each event's selection policy (the event's policy URL, or the club default) in `{{eventList}}` and, for a single event, `{{policyUrl}}`. They never attach the policy PDF. Event messages to families don't attach it either: they accept `{{policyUrl}}`, and when the event has a policy PDF the link is added automatically if the message doesn't include it. Each member association has a primary contact name and email. These details are Admin-only and remain until an Admin changes or clears them. Deactivating an association does not erase its contact. For a scheduled association campaign, ineligible contacts are excluded at send time and the remaining valid recipients continue when at least one is eligible.

### Review, audit and exception handling

Admins have one combined Needs attention entry point for:

- Orphaned/ambiguous Stripe outcomes
- Incomplete payment problems
- Verification or email failures
- Failed scheduled messages
- Ambiguous delivery outcomes
- Incomplete late additions
- Registration duplicates/corrections needing review

Keep an item visible until an Admin resolves or acknowledges it. Record the actor, time, short reason, current attempt or state and the action taken. A later job must not silently clear a real provider problem.

- A delivery, scheduled-message or email-verification failure that happens again after an Admin resolved an earlier one raises a new item. Items resolved for an earlier attempt stay resolved, and an open item is not duplicated while it is still open.
- An orphaned-payment review item cannot be resolved while its registration is still pending, because resolving it lets the parent start Checkout again and could take a second payment. Settle it through Stripe (paid) or withdraw the registration first.

The Reports menu provides an audit log for attributable changes across all retained events, with an event filter. Each row shows time, event, actor (the Admin's or parent's email, Check-in volunteer, or System; emails are removed with the registration's other details), action, record type and reason without exposing payment identifiers or read-only page views.

The following state changes require an attributable audit entry with actor, time, before/after state and short reason where relevant:

- Event open/close/reopen and registration deadline changes
- Late addition, removal/withdrawal and duplicate marking
- DOB or association correction, including who confirmed it and how
- Unverified-email correction
- Checkout/payment review or reinstatement
- Round completion/freeze, publication, manual edit and suffix regeneration
- Manual communication send or ambiguous-outcome retry
- Admin roster invite/removal

Read-only searches and page viewing do not need audit records. Export actions record actor, event, time and export type; the export itself is not retained in the application.

### Player history and data privacy

Player history is an Admin-only exact-name-and-DOB search for possible progression across retained event registrations. It never creates a permanent player profile, saves identity links or merges records. Results are candidates that the Admin must manually verify.

History shows only event/season, division, association, position choices, attendance, event-specific Number, round/court/team/position appearances, and opponent-variety measures. It excludes parent contacts, payment identifiers and safeguarding notes.

One family's personal data is never shown to another family. Association contacts are Admin-only. QR/ticket data contains only a random bearer token, and public ticket views stop revealing identifying details after their operational period, which ends seven days after the event. The parent portal drops the ticket link at the same time.

- A public Privacy notice (`/privacy`) is linked from every public page, the registration form and the confirmation emails. Change it in the same release as any change to what is collected, who sees it, which providers hold it or when it is removed.
- No advertising, analytics or third-party tracking. No medical information is collected, and Admin note fields say not to record it. Registering for an All Abilities event (matched by division name) can reveal a disability, so it needs its own consent, checked by the API.
- Admin Help holds the data breach response plan. It names roles, never people, because the site's code is public. Server containment steps are in `deploy/vps/README.md`.
- Operational alerts, such as a failed or skipped retention run and a payment warning copied to the Admin mailbox, go to the club mailbox only.
- Player names and dates of birth are not put in web addresses. Logs and job output must not contain personal data.

### Retention and paper records

- Delete unconfirmed registrations on the five-minute cleanup cycle after the confirmation window expires, including any extension for an Admin email correction.
- Anonymise confirmed but unpaid registrations after 30 days.
- Delete or anonymise completed event registration, communication, plan and audit personal data four calendar years after the event.
- Association contacts remain until an Admin changes or clears them.
- Financial books are maintained separately for at least seven years; the application is not the accounting record.
- Gmail Sent copies follow mailbox/provider retention and are outside the application's four-year period.
- Backups require their own encrypted expiry/restore policy and are not considered application retention overrides. The `netball-vps` platform backs up the database daily to Backblaze B2, encrypted before upload, with a 35-day expiry rule set in the bucket. A restore can bring back removed details until the next cleanup.
- Parents and players see and correct registration details themselves in Manage registrations, signing in with the registration's email; players have no separate accounts. Anything else goes to the club email. No right to have details deleted on request is offered until the law requires it of the club.
- The landing page's Privacy & security section is a short, plain-language summary for parents: what is collected, HTTPS and who can see details, passwordless sign-in, card payment through Stripe, retention periods, and what families can see, change or withdraw. State only what the code enforces, leave out implementation names, and change it in the same release as the Privacy notice when any of those facts change. Do not claim a deletion right, or that details are never shared (providers process them). Do not claim they are never sold unless the club adopts that as policy. Where it gives retention periods, say that payment records, sent emails and backups are kept separately.
- Physio is provided at State Titles and nothing about it is recorded. With All Abilities registrations held, treat the club as covered by the Privacy Act (our reading, not legal advice). The Children's Online Privacy Code, which starts about 10 December 2027, excludes entities that provide a health service, so its deletion right is not expected to apply. Check again before it starts, and if the physio arrangement changes.
- Selector sheets are paper output. Completed ratings and notes are handled and disposed of by the committee; no scans, photos or digital rating records are imported into the app.

## Release and Operational Targets

No additional approval gate is required for production release. The following are engineering expectations rather than organisational roles:

- Support at least 100 players and 6 courts.
- The planner benchmark must remain bounded; current acceptance target is under 15 seconds for the representative 100-player/6-court case.
- Normal local API requests should complete within about two seconds outside deliberate provider calls or long-running generation jobs.
- QR or manual check-in feedback should normally complete within five seconds on the expected network and device.
- On hosted TEST, web, API and job containers drop all Linux capabilities, prevent privilege escalation and limit each container to 256 processes. After deployment, verify web and API health with those limits in place.
- Jobs and recovery instructions for the API runtime image must work without npm or npx. Run scripts with `node --import tsx` from `/app/apps/api`.
- Reminder and retention jobs complete or report an explicit failure; silent success is not acceptable.
- A failed or partly skipped retention run emails the sender mailbox, without personal data.
- Tests, build and dependency audit pass before a deploy.
- Admin, parent and volunteer browser flows are checked after material user-flow changes.
- Payment TEST and mail TEST work before a provider-related release.
- Printable selector output remains readable and correctly oriented.
- Admin release notes (Admin Help, Release notes) are updated with each user-visible release, in plain Australian English, newest first.
- Phone layouts at 390 px keep Admin search and filters usable. Roster search and filter buttons stay visible, and toggle buttons show which option is selected.

## Brand Commitments

The Chisholm Netball name and logo appear on public registration, emails and selector sheets. Preserve the club's existing blackletter wordmark and deep-plum visual identity as recorded in `DESIGN.md`, but keep the interface clearer and more practical than the public club site. The club's Roboto text is a theme default, not a commitment.

TEST screens and emails always say they are TEST. Production screens never carry TEST language once launched.

## Evidence on Hand

- Chisholm Netball's public site and published selection policy.
- The club's logo as a vector SVG (`apps/web/public/chisholm-netball-logo.svg`), optimised to about 55 KB, so it stays sharp at any screen density and on printed sheets.
- Hosted TEST on the shared VPS and local/CI fake integrations demonstrate the current implementation boundaries. They do not prove how future live production will behave.
- No testimonials, customer quotes or usage numbers exist and none should be invented.

## Product Principles

- Never silently relax a rule. Explain the exact gap and the safe adjustment.
- Strict eligibility and confirmed payment come before roster participation; convenience never becomes a bypass.
- Parent and operator state must be clear: what happened, what is still missing and what to do next.
- One Admin role is sufficient, but every consequential Admin action is attributable.
- Collect and expose only the personal data the trial needs, and never reveal one family's record to another.
- Work on a busy trial day: fast, glanceable and forgiving without rewriting completed history.
- Admin navigation is grouped by task: Events and Communications as direct links, Reports (Registration overview, Player history, Club audit log), Club setup (Member associations, Bib colours, Settings) and Help on the right. Only one menu is open at a time; Escape or a click elsewhere closes it.
- Use Australian English in all user-facing copy (colour, anonymise, authorised).

## Accessibility & Inclusion

Target WCAG 2.2 AA across public registration, parent management, ticket pages, Admin screens, scanner use, emails and printed sheets. A parent may have accessibility needs even when the player does not. Keyboard access, readable status text, non-colour-only state, camera/manual fallback and clear black-and-white printing are requirements, not optional polish.
