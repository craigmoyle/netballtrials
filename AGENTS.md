## Agent skills

### Issue tracker

Track issues and specs in GitHub Issues for `craigmoyle/netballtrials`, using `gh`. Do not use PRs for triage. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human` and `wontfix`. See `docs/agents/triage-labels.md`.

### Product and domain docs

Read `PRODUCT.md` for product truth, scope, user rules and acceptance targets. Read `DESIGN.md` for interface decisions. Keep those requirements in their source files rather than duplicating them here.

Follow `docs/agents/domain.md` for terminology and architecture decisions. Treat an ADR's status as its scheduling authority. Do not turn a future-direction ADR into implementation scope unless the task explicitly asks for it.

### Core workflow boundaries

- Keep parent access, email changes, registration mutation and Admin follow-up in separate `apps/api/src/parents/` modules. Import the bounded module directly; keep `service.ts` as a compatibility façade.
- Prepare outbound email in `prepareDeliveryRows`. Preserve batch conflict detection, recipient normalisation and the reminder-only recipient-extension rule.
- Preserve verified planner output and the warm-worker timeout/busy/recovery contract. Run `npm run benchmark:planner --workspace=@netball-trials/api` as a required regression check after planner changes.
- Keep one browser scenario in each `apps/web/e2e/*.e2e.ts` file and shared setup in `helpers.ts`. This keeps Playwright's four CI shards balanced.
- Add an entry to `apps/web/src/admin/release-notes.ts` for each user-visible change, newest first.
- Put mobile `@media` overrides in `apps/web/src/styles.css` after the base rule they change. An earlier media rule loses to a later base rule, which once hid the roster filters on phones.
- Deploy hosted TEST with the Deploy Trials TEST workflow from `main`: run `check`, then `deploy`. See `deploy/vps/README.md`.
