# Netball Trials

React/Vite web app and Fastify/Prisma API for Chisholm Netball Region trials. Requires Node.js 22+ and PostgreSQL.

## Local development

```sh
docker --context rancher-desktop compose up -d db
npm install
cp apps/api/.env.example apps/api/.env
cd apps/api && npx prisma migrate dev
```

The sample `DATABASE_URL` points to Rancher Desktop's host-mapped PostgreSQL on port 55432. Override it for a different local PostgreSQL instance. `APP_ENV=testing` selects fake payments and in-memory email. `NODE_ENV` is separate and controls Node runtime behaviour. From the repository root, run `npm run dev:api` and `npm run dev:web` in separate terminals. Vite proxies `/api` to `http://localhost:3000`; set `VITE_API_PROXY_TARGET` if the API runs elsewhere. Local development always uses the fake payment provider. Never deploy that provider or its signature outside development or tests.

## Rancher Desktop local test stack

Rancher Desktop must be running with Docker/Compose support. This is a disposable local UI environment. It is not Kubernetes, and it does not use production services or credentials. If the Docker CLI is not already using Rancher Desktop, pass its context explicitly rather than changing the global context:

```sh
docker --context rancher-desktop compose up --build -d
```

Open the web app at `http://localhost:5173`. The API runs at `http://localhost:3000`, the local test-control service at `http://localhost:3001`, and PostgreSQL's optional host port is `55432`. All published ports bind to `127.0.0.1`. Vite hot-reloads web and shared-type source changes. The Compose web service polls Rancher Desktop's bind mount every 500 ms, while host-run Vite uses its native watcher. Restart the API service after source changes; this recreates the seeded fixtures and clears the in-memory mail outbox. Rebuild after changing dependencies or a Dockerfile:

```sh
docker --context rancher-desktop compose restart api
docker --context rancher-desktop compose up --build -d
```

The API uses `netballtrials_test`, fake Checkout and an in-memory mailer. On startup, it applies migrations and seeds sample events. Public registration sends an email-confirmation link first. The parent must confirm it before continuing to the local test-payment simulation, which never takes a real payment. A separate paid fixture covers ticket, QR and calendar UI review. The stack makes no Stripe or Gmail requests. Inspect local magic links and messages at `http://localhost:3001/__test/outbox`. Restore fixtures with `curl -X POST http://localhost:3001/__test/reset`. The control endpoints are test-only and published on the host loopback.

Run the browser suite while the Compose stack is up to reuse its services:

```sh
npm run test:e2e
```

To test without resetting a running stack, create a separate disposable database ending in `_test`. Point `E2E_DATABASE_URL` at it, then choose unused `E2E_WEB_PORT`, `E2E_API_PORT` and `E2E_CONTROL_PORT` values. Set `CI=1` to require fresh servers instead of reusing listeners. Playwright stops the servers it starts when the run finishes.

With the Compose API and web services stopped, Playwright starts its own and uses `E2E_DATABASE_URL` (default `postgresql://postgres:postgres@localhost:5432/netballtrials_test`). If only the Rancher database service is running on port 55432, set `E2E_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/netballtrials_test`. Rancher PostgreSQL uses its own named volume, separate from host PostgreSQL and other Compose projects. The volume contains `netballtrials` for host-run development and `netballtrials_test` for E2E. Stop the stack without deleting those databases by running `docker --context rancher-desktop compose down`. Add `--volumes` only when you intend to erase both local databases.

Hosted provider-integration testing is opt-in via `ENABLE_TEST_INTEGRATIONS=true`; it is valid only with `APP_ENV=testing`, `NODE_ENV=production`, HTTPS origins, secure cookies, a database ending in `_test`, `PAYMENT_PROVIDER=stripe`, and an Infisical machine identity scoped to the `test` namespace. Store only Stripe `sk_test_` credentials and Gmail OAuth credentials in that Infisical namespace—direct provider credentials in the API environment are rejected. Admin access is managed through the database-backed roster in Settings. Bootstrap the first TEST Admin as `cmoyle@gmail.com`; Admins can invite and remove committee members there, with a five-Admin maximum in hosted TEST. Once invited, each Admin can request their own sign-in links. Real TEST email is sent only to current Admins from the `cmoyle@gmail.com` test mailbox; messages to non-Admin addresses are simulated in the Admin-only outbox and expire after 24 hours, while their links retain their normal expiry. Local DEV remains fake and must not enable this mode. Test access is Admin-only except health checks, sign-in link requests, and signature-verified Stripe webhooks. Static web assets may be fetched publicly.

## Future production API

