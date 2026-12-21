# Prefer a managed, logically isolated multi-association platform

Status: parked — not required for Chisholm. Relevant only if the product is offered to other organisations. Revisit when at least one association has confirmed that it wants to run trials in the product.

## Context

Trials currently assumes one Chisholm deployment: one database, Admin roster, Stripe/Gmail credential set, domain, legal identity, timezone and visual theme. A possible future requirement is to support a small number of associations while keeping Admins, data, branding and bring-your-own provider credentials separate.

Associations would run their own trials, each with its own portal, branding and Admins, for up to five associations. Their interest has not been canvassed yet. Each association is the data controller for its own registrations; the platform operator acts on its behalf.

The operating intent is a centrally managed white-label platform, not self-service SaaS. Logical separation is acceptable, and physical database isolation is not mandatory. This direction is parked because there is no decision to support other associations yet.

## Decision

If the product pursues multi-association support, use one tenant-aware application and one shared PostgreSQL database, with explicit Organization boundaries and PostgreSQL Row Level Security.

```text
Organization / Association
├── branding and public copy
├── domain, legal identity and privacy details
├── timezone, locale and eligibility rules
├── planner and workflow configuration
├── Admin membership and sessions
├── Stripe and Gmail provider references
├── email templates and association contacts
├── events, registrations, plans and audit history
└── retention and operational settings
```

- A request derives its Organization from its hostname or trusted deployment routing, never from an arbitrary client-supplied organisation ID.
- Give every directly tenant-owned record an `organizationId`, or reach it through an unambiguously tenant-owned parent.
- Require every request and background job to establish an explicit Organization context before querying tenant data.
- PostgreSQL RLS is a second enforcement boundary; application filters alone are not sufficient.
- Admins, Admin sessions, parent sessions, volunteer sessions, login tokens and parent tokens are organisation-bound.
- A single email address may have roles in multiple organizations, but those authorities and sessions remain separate.
- Stripe and Gmail credentials remain outside the application database, referenced through organisation-specific secret-store paths.
- Stripe webhook endpoints resolve the Organization and webhook secret before accepting payment evidence.
- Organization and event configuration is versioned or snapshotted when existing operational records depend on it.
- Association Admins may manage only their own organisation. Cross-organisation support administration requires a separate, explicit platform role if later needed.

Keep these configuration layers separate:

- **Safety invariants:** authenticated access, auditability, payment evidence, data isolation and no silent rule relaxation. These are not customisable.
- **Organization configuration:** branding, legal/privacy copy, domain, timezone, policy, eligibility, planner rules, reminder timing, provider references and templates.
- **Event configuration:** fee, dates/weeks, venue, courts, durations, minimums and the effective policy snapshot.

Use validated, bounded configuration. Do not allow arbitrary code or fully free-form Admin-edited workflows.

## Associations, databases and providers

Prefer logical database isolation to a fleet of dedicated instances for a small, centrally managed set of associations. Each Organization still needs separate logical data, Admins, sessions and provider accounts.

Each Organization brings its own Stripe account, Gmail/mailbox credentials, domain and privacy/policy material. Store provider references as organisation-specific Infisical paths. Do not store raw secrets in the product database.

## Choice still open

With up to five associations and unconfirmed interest, the choice between this ADR's shared database with row-level security, one schema per association, and a dedicated instance per association is deferred until the number of committed associations is known. `docs/reviews/2026-12-21-adr-review.md` compares them. Nothing here should start before an association commits.

## Rejected alternatives

### Dedicated instance per association

This provides physical isolation and simpler query scoping, but multiplies deployments, migrations, monitoring, backups, secret rotation, certificates and operational support. Keep it as an option for a future regulated or contractually separated customer.

### Shared database with manual organisation filters only

This is smaller initially, but one omitted filter can disclose another Organization’s personal or payment data. It does not satisfy the intended security posture.

### Self-service SaaS

The proposed product is centrally managed for a small number of associations. Billing, onboarding, tenant self-provisioning, platform support roles and per-tenant subscriptions add substantial work without a current business decision to justify them.

## Consequences

- Most application services, DTOs, queries, jobs, exports and audit queries gain an Organization context.
- Chisholm becomes Organization 1 rather than receiving a separate product path.
- Branding cannot remain in global CSS, static assets or hard-coded copy; it must be resolved from trusted Organization configuration.
- Payment, mail and reminder services become Organization-resolved dependencies rather than process-global providers.
- Retention, backups, restore and deletion need Organization-aware operational procedures.
- Each association being the data controller means a data-processing agreement, a privacy notice per association, and an export and exit process are needed before any association goes live.
- Cross-tenant tests become a release requirement, including direct-ID, token, search, audit and background-job cases.
- Implement a future physical-isolation requirement as an operational boundary for that Organization, rather than redefining the product model.

## Suggested order if revisited

1. Confirm that at least one real second association is committed.
2. Add Organization, memberships and RLS tenant context before adding theme configuration.
3. Scope every existing Chisholm query and background job to Organization 1; add cross-tenant denial tests.
4. Resolve Stripe and Gmail providers by Organization.
5. Move branding, domain, legal copy, timezone and policy rules into validated Organization configuration.
6. Add managed Organization provisioning and backup/restore procedures.
7. Migrate a second association only after isolation, recovery and provider-failure rehearsals pass.

This ADR deliberately does not schedule implementation. It records a direction to revisit without expanding current product scope.
