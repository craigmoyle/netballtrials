import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const deployScript = readFileSync(new URL('../../../../../deploy/vps/deploy.sh', import.meta.url), 'utf8');
const compose = readFileSync(new URL('../../../../../deploy/vps/compose.yaml', import.meta.url), 'utf8');
const remindersService = readFileSync(new URL('../../../../../deploy/vps/systemd/netball-trials-reminders.service', import.meta.url), 'utf8');
const retentionService = readFileSync(new URL('../../../../../deploy/vps/systemd/netball-trials-retention.service', import.meta.url), 'utf8');
const alertService = readFileSync(new URL('../../../../../deploy/vps/systemd/netball-trials-retention-alert.service', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../../../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const deployWorkflow = readFileSync(new URL('../../../../../.github/workflows/deploy-test.yml', import.meta.url), 'utf8');
const receiver = readFileSync(new URL('../../../../../deploy/vps/github-deploy-receiver.sh', import.meta.url), 'utf8');

function serviceBlock(name: string) {
  const match = compose.match(new RegExp(`^  ${name}:\\n[\\s\\S]*?(?=^  [a-z0-9-]+:|^networks:)`, 'm'));
  expect(match).not.toBeNull();
  return match?.[0] ?? '';
}

describe('Trials VPS operations', () => {
  it('preflights the environment and running platform before deployment', () => {
    expect(deployScript).toMatch(/read_env_value/);
    expect(deployScript).toContain('NETBALL_PLATFORM_COMPOSE_FILE');
    expect(deployScript).toMatch(/docker network inspect/);
    expect(deployScript).toMatch(/pg_isready/);
    expect(deployScript).toContain('MUTATION_STARTED');
    expect(deployScript).toContain('0:600');
    expect(deployScript).toContain('[:xdigit:]');
    expect(deployScript).toMatch(/ps -q edge/);
    expect(deployScript).toContain('--header="Host: $TRIALS_DOMAIN"');
    expect(deployScript).toContain('308');
    expect(deployScript).toContain('http://trials-web:8080/api/health');
    expect(deployScript).toContain('PLATFORM_TRIALS_DB_PASSWORD');
    expect(deployScript).toContain('PLATFORM_TRIALS_RUNTIME_DB_PASSWORD');
    expect(deployScript).toContain('PLATFORM_TRIALS_DOMAIN');
    expect(deployScript).toContain('./upgrade-trials-runtime-role.sh');
  });

  it('supports a non-mutating GitHub deployment preflight', () => {
    expect(deployScript).toContain('[[ "$MODE" == deploy || "$MODE" == check ]]');
    expect(deployScript).toContain('if [[ "$MODE" == check ]]; then');
    expect(deployScript).toContain('no files or services were changed');
    expect(deployWorkflow).toContain('environment: test');
    expect(deployWorkflow).toContain("if: github.ref == 'refs/heads/main'");
    expect(deployWorkflow).toContain('options: [check, deploy]');
    expect(deployWorkflow).toContain('StrictHostKeyChecking=yes');
  });

  it('reconstructs hosted TEST configuration without committing it', () => {
    expect(deployWorkflow).toContain('VPS_SSH_PRIVATE_KEY');
    expect(deployWorkflow).toContain('TRIALS_DB_PASSWORD: ${{ secrets.TRIALS_DB_PASSWORD }}');
    expect(deployWorkflow).toContain('trials.env');
    expect(deployWorkflow).not.toMatch(/TRIALS_DB_PASSWORD=[0-9a-f]{16,}/);
    expect(receiver).toContain('netballtrials-pre-');
    expect(receiver).toContain('NETBALL_TRIALS_ENV_FILE');
    expect(receiver).toContain('chmod -R u=rwX,go=rX "$work/source"');
    expect(receiver).toContain('https://github.com/craigmoyle/netballtrials.git refs/heads/main');
    expect(deployWorkflow).toContain("printf 'netball-trials-v1\\n%s\\n'");
    expect(deployWorkflow).not.toContain('git archive');
    expect(deployWorkflow).not.toContain('tar -cz');
  });

  it('documents only a root-owned installed forced command with a no-argument sudo grant', () => {
    const readme = readFileSync(new URL('../../../../../deploy/vps/README.md', import.meta.url), 'utf8');
    const entry = '/usr/local/libexec/netball-trials/github-deploy-receiver.sh';
    expect(readme).toContain(`restrict,command="/usr/bin/sudo -n -- ${entry}" ssh-ed25519`);
    expect(readme).toContain(`netball-trials-deploy ALL=(root) NOPASSWD: NOSETENV: ${entry} ""`);
    expect(readme).toContain('sudo install -o root -g root -m 0755');
    expect(deployWorkflow).toContain('DEPLOY_MODE: ${{ inputs.mode }}');
    expect(deployWorkflow).not.toContain("'${{ inputs.mode }}'");
  });

  it.each([
    ['PAYMENT_PROVIDER="s3cret"', 'PAYMENT_PROVIDER'],
    ['s3cret fragment=of a multi-line value', 'a multi-line value'],
  ])('names a rejected setting without printing its value (%s)', (line, name) => {
    const check = deployWorkflow.match(/^ +while IFS= read -r line; do\n[\s\S]*?\n +done < .*$/m)![0].replace(/done < .*$/, 'done');
    const result = spawnSync('bash', ['-c', `set -euo pipefail\n${check}`], { input: `TRIALS_DOMAIN=ok.example\n${line}\n`, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`value: ${name}.`);
    expect(result.stderr).not.toContain('s3cret');
  });

  it('keeps authorized_keys readable by the account sshd reads it as', () => {
    const readme = readFileSync(new URL('../../../../../deploy/vps/README.md', import.meta.url), 'utf8');
    expect(readme).toContain('chmod 0644 /var/lib/netball-trials-deploy/.ssh/authorized_keys');
  });

  it('serializes migration and timer jobs with one lock', () => {
    expect(deployScript).toContain('/run/lock/netball-trials-operations.lock');
    expect(remindersService).toContain('/run/lock/netball-trials-operations.lock');
    expect(retentionService).toContain('/run/lock/netball-trials-operations.lock');
  });

  it('emails an alert whenever the retention unit fails', () => {
    expect(retentionService).toContain('OnFailure=netball-trials-retention-alert.service');
    expect(alertService).toContain('run --rm --no-deps trials-retention-alert');
    // The alert must not queue behind the lock, which may be why retention failed.
    expect(alertService).not.toContain('flock');
    expect(serviceBlock('trials-retention-alert')).toContain('environment: *jobs-env');
    expect(deployScript).toContain('systemd/netball-trials-retention-alert.service');
  });

  it('keeps the required verify check dependent on every other job', () => {
    const gate = workflow.slice(workflow.indexOf('\n  verify:'), workflow.indexOf('\n  e2e:'));
    expect(gate).toContain('needs: [test, artifacts, e2e]');
    // Without this a failed dependency skips the job, and a skipped required check counts as passing.
    expect(gate).toContain('if: always()');
    expect(gate).toContain('needs.test.result }}" = success');
    expect(gate).toContain('needs.artifacts.result }}" = success');
    expect(gate).toContain('needs.e2e.result }}" = success');
  });

  it('waits for healthy services before enabling and verifying both timers', () => {
    expect(deployScript).toMatch(/up -d --no-deps --wait/);
    expect(deployScript).toMatch(/systemctl enable --now.*netball-trials-reminders\.timer.*netball-trials-retention\.timer/s);
    expect(deployScript).toContain('systemctl is-enabled --quiet');
    expect(deployScript).toContain('systemctl is-active --quiet');
  });

  it('defines a distinct healthcheck for the static web container', () => {
    const web = serviceBlock('trials-web');
    expect(web).toContain('http://127.0.0.1:8080/web-health');
  });

  it('runs the privileged migration job as an unprivileged user', () => {
    expect(serviceBlock('trials-migrate')).toContain('user: "1000:1000"');
  });

  it.each(['trials-api', 'trials-web', 'trials-migrate', 'trials-reminders', 'trials-retention', 'trials-retention-alert', 'trials-seed-test'])('drops privileges in %s', (service) => {
    expect(compose).toMatch(/^x-hardened: &hardened\n  cap_drop: \[ALL\]\n  security_opt: \[no-new-privileges:true\]\n  pids_limit: 256$/m);
    expect(serviceBlock(service)).toContain('<<: *hardened');
  });

  // The runtime image ships without npm, so a job command that calls it would only fail on the host.
  it('runs jobs with node from scripts that exist', () => {
    expect(compose).not.toMatch(/\bnpm\b/);
    const scripts = [...compose.matchAll(/src\/scripts\/[a-z-]+\.ts/g)].map(([path]) => path);
    expect(scripts).toHaveLength(5);
    for (const path of scripts) expect(() => readFileSync(new URL(`../../../${path}`, import.meta.url))).not.toThrow();
  });

  it('dry-runs the scheduler when hosted TEST integrations are fake', () => {
    expect(serviceBlock('trials-reminders')).toContain('ENABLE_TEST_INTEGRATIONS');
    expect(serviceBlock('trials-reminders')).toContain('--dry-run');
  });

  it.each(['trials-migrate', 'trials-seed-test'])('keeps %s off the general egress network', (service) => {
    expect(serviceBlock(service)).not.toContain('trials_egress');
  });

  it('validates deployment configuration and images in CI', () => {
    expect(workflow).toContain('docker compose --env-file');
    expect(workflow).toContain('target api-runtime');
    expect(workflow).toContain('deploy/vps/Dockerfile.web');
    expect(workflow).toMatch(/--entrypoint caddy[\s\S]*validate --config/);
  });
});
