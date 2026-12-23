import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { prisma } from '../../db';
import { hashPin } from '../../checkin/pin';
import { openCheckInSession } from '../../checkin/service';
import { resetDb } from '../helpers/db';
import { eventFixture } from '../helpers/fixtures';

const now = new Date('2026-09-12T00:00:00Z');
beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

describe('security telemetry', () => {
  it('bounds invalid-token logs across changing tokens, including malformed input, without secrets', async () => {
    const lines: Record<string, unknown>[] = [];
    const app = createApp({}, { logStream: { write: (line) => { lines.push(JSON.parse(line)); } } });
    try {
      for (let i = 0; i < 9; i++) {
        const response = await app.inject({
          method: 'POST', url: '/api/auth/verify', remoteAddress: i % 2 ? '::ffff:198.51.100.3' : '198.51.100.3',
          payload: { token: i === 0 ? 'short' : `secret-token-${i}`, email: 'secret@example.test' },
          headers: { cookie: 'nt_session=secret-cookie', authorization: 'Bearer secret-auth' },
        });
        expect(response.statusCode).toBe(400);
        expect(response.json()).toEqual({ error: 'link_invalid' });
      }
      const events = lines.filter((line) => line.securityEvent);
      expect(events).toHaveLength(5);
      expect(new Set(events.map((line) => line.clientKey)).size).toBe(1);
      for (const event of events) expect(event).toMatchObject({
        reason: 'invalid_login_token', eventId: null, reqId: expect.any(String), clientKey: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      expect(JSON.stringify(lines)).not.toMatch(/secret|short|198\.51\.100/);
    } finally { await app.close(); }
  });

  it('reports wrong PINs and only one event-lockout transition under database concurrency', async () => {
    const event = await prisma.event.create({ data: eventFixture({ checkInPinHash: await hashPin('482193') }) });
    const warn = vi.fn();
    const deps = { prisma, log: { warn } };
    const attempt = (clientKey: string, at = now) => openCheckInSession(deps, {
      eventId: event.id, clientKey, pin: '918273', reqId: `request-${clientKey}`,
    }, at).catch(() => undefined);
    await prisma.requestRateLimitBucket.create({ data: {
      key: `checkin-fail:${event.id}:${event.checkInPinVersion}`, hits: 29, windowStartedAt: now, updatedAt: now,
    } });
    await Promise.all(Array.from({ length: 10 }, (_, i) => attempt(`client-${i}`)));
    expect(warn.mock.calls.filter(([fields]) => fields.reason === 'pin_event_lockout')).toHaveLength(1);
    expect(warn.mock.calls.some(([fields]) => fields.reason === 'wrong_pin')).toBe(true);
    await attempt('later-client', new Date(now.getTime() + 31_000));
    expect(warn.mock.calls.filter(([fields]) => fields.reason === 'pin_event_lockout')).toHaveLength(1);
    for (const [fields] of warn.mock.calls) expect(fields).toMatchObject({
      securityEvent: true, eventId: event.id, reqId: expect.any(String), clientKey: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/918273|482193|scrypt|checkin-fail/);
  });

  it('allows one new event-lockout report after window expiry or successful probe recovery', async () => {
    const event = await prisma.event.create({ data: eventFixture({ checkInPinHash: await hashPin('482193') }) });
    const key = `checkin-fail:${event.id}:${event.checkInPinVersion}`;
    const warn = vi.fn();
    const deps = { prisma, log: { warn } };
    const attempt = (pin: string, at: Date, clientKey: string) => openCheckInSession(deps, {
      eventId: event.id, clientKey, pin, reqId: 'recovery-request',
    }, at);
    const exhaust = (at: Date) => prisma.requestRateLimitBucket.upsert({
      where: { key }, create: { key, windowStartedAt: at, updatedAt: at, hits: 30 },
      update: { windowStartedAt: at, updatedAt: at, hits: 30 },
    });
    await exhaust(now);
    await expect(attempt('918273', now, 'first')).rejects.toThrow();
    const next = new Date(now.getTime() + 10 * 60_000);
    await exhaust(next);
    await Promise.allSettled(Array.from({ length: 5 }, (_, i) => attempt('918273', next, `next-${i}`)));
    expect(warn.mock.calls.filter(([fields]) => fields.reason === 'pin_event_lockout')).toHaveLength(2);
    const recovered = new Date(next.getTime() + 31_000);
    await expect(attempt('482193', recovered, 'correct')).resolves.toHaveProperty('token');
    await exhaust(recovered);
    await Promise.allSettled(Array.from({ length: 5 }, (_, i) => attempt('918273', recovered, `relocked-${i}`)));
    expect(warn.mock.calls.filter(([fields]) => fields.reason === 'pin_event_lockout')).toHaveLength(3);
  });

  it('does not alter refusals or log database errors when telemetry storage fails', async () => {
    const lines: Record<string, unknown>[] = [];
    const app = createApp({}, { logStream: { write: (line) => { lines.push(JSON.parse(line)); } } });
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('secret database detail'));
    try {
      const response = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token: 'short' } });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: 'link_invalid' });
      expect(lines.filter((line) => line.securityEvent)).toHaveLength(0);
      expect(JSON.stringify(lines)).not.toContain('secret');
    } finally { await app.close(); }
  });

  it('passes request context through the PIN route and bounds wrong-PIN logs', async () => {
    const event = await prisma.event.create({ data: eventFixture({ checkInPinHash: await hashPin('482193') }) });
    const lines: Record<string, unknown>[] = [];
    const app = createApp({}, { logStream: { write: (line) => { lines.push(JSON.parse(line)); } } });
    try {
      for (let i = 0; i < 10; i++) await app.inject({ method: 'POST', url: '/api/check-in/session',
        payload: { eventId: event.id, pin: i === 0 ? 'bad' : '918273' }, headers: { 'x-test-now': now.toISOString() },
      });
      const locked = await Promise.all(Array.from({ length: 8 }, () => app.inject({ method: 'POST', url: '/api/check-in/session',
        payload: { eventId: event.id, pin: '918273' }, headers: { 'x-test-now': now.toISOString() },
      })));
      expect(locked.every((response) => response.statusCode === 429)).toBe(true);
      const events = lines.filter((line) => line.securityEvent);
      expect(events.filter((line) => line.reason === 'wrong_pin')).toHaveLength(5);
      expect(events.filter((line) => line.reason === 'pin_client_lockout')).toHaveLength(1);
      expect(new Set(events.map((line) => line.clientKey)).size).toBe(1);
      for (const line of events) expect(line).toMatchObject({ eventId: event.id, reqId: expect.any(String) });
      expect(JSON.stringify(lines)).not.toMatch(/918273|482193/);
    } finally { await app.close(); }
  });
});
