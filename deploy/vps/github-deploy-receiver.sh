#!/bin/bash -p
# Install outside the checkout; only this root-owned entry accepts SSH input.
set -euo pipefail
if [[ $# == 0 ]]; then
  exec /usr/bin/env -i PATH=/usr/bin:/bin HOME=/root LC_ALL=C \
    GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
    /bin/bash -p /usr/local/libexec/netball-trials/github-deploy-receiver.sh --clean
fi
[[ $# == 1 && "$1" == --clean ]] || exit 1
[[ $EUID -eq 0 ]] || { echo 'Run this receiver as root.' >&2; exit 1; }
umask 077
cd /

reject() { echo 'Invalid deployment request.' >&2; exit 1; }
read_line() {
  local input
  IFS= read -r -t 30 -n 4097 input || reject
  [[ "$input" != *$'\r'* && ${#input} -le 4096 ]] || reject
  printf -v "$1" '%s' "$input"
}

work=$(mktemp -d /tmp/netball-trials-github.XXXXXX)
trap 'rm -rf "$work"' EXIT
read_line protocol
[[ "$protocol" == netball-trials-v1 ]] || reject
read_line mode
[[ "$mode" == check || "$mode" == deploy ]] || reject
read_line requested_commit
[[ "$requested_commit" =~ ^[0-9a-f]{40}$ ]] || reject

# Data only: never source a submitted env file or accept Compose/Git/path controls.
seen='|'
: > "$work/trials.env"
for ((i=0; i<32; i++)); do
  read_line line
  [[ "$line" != end ]] || break
  [[ "$line" == *=* ]] || reject
  key=${line%%=*}
  value=${line#*=}
  case "$key" in
    TRIALS_DOMAIN|TRIALS_DB_PASSWORD|TRIALS_RUNTIME_DB_PASSWORD|PAYMENT_PROVIDER|ENABLE_TEST_INTEGRATIONS|INFISICAL_API_URL|INFISICAL_UNIVERSAL_AUTH_CLIENT_ID|INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET|INFISICAL_PROJECT_ID|INFISICAL_ENVIRONMENT|INFISICAL_SECRET_PATH) ;;
    *) reject ;;
  esac
  [[ "$seen" != *"|$key|"* && "$value" != *[!a-zA-Z0-9_./:@%+=,-]* ]] || reject
  seen+="$key|"
  printf '%s\n' "$line" >> "$work/trials.env"
done
[[ "$line" == end ]] || reject
if IFS= read -r -t 5 -n 1 extra; then reject; else [[ $? == 1 ]] || reject; fi

# Serialize source/env replacement too, not only deploy.sh's migration phase.
exec 8>/run/lock/netball-trials-deploy.lock
flock -w 1800 8
# main is the approval boundary: repository rules must require review and passing CI.
git init --quiet --template= "$work/repo"
git -C "$work/repo" fetch --no-tags --depth=1 \
  https://github.com/craigmoyle/netballtrials.git refs/heads/main
commit=$(git -C "$work/repo" rev-parse --verify 'FETCH_HEAD^{commit}')
[[ "$commit" == "$requested_commit" ]] || { echo 'Requested commit is not the current approved main; rerun the workflow.' >&2; exit 1; }
mkdir "$work/source"
git -C "$work/repo" archive --format=tar "$commit" | tar -x --no-same-owner -C "$work/source"
chmod -R u=rwX,go=rX "$work/source"
NETBALL_TRIALS_ENV_FILE="$work/trials.env" "$work/source/deploy/vps/deploy.sh" check
[[ "$mode" == deploy ]] || exit 0

backup="/opt/netball/netballtrials-pre-${commit:0:7}"
if [[ -e "$backup" ]]; then
  backup+="-$(date -u +%Y%m%dT%H%M%SZ)-$$"
fi
mv /opt/netball/netballtrials "$backup"
if ! cp -a "$work/source" /opt/netball/netballtrials; then
  rm -rf /opt/netball/netballtrials
  mv "$backup" /opt/netball/netballtrials
  exit 1
fi
install -o root -g root -m 0600 "$work/trials.env" /opt/netball/trials.env

if ! /opt/netball/netballtrials/deploy/vps/deploy.sh deploy; then
  echo "Deployment failed. Previous source retained at $backup." >&2
  exit 1
fi

echo "Deployed commit $commit; previous source retained at $backup."
