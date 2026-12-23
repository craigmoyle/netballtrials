# Trials TEST on the VPS

Trials TEST runs at `https://trials-test.statsball.net` from this directory. It is separate from Stats, with its own Compose project (`netball-trials`), images, env file and systemd timers. Start the `netball-vps` platform repo first; it provides the shared PostgreSQL and TLS edge.

There is no Trials production deployment. TEST uses `NODE_ENV=production`, `APP_ENV=testing`, HTTPS, secure cookies, the `netballtrials_test` database and restricted Admin access. `https://trials.chisholmnetball.com` is only the future production destination. These files do not target or activate it, and no production Compose profile is provided. Never copy TEST data, sessions or operational history into a future production deployment.

## Host layout

- `/opt/netball/netballtrials` – checkout of `main`
- `/opt/netball/trials.env` – Trials secrets (mode `0600`, root-only); template in `trials.env.example`
- `/opt/netball/platform.env` – platform secrets, owned by `netball-vps`
- `/usr/local/libexec/netball-trials/github-deploy-receiver.sh` – reviewed receiver, root-owned and outside all deployed source

`TRIALS_DB_PASSWORD` and `TRIALS_RUNTIME_DB_PASSWORD` must match across the platform and Trials env files. Use distinct, unquoted random hex values.

## Deploy

Use the protected GitHub `test` environment for the supported recovery-safe deployment path. Run **Deploy Trials TEST** from `main`: choose `check` for a non-mutating preflight, then `deploy` to reconstruct `trials.env`, archive the previous source and deploy. GitHub holds the deploy-only SSH key, SSH host key and environment values needed to recreate `/opt/netball/trials.env` if either the laptop copy or the VPS copy is lost.

The request contains only a protocol version, mode, expected SHA and allowlisted env values, followed by `end` and EOF. It contains no archive or executable files. The installed receiver starts with a fixed, clean environment, reads bounded lines as data (never shell-sources them), serialises requests, and fetches `refs/heads/main` over HTTPS directly from **`craigmoyle/netballtrials`** into a fresh root-only directory. It compares the independently resolved commit with the requested SHA before extracting or executing anything. A claimed SHA alone is not authority. If `main` advances after dispatch, the request fails closed: rerun on current `main`. `check` creates and removes temporary root-only files but changes no installed source, secrets or services.

Each request line is limited to 4096 characters. Store GitHub `test` variables and secrets without surrounding quotes; the workflow names any setting it rejects. Env keys are allowlisted and unique; values must be unquoted ASCII letters/digits or `_./:@%+=,-` (empty optional values are allowed). Whitespace, quotes, dollar expansion, backticks, backslashes, unknown keys and trailing records are rejected, not interpreted.

`main` is the code approval boundary. Configure GitHub rules to require reviewed changes and successful CI before merge, block force pushes/deletion and restrict bypasses; restrict the `test` environment to `main` and approved operators. A compromised deployment key may request deployment of current approved `main` and submit TEST configuration; it must not grant arbitrary root code execution. A compromised maintainer able to change approved `main` remains a privileged-code threat.

Manual operator deployments remain available for Admin work:

```sh
cd /opt/netball/netballtrials/deploy/vps
sudo ./deploy.sh
```

The manual Admin SSH credential is intentionally separate from the GitHub deployment key. The deployment key runs only the installed forced command below, never a receiver from `/opt/netball/netballtrials`. It cannot start an interactive shell or run arbitrary Admin commands.

### One-time host installation (or upgrade from the old uploaded-bundle receiver)

Run these as the human host administrator on Debian/Ubuntu, **after reviewing these changes and merging them to protected `main`**. Install `git`, `ca-certificates`, `sudo` and the existing Docker/Compose prerequisites. Do not copy a receiver from an SSH upload or let CI update the installed receiver. Future receiver updates require this same independent Admin review and installation.

```sh
sudo apt-get update
sudo apt-get install -y git ca-certificates sudo
# New dedicated account; do not reuse an Admin or Docker-group account.
sudo useradd --system --create-home --home-dir /var/lib/netball-trials-deploy --shell /bin/bash netball-trials-deploy
sudo passwd -l netball-trials-deploy
sudo chown -R root:root /var/lib/netball-trials-deploy
sudo chmod -R go-w /var/lib/netball-trials-deploy
sudo chmod 0755 /var/lib/netball-trials-deploy
sudo install -d -o root -g root -m 0755 /var/lib/netball-trials-deploy/.ssh

# Fresh independent fetch, with no inherited Git configuration/hooks.
review=$(sudo mktemp -d /root/netball-trials-receiver-review.XXXXXX)
sudo env -i PATH=/usr/bin:/bin HOME=/root GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
  git clone --template= --depth=1 --branch main --single-branch https://github.com/craigmoyle/netballtrials.git "$review/source"
sudo git -C "$review/source" rev-parse HEAD
# Compare this SHA with the reviewed main commit in GitHub; stop on mismatch.
sudo less "$review/source/deploy/vps/github-deploy-receiver.sh"
sudo install -d -o root -g root -m 0755 /usr/local/libexec/netball-trials
sudo install -o root -g root -m 0755 "$review/source/deploy/vps/github-deploy-receiver.sh" \
  /usr/local/libexec/netball-trials/github-deploy-receiver.sh
sudo rm -rf "$review"

# Protect all executable/configuration ancestors and existing deployed source.
sudo chown root:root /opt/netball /usr/local /usr/local/libexec /usr/local/libexec/netball-trials
sudo chmod go-w /opt/netball /usr/local /usr/local/libexec /usr/local/libexec/netball-trials
sudo chown -R root:root /opt/netball/netballtrials /opt/netball/netball-vps
sudo chmod -R go-w /opt/netball/netballtrials /opt/netball/netball-vps
sudo chown root:root /opt/netball/trials.env /opt/netball/platform.env
sudo chmod 0600 /opt/netball/trials.env /opt/netball/platform.env
```

