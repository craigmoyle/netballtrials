# Model trials as a series with explicit weekly operations

Status: accepted — architecture direction; implementation not scheduled yet.

## Context

The current product models each Event as one date and stores attendance, check-in state, the active plan and planning settings on that Event. This works for a single-day trial, but cannot safely represent a screening week followed by a second week for the successful athletes, and later weeks after further cuts.

The feature must still support ordinary single-day trials. It must preserve one registration and payment, keep the player Number stable across the series, and leave completed weekly history unchanged.

Record this before production cutover. Do not run a compatibility-first migration that carries the old single-date model alongside the corrected one.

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

- A paid, eligible registration covers the whole series.
- A player keeps the same Number across all weeks.
- Each player checks in separately for each invited week.
- A cut is represented by a `cutEffectiveWeek` on the series Registration and an attributable audit event.
- Eligibility for a week is derived. A registration is invited when it is paid, eligible and not withdrawn, and its cut has not taken effect for that week.
- Successful athletes go through to the next week. Selectors identify the players who do not progress, and the Admin records each of those as a cut. Anyone not cut progresses automatically, so putting the successful group through to a second week needs no per-player action.
- A cut player remains paid and visible in historical records, cannot check in or be planned for the affected or later weeks, and can be explicitly reinstated by an Admin.
- A no-show is attendance state, not a cut. It requires a separate Admin selection decision.
- Reinstating a player changes future eligibility only; it never rewrites completed weeks or completed rounds.
- Every plan, completed-round boundary, attendance record, PIN and check-in state belongs to one Trial Week.
- New weeks begin with no attendance and no plan. Registration state is not copied into operational week records.
- Each week may have different date, venue, arrival/game/finish times, courts and planner settings.

Do not add a `TrialWeekParticipant` table. Derive participant eligibility from Registration and the cut-effective week unless a future requirement proves that approach insufficient.

Do not keep the old single-date API as a parallel compatibility model. Before production, migrate TEST records directly to the new shape. Make code and routes explicitly week-scoped wherever the operation is weekly.

## Single-day trials

A single-day trial is a Trial Series with exactly one Trial Week.

- Public registration, payment, QR/ticket, Number, check-in and print workflows remain familiar.
- The UI uses “Trial date” for a one-week series.
- Week labels appear only when the series contains multiple weeks.
- No cut controls are needed unless the Admin adds a later week.

## Rejected alternatives

### Linked separate Events

This would reuse more of the current implementation, but could duplicate payments, tickets, reminders and roster state. It would also fragment cut decisions, parent access and cross-week reporting.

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

## Suggested implementation sequence

1. Replace the schema shape and seed one `TrialWeek` for existing TEST events.
2. Move attendance and check-in to week-scoped records while keeping one series-level Number.
3. Add audited cut/progression/reinstatement operations.
4. Move planner revisions, round completion and print outputs under `TrialWeek`.
5. Make reminders, parent portal, tickets, retention and history week-aware.
6. Add end-to-end single-week and multi-week regression coverage before production cutover.

This ADR deliberately does not schedule implementation. It fixes the domain boundary so future planning can refer to it without reopening the architecture discussion.