`https://trials.chisholmnetball.com` is the future production destination only. No production VPS deploy profile exists yet. The current VPS files target hosted TEST; do not switch them to production or use them to copy TEST data. When a reviewed production deployment is created, provide environment variables through its secret/configuration system. Do not commit `.env` or credentials. Set `NODE_ENV=production`, `APP_ENV=production`, `PAYMENT_PROVIDER=stripe`, `DATABASE_URL`, public `WEB_ORIGIN` and `API_PUBLIC_URL`, `SESSION_COOKIE_SECURE=true`, and the Infisical Cloud machine-identity settings (`INFISICAL_UNIVERSAL_AUTH_CLIENT_ID`, `INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET`, `INFISICAL_PROJECT_ID`, `INFISICAL_ENVIRONMENT`, and `INFISICAL_SECRET_PATH`; `INFISICAL_API_URL` defaults to the US Cloud endpoint). Before starting the first API instance, create two secrets in that project/environment/path: `STRIPE_INTEGRATION` with a live `sk_live_` `secretKey` and `webhookSecret`, and `GMAIL_INTEGRATION` with `clientId`, `clientSecret` and an offline `refreshToken`. Keep the machine identity narrowly scoped to this project, environment and path. Stripe and Gmail credential values are managed directly in Infisical; Settings shows their availability but does not expose credential inputs. The Settings page can test and change the non-secret Infisical Cloud endpoint, project, environment and path. Only non-secret Infisical connection metadata is stored in the application database. The Universal Auth client ID and secret remain in deployment secret settings; both integration secret records must exist at a destination before switching. Direct environment credentials remain supported for existing deployments; this Settings page only manages non-secret Infisical connection metadata. A Stripe key rotation must also be reflected in the Stripe webhook endpoint's signing secret. The OAuth consent setup must request offline access and the narrow `https://www.googleapis.com/auth/gmail.send` scope; Production uses the Chisholm mailbox as its configured sender and reply-to; the hosted TEST deployment uses the approved test mailbox instead. `WEB_ORIGIN` must be the exact browser origin. If deployed behind a reverse proxy, set `TRUST_PROXY` only to that proxy's exact IPs/CIDRs so request rate limits use the client address without trusting arbitrary forwarded headers. Startup fails if Infisical credentials are missing or incomplete, insecure cookies or non-HTTPS production origins are configured, or any mailer other than the Gmail API provider is injected.

Use a separate test deployment with `NODE_ENV=production`, `APP_ENV=testing`, a separate database whose name ends in `_test`, HTTPS/secure cookies, and restricted access. Keep the integration flag disabled by default; when the hosted TEST profile is deliberately enabled, it uses Stripe test keys and the Infisical `test` namespace under the controls above. Otherwise payments and email remain fake. `APP_ENV=testing` is not sufficient by itself to enable provider integrations. `INFISICAL_ENVIRONMENT` selects the secrets namespace and is not the deployment-stage flag.

## Hosted Trials TEST

Trials TEST runs at `https://trials-test.statsball.net` on the VPS with `APP_ENV=testing`, `NODE_ENV=production`, a dedicated `_test` database, HTTPS and secure cookies. Its TEST data and Admin roster were migrated to the VPS, old sessions and login tokens were cleared, and both current-Admin sign-in and Stripe TEST were verified. Real TEST email is limited to current Admins and every TEST message is clearly marked. There is no Trials production deployment in scope; `https://trials.chisholmnetball.com` remains a future target only.

The VPS deployment and operator instructions are in [`deploy/vps`](deploy/vps).

Parents must verify their email before continuing to Checkout. The passwordless **Manage registrations** portal groups registrations by verified parent email, including siblings. Sign-in and verification links are single-use, expire after 15 minutes and require an explicit Continue step. Email verification proves control of the inbox, not guardianship. The separate registration authority confirmation is still required. Parents can update permitted details or withdraw before event closure; withdrawals do not refund payment. If the first Stripe Checkout starts in the final 35 minutes of a pending hold, the deadline is extended once to give Checkout a valid session window. Email-address changes require verification at the new address and notify the old verified address. Admins can correct an unverified typo after confirming it with the family; the corrected address is not applied until it is verified. Admins can review before-and-after registration changes and send payment follow-up only to verified addresses.

Run the commands below from `apps/api` (`/app/apps/api` in the API image). The runtime image has Node.js but no npm.

