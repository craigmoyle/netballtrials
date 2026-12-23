import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const receiver = readFileSync(new URL('../../../../../deploy/vps/github-deploy-receiver.sh', import.meta.url), 'utf8');
const commit = 'a'.repeat(40);
const directories: string[] = [];
afterEach(() => directories.splice(0).forEach(path => rmSync(path, { recursive: true, force: true })));

function runReceiver({ mode = 'check', sha = commit, env = 'TRIALS_DOMAIN=trials-test.statsball.net\nTRIALS_DB_PASSWORD=abcd\nTRIALS_RUNTIME_DB_PASSWORD=1234\n', fetchFails = false, deployFails = false, copyFails = false, protocol = 'netball-trials-v1', ending = 'end\n' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'trials-receiver-test-'));
  directories.push(root);
  const bin = join(root, 'bin');
  const host = join(root, 'host');
  const source = join(root, 'approved');
  const log = join(root, 'commands');
  const entry = join(root, 'receiver.sh');
  mkdirSync(bin);
  mkdirSync(join(host, 'netballtrials'), { recursive: true });
  writeFileSync(join(host, 'netballtrials', 'previous'), 'old checkout');
  mkdirSync(join(source, 'deploy/vps'), { recursive: true });
  writeFileSync(join(source, 'deploy/vps/deploy.sh'), `#!/bin/bash\nprintf 'deploy %s env=%s\\n' "$*" "$NETBALL_TRIALS_ENV_FILE" >> '${log}'\nexit ${deployFails ? 1 : 0}\n`);
  chmodSync(join(source, 'deploy/vps/deploy.sh'), 0o755);
  execFileSync('tar', ['-cf', join(root, 'approved.tar'), '-C', source, '.']);
  const mock = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/bash\nprintf '%s\\n' '${name}' "$@" >> '${log}'\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  mock('git', `[[ -z \${NETBALL_TRIALS_ENV_FILE+x} && -z \${NETBALL_PLATFORM_COMPOSE_FILE+x} && -z \${GIT_CONFIG_COUNT+x} && -z \${BASH_ENV+x} ]] || exit 88
case " $* " in
    *' init '*) exit 0 ;;
    *' fetch '*) exit ${fetchFails ? 1 : 0} ;;
    *' rev-parse '*) printf '%s\\n' '${commit}' ;;
    *' archive '*) /bin/cat '${root}/approved.tar' ;;
    *) exit 99 ;;
esac`);
  mock('flock', 'exit 0');
  mock('install', 'args=(); while (( $# )); do case "$1" in -o|-g) shift 2 ;; *) args+=("$1"); shift ;; esac; done\n/usr/bin/install "${args[@]}"');
  if (copyFails) mock('cp', 'exit 1');
  // Substitute fixed host locations only in this test copy; production has no path/env override seam.
  const script = receiver
    .replaceAll('/usr/local/libexec/netball-trials/github-deploy-receiver.sh', entry)
    .replaceAll('/usr/bin:/bin', `${bin}:/usr/bin:/bin`)
    .replaceAll('/opt/netball', host)
    .replaceAll('/run/lock/netball-trials-deploy.lock', join(root, 'deploy.lock'))
    .replace('[[ $EUID -eq 0 ]]', '[[ 1 -eq 1 ]]');
  writeFileSync(entry, script);
  const result = spawnSync('/bin/bash', ['-p', entry], {
    input: `${protocol}\n${mode}\n${sha}\n${env}${ending}`,
    encoding: 'utf8',
    env: { ...process.env, PATH: '/attacker', NETBALL_TRIALS_ENV_FILE: '/attacker/env', NETBALL_PLATFORM_COMPOSE_FILE: '/attacker/compose', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'url.evil.insteadOf', GIT_CONFIG_VALUE_0: 'https://github.com/', BASH_ENV: '/attacker/bashrc' },
  });
  let commands = '';
  try { commands = readFileSync(log, 'utf8'); } catch { /* Rejection before external commands is expected. */ }
  return { ...result, commands, host };
}

