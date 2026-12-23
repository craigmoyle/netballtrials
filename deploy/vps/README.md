# Trials TEST on the VPS

Trials TEST runs at `https://trials-test.statsball.net` from this directory. It is separate from Stats, with its own Compose project (`netball-trials`), images, env file and systemd timers. Start the `netball-vps` platform repo first; it provides the shared PostgreSQL and TLS edge.

There is no Trials production deployment. TEST uses `NODE_ENV=production`, `APP_ENV=testing`, HTTPS, secure cookies, the `netballtrials_test` database and restricted Admin access. `https://trials.chisholmnetball.com` is only the future production destination. These files do not target or activate it, and no production Compose profile is provided. Never copy TEST data, sessions or operational history into a future production deployment.

## Host layout

- `/opt/netball/netballtrials` – checkout of `main`
- `/opt/netball/trials.env` – Trials secrets (mode `0600`, root-only); template in `trials.env.example`
- `/opt/netball/platform.env` – platform secrets, owned by `netball-vps`

`TRIALS_DB_PASSWORD` and `TRIALS_RUNTIME_DB_PASSWORD` must match across the platform and Trials env files. Use distinct, unquoted random hex values.

## Deploy

Use the protected GitHub `test` environment for the supported recovery-safe deployment path. Run **Deploy Trials TEST** from `main`: choose `check` for a non-mutating preflight, then `deploy` to reconstruct `trials.env`, archive the previous source and deploy. GitHub holds the deploy-only SSH key, SSH host key and environment values needed to recreate `/opt/netball/trials.env` if either the laptop copy or the VPS copy is lost.

Manual operator deployments remain available for Admin work:

```sh
cd /opt/netball/netballtrials/deploy/vps
sudo ./deploy.sh
```

The manual Admin SSH credential is intentionally separate from the GitHub deployment key. The deployment key runs through the forced command in `github-deploy-receiver.sh`. It cannot start an interactive shell or run arbitrary Admin commands.

`deploy.sh` validates root ownership, mode, provider configuration, hex-only database passwords, platform/env agreement, Compose files, platform networks and the running database. `deploy.sh check` stops after that preflight without changing files or services. A normal deployment serialises migrations and jobs, builds images, applies the idempotent runtime-role grants, runs migrations, checks internal edge routing and waits for API/web health before enabling both timers. If it fails before API/schema mutation, the script automatically restarts the previous timers. After mutation starts, a failed deployment deliberately leaves jobs paused for diagnosis. The previous source remains in a dated `/opt/netball/netballtrials-pre-…` directory. The role-upgrade script can still run manually and never prints passwords.

After deployment, verify `https://trials-test.statsball.net/` and `/api/health`. Keep `TRIALS_DOMAIN` on that TEST hostname. `trials.chisholmnetball.com` is not an alternate value for this profile. Leave `VITE_API_URL` empty so browser requests use the same-origin `/api` route. Keep local development on fake payments and in-memory email; never enable hosted integrations locally.

## Request path

Client → edge (TLS, `netball-vps`) → `trials-web` (static files, headers, API proxy) → `trials-api`. `trials-web` trusts only the exact edge IP (`172.30.50.2`), and `trials-api` trusts only `trials-web` (`172.30.30.2`). The API health route checks PostgreSQL; `/web-health` checks the static web process separately.

## Access and operations

- Admin sign-in is by email link, so every Admin mailbox must have MFA enabled. Hosted TEST allows up to five Admin accounts; Admin sessions expire after seven days.
- Stripe TEST credentials and other provider secrets come from Infisical's `test` namespace, not the env file.
- Real test email goes only to current Admins; other recipients are simulated.
- Volunteer PINs need six digits; legacy four-digit PINs are rejected.

## Jobs and timers

- `netball-trials-reminders` runs every 15 minutes. Hosted TEST integrations send reminders and retries live. The fake-provider profile performs a safe dry run with no external sends or state changes.
- `netball-trials-retention` runs daily at 03:00 local server time and removes expired personal data.
- If that job fails or has to skip an event, `netball-trials-retention-alert` emails the sender address (`MAIL_FROM`). Send one by hand to check mail works: `sudo systemctl start netball-trials-retention-alert.service`. Nothing alerts if the timer itself never runs or Docker is down.

Run scheduled jobs manually with `sudo systemctl start netball-trials-reminders.service` or `sudo systemctl start netball-trials-retention.service`. These units use the same lock as migrations, so scheduled/manual jobs cannot overlap a migration.

## Rules

- Never run `docker compose down -v`. The `netball_postgres_data` volume is owned by the platform project and holds all databases.
- The `netball-vps` platform backs up the database daily to Backblaze B2, encrypted before upload. Its README covers restore and retention.

## Breach containment

For the technical lead. The plan itself (who does what, assessing and notifying) is under Help, Data breach plan, in the Admin site. These names are for hosted TEST; update them when production exists.

```sh
# Save the logs first. A redeploy loses them.
sudo docker logs netball-trials-trials-api-1 > breach-logs.txt 2>&1
# Restart (re-reads Infisical), or stop the app
sudo docker restart netball-trials-trials-api-1
sudo docker stop netball-trials-trials-api-1
# Stop scheduled reminder emails
sudo systemctl stop netball-trials-reminders.timer
# Sign everyone out and cancel every emailed link
sudo docker exec netball-db-1 psql -U netball_host_admin -d netballtrials_test -c 'DELETE FROM "Session"; DELETE FROM "LoginToken"; DELETE FROM "ParentAccessSession"; DELETE FROM "ParentAccessToken"; DELETE FROM "CheckInSession";'
```

Cancelling links also cancels unconfirmed sign-ups' confirmation links, so those families may need to register again. Start the app and the reminder timer again when it is safe.
