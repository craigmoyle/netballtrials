## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues for `craigmoyle/netballtrials`; use `gh`. PRs are not a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Product and domain docs

For product truth, scope, user rules, and acceptance targets, read `PRODUCT.md`. For interface decisions, read `DESIGN.md`. Do not duplicate those requirements here.

For terminology and architecture decisions, follow `docs/agents/domain.md`. Treat an ADR's status as its scheduling authority; do not turn a future-direction ADR into implementation scope without an explicit request.

### Core workflow boundaries

- Parent access, email change, registration mutation, and Admin follow-up live in separate `apps/api/src/parents/` modules. Import the bounded module directly; keep `service.ts` as a compatibility façade.
- Outbound email preparation belongs in `prepareDeliveryRows`; preserve batch conflict detection, recipient normalization, and the reminder-only recipient-extension rule.
- Planner changes must preserve verified output and the warm-worker timeout/busy/recovery contract. Treat `npm run benchmark:planner --workspace=@netball-trials/api` as a required regression check.
- Keep one browser scenario per `apps/web/e2e/*.e2e.ts` file and put shared setup in `helpers.ts`, so Playwright's four CI shards remain balanced.
