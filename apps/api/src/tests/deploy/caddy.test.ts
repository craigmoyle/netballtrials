import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const caddyfile = readFileSync(new URL('../../../../../deploy/vps/Caddyfile.web', import.meta.url), 'utf8');
const dockerfile = readFileSync(new URL('../../../../../deploy/vps/Dockerfile.web', import.meta.url), 'utf8');
const compose = readFileSync(new URL('../../../../../deploy/vps/compose.yaml', import.meta.url), 'utf8');

describe('Trials web Caddy config', () => {
  it('allows the Trials scanner camera', () => {
    expect(caddyfile).toContain('Permissions-Policy "camera=(self), microphone=(), geolocation=()"');
  });

  it('trusts only the exact edge IP when deriving client IPs', () => {
    expect(caddyfile).toContain('trusted_proxies static 172.30.50.2');
    expect(caddyfile).not.toContain('172.30.50.0/24');
    expect(caddyfile).toContain('header_up X-Forwarded-For {client_ip}');
  });

  it('runs without root, capabilities, an admin listener or writable config', () => {
    expect(dockerfile.trimEnd()).toMatch(/USER 1000:1000$/);
    expect(caddyfile).toContain('admin off');
    expect(caddyfile).toContain('persist_config off');
    const web = compose.split('\n  trials-web:\n')[1].split('\n  trials-migrate:\n')[0];
    expect(web).toContain('read_only: true');
    expect(web).toContain("tmpfs: ['/data:uid=1000,gid=1000,mode=700']");
    expect(web).toContain('cap_drop: [ALL]');
    expect(web).toContain('security_opt: [no-new-privileges:true]');
    expect(web).not.toContain('ports:');
  });

  it('does not replace upstream no-store with a global cache default', () => {
    expect(caddyfile).toContain('?Cache-Control "no-cache"');
    expect(caddyfile).not.toMatch(/^\s+Cache-Control "no-cache"/m);
    const api = caddyfile.split('handle @api {')[1].split('\n\t\t@assets')[0];
    expect(api).toContain('header >Cache-Control "no-store, max-age=0"');
    expect(caddyfile).toContain('header Cache-Control "public, max-age=31536000, immutable"');
  });

  it('exposes a web-only health endpoint', () => {
    expect(caddyfile).toContain('path /web-health');
    expect(caddyfile).toContain('respond "ok" 200');
  });
});