describe('trusted GitHub deployment receiver', () => {
  it('fetches only fixed main, checks the independently resolved SHA and preflights without replacing source', () => {
    const result = runReceiver();
    expect(result.status, result.stderr).toBe(0);
    expect(result.commands).toContain('https://github.com/craigmoyle/netballtrials.git\nrefs/heads/main');
    expect(result.commands).toContain('rev-parse\n--verify\nFETCH_HEAD^{commit}');
    expect(result.commands).toContain(`archive\n--format=tar\n${commit}`);
    expect(result.commands).toMatch(/deploy check env=\/tmp\/netball-trials-github\.[^/]+\/trials.env/);
    expect(result.commands).not.toContain('/attacker/');
    expect(readFileSync(join(result.host, 'netballtrials/previous'), 'utf8')).toBe('old checkout');
  });

  it.each([
    { mode: 'shell' },
    { sha: '../../evil' },
    { sha: 'b'.repeat(40) },
    { protocol: 'old-uploaded-tar-protocol' },
    { env: 'PATH=/attacker\n' },
    { env: 'COMPOSE_FILE=/attacker/compose\n' },
    { env: 'GIT_CONFIG_GLOBAL=/attacker/git\n' },
    { ending: '' },
    { ending: 'end\ntrailing data\n' },
    { env: 'TRIALS_DOMAIN=x\nTRIALS_DOMAIN=y\n' },
    { env: 'TRIALS_DOMAIN=$(touch /tmp/evil)\n' },
    { env: 'TRIALS_DOMAIN="quoted"\n' },
    { env: 'TRIALS_DOMAIN=x\r\n' },
    { env: `TRIALS_DOMAIN=${'x'.repeat(4097)}\n` },
    { fetchFails: true },
  ])('rejects invalid/unapproved requests before executing fetched code: %j', options => {
    const result = runReceiver(options);
    expect(result.status).not.toBe(0);
    expect(result.commands).not.toContain('deploy check');
    expect(result.commands).not.toContain('deploy deploy');
    expect(readFileSync(join(result.host, 'netballtrials/previous'), 'utf8')).toBe('old checkout');
  });

  it('deploys independently fetched source and archives the previous checkout', () => {
    const result = runReceiver({ mode: 'deploy' });
    expect(result.status, result.stderr).toBe(0);
    expect(result.commands).toContain('deploy check');
    expect(result.commands).toContain('deploy deploy');
    expect(readFileSync(join(result.host, `netballtrials-pre-${commit.slice(0, 7)}/previous`), 'utf8')).toBe('old checkout');
    expect(readFileSync(join(result.host, 'trials.env'), 'utf8')).toContain('TRIALS_DOMAIN=trials-test.statsball.net');
  });

  it('leaves the live checkout in place when preflight fails', () => {
    const result = runReceiver({ mode: 'deploy', deployFails: true });
    expect(result.status).not.toBe(0);
    expect(readFileSync(join(result.host, 'netballtrials/previous'), 'utf8')).toBe('old checkout');
  });

  it('restores the previous checkout if source installation fails', () => {
    const result = runReceiver({ mode: 'deploy', copyFails: true });
    expect(result.status).not.toBe(0);
    expect(readFileSync(join(result.host, 'netballtrials/previous'), 'utf8')).toBe('old checkout');
  });

  it('uses a privileged-mode shell, a clean fixed environment and a fixed installed entry point', () => {
    expect(receiver).toMatch(/^#!\/bin\/bash -p/);
    expect(receiver).toContain('/usr/bin/env -i');
    expect(receiver).toContain('PATH=/usr/bin:/bin');
    expect(receiver).toContain('/bin/bash -p /usr/local/libexec/netball-trials/github-deploy-receiver.sh');
    expect(receiver).not.toMatch(/(?:^|\n)\s*(?:sudo |source |eval )/);
    expect(receiver).not.toContain('${NETBALL_');
  });
});
