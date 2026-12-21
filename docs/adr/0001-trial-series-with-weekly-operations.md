# Model trials as a series with explicit weekly operations

Status: parked — not required for Chisholm, whose first trial is a single week. This becomes relevant only if the product is offered to other organisations whose trials run over several weeks. If revisited, weekly records (this ADR) are chosen over linking separate Events.

## Context

The current product models each Event as one date and stores attendance, check-in state, the active plan and planning settings on that Event. This works for a single-day trial, but cannot safely represent a trial that runs over more than one week, where some players are cut after week 1 and the rest go through to week 2 (and so on for later weeks).

The feature must still support ordinary single-day trials. It must preserve one registration and payment, keep the player Number stable across the series, and leave completed weekly history unchanged.

Record this so the direction is fixed if it is ever needed. If it is built after Chisholm is live, migrate each existing Event to a series with one week in a single migration, and do not carry the old single-date model alongside the new one.

## Decision

Model a trial as an Event/Trial Series with one or more Trial Weeks.

```text
Trial Series / Event
├── Registration
│   ├── payment and eligibility
│   ├── stable player Number
│   ├── cut-effective week
│   └── selection audit history
└── Trial Week
    ├── date, venue and times
    ├── court and planner settings
    ├── PIN and check-in state
    ├── weekly attendance
    ├── plan revisions and frozen rounds
    └── print outputs
```

- A paid, eligible registration covers the whole series. A player pays once and keeps the same Number across all weeks.
- Each player checks in separately for each invited week.
- A cut is represented by a `cutEffectiveWeek` on the series Registration and an attributable audit event. An Admin enters cuts in the app, expected to be several players at once by Number from the selectors' paper sheets.
- Telling cut players is optional for the app. The Admin may send a message through Communications or tell them outside the app, as the people running the trial prefer.
- Eligibility for a week is derived. A registration is invited when it is paid, eligible and not withdrawn, the week is not before its `firstWeek`, and its cut has not taken effect for that week.
- A player can join after week 1. A late joiner registers and pays through the normal Stripe flow, takes the next Number from the series counter and has a `firstWeek` on the Registration set to the week they join (1 for everyone else). They are invited from that week and are never treated as cut.
- Some players are cut after a week. Those who are not cut go through to the next week, so week 2 is the successful group from week 1. The Admin records each cut player; nobody else needs any action to progress.
- A cut player remains paid and visible in historical records, cannot check in or be planned for the affected or later weeks, and can be explicitly reinstated by an Admin. A cut can be reversed at any time, for example when another player pulls out and the cut player is brought back. Reversal is an audited Admin action.
- A no-show is attendance state, not a cut. It requires a separate Admin selection decision.
- Reinstating a player changes future eligibility only; it never rewrites completed weeks or completed rounds.
- Every plan, completed-round boundary, attendance record, PIN and check-in state belongs to one Trial Week.
- New weeks begin with no attendance and no plan. Registration state is not copied into operational week records.
- The venue is the same for every week. Each week may have a different date, arrival/game/finish times, courts and planner settings.

Do not add a `TrialWeekParticipant` table. Derive participant eligibility from Registration and the cut-effective week unless a future requirement proves that approach insufficient.

Do not keep the old single-date API as a parallel compatibility model. Make code and routes explicitly week-scoped wherever the operation is weekly.

## Single-day trials

A single-day trial is a Trial Series with exactly one Trial Week.

- Public registration, payment, QR/ticket, Number, check-in and print workflows remain familiar.
- The UI uses “Trial date” for a one-week series.
- Week labels appear only when the series contains multiple weeks.
- No cut controls are needed unless the Admin adds a later week.

## Rejected alternatives

### Linked separate Events

This would reuse more of the current implementation, but could duplicate payments, tickets, reminders and roster state. It would also fragment cut decisions, parent access and cross-week reporting. Carrying players into a second Event would need a payment exception (a registration marked paid with no Stripe payment), families would see two entries, and public registration for the second Event would have to be blocked. The owner rejected it on these grounds.

### One Event with one long Plan

Adding dates to rounds would preserve the wrong operational boundary. A shared frozen-round prefix cannot safely represent separate check-ins, cuts and independently finalised weeks.

### Parallel legacy compatibility model

This would reduce short-term migration pressure, but leave a long-lived translation layer and keep single-date assumptions in the product. Trials is not live, so a direct pre-production domain correction is lower risk and produces a simpler system.

## Consequences

- `Event` remains the series-level registration/payment container.
- Date-, check-in-, roster-, planner- and reminder-specific fields move to `TrialWeek` or week-scoped records.
- Public registration and parent access remain event-scoped.
- Check-in, planning, selector sheets, round handouts and weekly reports become week-scoped.
- Reminders and retention must use the relevant week date; retention starts after the final week in the series.
- A cut or reinstatement that changes an existing future-week roster invalidates affected draft plans and requires explicit review/regeneration.
- Series-level history and reports can aggregate weekly attendance and appearances without losing week identity.
- Tickets can continue to use one bearer credential, with the server determining which current weeks the player may attend.

## Open questions

- How a late joiner registers (Admin-assisted, public while registration is open, or both), the registration deadline for later weeks, and whether the full series fee applies.
- The exact cut entry screen.

## Suggested implementation sequence

1. Replace the schema shape and seed one `TrialWeek` for existing TEST events.
2. Move attendance and check-in to week-scoped records while keeping one series-level Number.
3. Add audited cut/progression/reinstatement operations.
4. Move planner revisions, round completion and print outputs under `TrialWeek`.
5. Make reminders, parent portal, tickets, retention and history week-aware.
6. Add end-to-end single-week and multi-week regression coverage before production cutover.

This ADR deliberately does not schedule implementation. It fixes the domain boundary so future planning can refer to it without reopening the architecture discussion.