If the dedicated account already exists, skip `useradd`, verify its home/shell and remove **all** old credentials and sudo grants. `id netball-trials-deploy` must show no `sudo`, `docker`, or other privileged groups. The account must not own or be able to write `/opt/netball`, the platform checkout/config, installed receiver, home, `.ssh`, or any ancestor of these paths. Remove the old deployment key from every other account; a forced command is useless if the same key can still open an Admin shell.

Create `/var/lib/netball-trials-deploy/.ssh/authorized_keys` using `sudoedit` with exactly this single line, replacing only the public-key placeholder (not the command):

```text
restrict,command="/usr/bin/sudo -n -- /usr/local/libexec/netball-trials/github-deploy-receiver.sh" ssh-ed25519 AAAA_REPLACE_WITH_GITHUB_DEPLOY_PUBLIC_KEY github-trials-test
```

```sh
sudo chown root:root /var/lib/netball-trials-deploy/.ssh/authorized_keys
# 0644, not 0600: sshd reads this file as the deploy user. It holds only a public key.
sudo chmod 0644 /var/lib/netball-trials-deploy/.ssh/authorized_keys
sudo visudo -f /etc/sudoers.d/netball-trials-deploy
```

The sudoers file must contain exactly this grant. The final `""` means **no arguments**; do not omit it, allow `env`, add wildcards, or grant access to uploaded/checkout scripts:

```sudoers
Defaults:netball-trials-deploy env_reset
Defaults:netball-trials-deploy secure_path=/usr/bin:/bin
netball-trials-deploy ALL=(root) NOPASSWD: NOSETENV: /usr/local/libexec/netball-trials/github-deploy-receiver.sh ""
```

```sh
sudo chown root:root /etc/sudoers.d/netball-trials-deploy
sudo chmod 0440 /etc/sudoers.d/netball-trials-deploy
sudo visudo -cf /etc/sudoers
sudo -l -U netball-trials-deploy
sudo -u netball-trials-deploy sudo -n /usr/bin/id  # MUST be denied
sudo -u netball-trials-deploy sudo -n /usr/local/libexec/netball-trials/github-deploy-receiver.sh --clean  # MUST be denied
```

Keep SSH `PermitUserEnvironment no` (the default), do not accept shell/Git/loader variables via `AcceptEnv`, and do not configure an alternate writable `AuthorizedKeysFile` for this account. `restrict` disables PTY, forwarding and user rc files. Set GitHub environment variable `VPS_SSH_USER=netball-trials-deploy`, set the matching dedicated private key in `VPS_SSH_PRIVATE_KEY`, and pin the independently verified server host key in `VPS_HOST_KEY`. Rotate the old deploy key and remove its broad sudoers grants during this upgrade. Old workflows uploading tar bundles are intentionally incompatible. Run workflow `check` after installation; only then explicitly request `deploy`.

`deploy.sh` validates root ownership, mode, provider configuration, hex-only database passwords, platform/env agreement, Compose files, platform networks and the running database. `deploy.sh check` stops after that preflight without changing files or services. A normal deployment serialises migrations and jobs, builds images, applies the idempotent runtime-role grants, runs migrations, checks internal edge routing and waits for API/web health before enabling both timers. If it fails before API/schema mutation, the script automatically restarts the previous timers. After mutation starts, a failed deployment deliberately leaves jobs paused for diagnosis. The previous source remains in a dated `/opt/netball/netballtrials-pre-…` directory. The role-upgrade script can still run manually and never prints passwords.

After deployment, verify `https://trials-test.statsball.net/` and `/api/health`. Keep `TRIALS_DOMAIN` on that TEST hostname. `trials.chisholmnetball.com` is not an alternate value for this profile. Leave `VITE_API_URL` empty so browser requests use the same-origin `/api` route. Keep local development on fake payments and in-memory email; never enable hosted integrations locally.

## Request path

Client → edge (TLS, `netball-vps`) → `trials-web` (static files, headers, API proxy) → `trials-api`. `trials-web` trusts only the exact edge IP (`172.30.50.2`), and `trials-api` trusts only `trials-web` (`172.30.30.2`). The API health route checks PostgreSQL; `/web-health` checks the static web process separately.

The internal Caddy runs as `1000:1000` on port 8080 with a read-only root filesystem (apart from a small `/data` tmpfs), all capabilities dropped and no privilege escalation. Its admin listener and config persistence are disabled; TLS/certificate storage belongs to the platform edge, not this container. API and health responses are always `no-store, max-age=0`; the global `no-cache` fallback only applies when no cache policy exists, so it cannot weaken an upstream `no-store`. Fingerprinted assets remain immutable.

## Access and operations

- Admin sign-in is by email link, so every Admin mailbox must have MFA enabled. Hosted TEST allows up to five Admin accounts; Admin sessions expire after seven days.
- Stripe TEST credentials and other provider secrets come from Infisical's `test` namespace, not the env file.
- Real test email goes only to current Admins; other recipients are simulated.
- Volunteer PINs need six digits; legacy four-digit PINs are rejected.

## Jobs and timers

The API image has no `npm`. Run one-off operator scripts with `node` from `/app/apps/api`, for example `node --import tsx src/scripts/reconcile-delivery.ts`.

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
