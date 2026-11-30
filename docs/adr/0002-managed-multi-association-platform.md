# Prefer a managed, logically isolated multi-association platform

Status: parked — future architecture direction; implementation not scheduled.

## Context

Trials currently assumes one Chisholm deployment: one database, Admin roster, Stripe/Gmail credential set, domain, legal identity, timezone and visual theme. A possible future requirement is to let a small number of associations use the application while keeping Admins, data, branding and bring-your-own provider credentials separate.

The operating intent is a centrally managed white-label platform, not self-service SaaS. Logical separation is acceptable, so physical database isolation is not mandatory. This direction is parked because there is no decision yet that the product should support other associations.

## Decision

If multi-association support is pursued, use one tenant-aware application and one shared PostgreSQL database with explicit Organization boundaries and PostgreSQL Row Level Security.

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

- A request derives its Organization from its hostname or trusted deployment routing, never from an arbitrary client-supplied organization ID.
- Every directly tenant-owned record carries an `organizationId` or is reached through an unambiguously tenant-owned parent.
- Every request and background job establishes an explicit Organization context before tenant data is queried.
- PostgreSQL RLS is a second enforcement boundary; application filters alone are not sufficient.
- Admins, Admin sessions, parent sessions, volunteer sessions, login tokens and parent tokens are organization-bound.
- A single email address may have roles in multiple organizations, but those authorities and sessions remain separate.
- Stripe and Gmail credentials remain outside the application database, referenced through organization-specific secret-store paths.
- Stripe webhook endpoints resolve the Organization and webhook secret before accepting payment evidence.
- Organization and event configuration is versioned or snapshotted when existing operational records depend on it.
- Association Admins may manage only their own organization. Cross-organization support administration requires a separate, explicit platform role if later needed.

Treat these configuration layers separately:

- **Safety invariants:** authenticated access, auditability, payment evidence, data isolation and no silent rule relaxation. These are not customizable.
- **Organization configuration:** branding, legal/privacy copy, domain, timezone, policy, eligibility, planner rules, reminder timing, provider references and templates.
- **Event configuration:** fee, dates/weeks, venue, courts, durations, minimums and the effective policy snapshot.

Use validated, bounded configuration rather than arbitrary code or fully free-form Admin-edited workflows.

## Associations, databases and providers

Logical database isolation is preferred to a fleet of dedicated instances for a small centrally managed set of associations. Each Organization still needs independent logical data, Admins, sessions and provider accounts.

Each Organization brings its own Stripe account, Gmail/mailbox credentials, domain and privacy/policy material. Provider references should be stored as organization-specific Infisical paths; raw secrets should not be stored in the product database.

## Rejected alternatives

### Dedicated instance per association

This gives physical isolation and simpler query scoping, but multiplies deployments, migrations, monitoring, backups, secret rotation, certificates and operational support. It remains a viable exception for a future regulated or contractually separated customer.

### Shared database with manual organization filters only

This is smaller initially, but one omitted filter can disclose another Organization’s personal or payment data. It does not satisfy the intended security posture.

### Self-service SaaS

The proposed product is centrally managed for a small number of associations. Billing, onboarding, tenant self-provisioning, platform support roles and per-tenant subscriptions add substantial work without a current business decision to justify it.

## Consequences

- Most application services, DTOs, queries, jobs, exports and audit queries gain an Organization context.
- Chisholm becomes Organization 1 rather than receiving a separate product path.
- Branding cannot remain in global CSS, static assets or hard-coded copy; it must be resolved from trusted Organization configuration.
- Payment, mail and reminder services become Organization-resolved dependencies rather than process-global providers.
- Retention, backups, restore and deletion need Organization-aware operational procedures.
- Cross-tenant tests become a release requirement, including direct-ID, token, search, audit and background-job cases.
- A future requirement for physical isolation can be implemented as an operational boundary for a particular Organization rather than redefining the product model.

## Suggested order if revisited

1. Confirm that at least one real second association is committed.
2. Add Organization, memberships and RLS tenant context before adding theme configuration.
3. Scope every existing Chisholm query and background job to Organization 1; add cross-tenant denial tests.
4. Resolve Stripe and Gmail providers by Organization.
5. Move branding, domain, legal copy, timezone and policy rules into validated Organization configuration.
6. Add managed Organization provisioning and backup/restore procedures.
7. Migrate a second association only after isolation, recovery and provider-failure rehearsals pass.

Implementation is deliberately not scheduled. This ADR records the direction to revisit without expanding current product scope.
