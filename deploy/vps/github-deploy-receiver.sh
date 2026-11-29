#!/usr/bin/env bash
# Forced-command receiver for GitHub's separate TEST deployment SSH key.
set -euo pipefail
umask 077

work=$(mktemp -d /tmp/netball-trials-github.XXXXXX)
trap 'rm -rf "$work"' EXIT
tar -xz --no-same-owner -C "$work"

for required in deploy-mode commit source/deploy/vps/deploy.sh source/package.json trials.env; do
  [[ -e "$work/$required" ]] || { echo 'Invalid deployment bundle.' >&2; exit 1; }
done
# The receiver's restrictive umask also applies while extracting untrusted input.
# Restore normal repository readability before Docker copies files into images.
chmod -R u=rwX,go=rX "$work/source"
mode=$(tr -d '\r\n' < "$work/deploy-mode")
commit=$(tr -d '\r\n' < "$work/commit")
[[ "$mode" == check || "$mode" == deploy ]] || { echo 'Invalid deployment mode.' >&2; exit 1; }
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid deployment commit.' >&2; exit 1; }
chmod 0600 "$work/trials.env"
sudo chown root:root "$work/trials.env"

if [[ "$mode" == check ]]; then
  sudo env NETBALL_TRIALS_ENV_FILE="$work/trials.env" \
    "$work/source/deploy/vps/deploy.sh" check
  exit 0
fi

backup="/opt/netball/netballtrials-pre-${commit:0:7}"
if [[ -e "$backup" ]]; then
  backup+="-$(date -u +%Y%m%dT%H%M%SZ)"
fi
sudo mv /opt/netball/netballtrials "$backup"
if ! sudo cp -a "$work/source" /opt/netball/netballtrials; then
  sudo mv "$backup" /opt/netball/netballtrials
  exit 1
fi
sudo install -o root -g root -m 0600 "$work/trials.env" /opt/netball/trials.env

if ! sudo /opt/netball/netballtrials/deploy/vps/deploy.sh; then
  echo "Deployment failed. Previous source retained at $backup." >&2
  exit 1
fi

echo "Deployed commit $commit; previous source retained at $backup."