Local development uses an in-memory mailer and sends no messages. Preview reminders safely with `node --import tsx src/scripts/send-reminders.ts --dry-run`; live reminder runs refuse non-production mode. Production uses the Gmail API with OAuth, not SMTP. After provisioning OAuth credentials, create the first admin once with `node --import tsx src/scripts/bootstrap-admin.ts admin@example.com`. Invite later Admins through Admin Settings. Admins can edit automatic confirmation and reminder copy in Settings; required confirmation details, ticket links, the QR image and calendar attachments remain app-managed. The first reminder lead time (event details and first payment reminder) defaults to 24 hours. The final payment reminder defaults to 1 hour. Both can be set from 1 to 168 hours, and the final one must be less than the first. Schedule `node --import tsx src/scripts/send-reminders.ts` at least every 15 minutes; it sends when an event enters the configured lead-time window and dispatches due scheduled communications. Schedule `node --import tsx src/scripts/retention.ts` daily, using the selected host's scheduler. The retention job anonymizes incomplete submissions after 30 days, deletes or anonymises completed event registration, communication, plan and audit personal data four calendar years after the event, and prunes expired parent/Admin links, sessions and idle rate-limit buckets. It does not cover Gmail Sent copies, member-association contacts, financial books, or database backups. Association contacts stay until an Admin changes or clears them. Maintain the incorporated association's financial records separately for at least seven years. Gmail copies follow the mailbox/provider retention policy; configure and verify database backup expiry separately with the hosting provider.

### Mail and retention recovery

Monitor scheduler exit codes and stderr. Retention exits **1** when an expired event has unresolved `SENDING` deliveries or interrupted claims (`AMBIGUOUS` with `delivery_interrupted_after_claim`). It reports event IDs, delivery IDs and attempt numbers, but no recipient details. Other events can still be cleaned, and a zero anonymised count does not mean retention is complete. A claim blocks cleanup indefinitely until the worker finishes or an operator resolves it. A stale lease or elapsed time does **not** prove that a worker has stopped.

For an abandoned claim:

1. Identify the original API/reminder worker, stop it, and prevent it from resuming or being restarted with that in-flight send. Check all relevant instances/jobs. If you cannot establish that the original worker is stopped, do not acknowledge or resolve the claim; wait or investigate. Database fencing cannot cancel a provider request or erase a live worker's memory.
2. Inspect the delivery ID and current attempt number from the retention report (or the `EmailLog` record) and verify that `DATABASE_URL` targets the intended database. Check provider evidence separately: use `verified-sent` only when that exact delivery was confirmed sent; use `unknown` if the outcome cannot be established. Neither age nor absence of a provider record proves non-delivery.
3. With the deployment's database configuration loaded, run this operator-only command from `apps/api`, substituting the inspected ID and attempt number:

   ```sh
   node --import tsx src/scripts/reconcile-delivery.ts \
     --delivery-id '<delivery-id>' --expected-attempt 2 \
     --outcome unknown --acknowledge-worker-stopped
   ```

   For independently verified delivery, replace `unknown` with `verified-sent`. The acknowledgement is mandatory. This CLI makes no Gmail calls and sends no email; there is no public recovery endpoint. It transactionally resolves only the exact unresolved claim. A changed/completed claim or different attempt exits nonzero without modifying it; inspect again rather than blindly increasing the expected attempt. The original worker's late completion cannot overwrite the resolution. `sentAt` for `verified-sent` records reconciliation time, not a reconstructed provider timestamp.
4. Rerun `node --import tsx src/scripts/retention.ts` and check its exit code. `unknown` becomes ordinary `AMBIGUOUS`, never an automatic resend, and no longer blocks cleanup. Before the retention cutoff, a separate explicit ambiguous retry is possible but may duplicate a message; assess that risk first. Do not retry expired data or backdate the job clock to bypass retention.

If event details change after a reminder batch is created, its original content stays immutable. Reminder errors report unsent rows and newly paid households omitted from that batch (one registration ID per distinct address), even if every original delivery was sent. Send an updated message manually to the affected households using the current details; do not replay the old venue/time or silently resend the entire batch.

## Checks

```sh
npm test
npm run build
npx tsc -p apps/web/tsconfig.json --noEmit
npm audit
```

API tests use `apps/api/.env.test` and refuse to run against a database whose name does not end in `_test`. Never override that guard to point tests at production data.

Browser acceptance tests run with `npm run test:e2e`. They require a local Google Chrome installation and use Playwright against the guarded `netballtrials_test` database; the E2E server applies migrations and resets that database between tests. The test API uses the in-memory mailer and fake checkout provider; no Gmail or Stripe requests are made, and the checkout return remains pending. A separately pre-seeded ticket fixture exercises ticket rendering without claiming a payment. The suite runs Chromium via Chrome (verified here with Chrome 155.0.8059.40) at 1280×900, 768×1024 and 390×844 viewports, with axe checks on selected screens; this is not a WCAG conformance assessment. The volunteer E2E flow uses manual lookup. Component tests mock the camera decoder, so camera QR scanning has not been exercised end-to-end; no physical QR/camera, outdoor-light or club-printer acceptance test has been run. The PDF check uses Chrome headless print-to-PDF, not a physical printer.
