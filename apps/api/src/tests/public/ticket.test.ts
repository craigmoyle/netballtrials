import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createApp } from '../../app';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';
import { eventFixture, registrationFixture } from '../helpers/fixtures';

const app = createApp();

beforeEach(async () => {
  // Ticket links stop a week after the trial, so the clock sits on the fixture's event day.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-12T00:00:00Z') });
  await resetDb();
});
afterEach(() => { vi.useRealTimers(); });

describe('public ticket', () => {
  it('returns the player name, event, and bib for a paid registration', async () => {
    const { token } = await seedPaid();
    const res = await app.inject({ method: 'GET', url: `/api/public/ticket/${token}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().playerName).toBe('Ada Lovelace');
    expect(res.json().bibNumber).toBe(42);
    expect(res.json().qrCode).toMatch(/^data:image\/png;base64,/);
    expect(res.json().event.startTime).toBe('08:30');
    expect(res.json().event.gameStartTime).toBe('09:00');
    expect(res.json().event).not.toHaveProperty('lastWhistle');
    expect(res.json()).not.toHaveProperty('parentEmail');
    expect(res.json()).not.toHaveProperty('parentName');
    expect(res.json()).not.toHaveProperty('amountCents');
    expect(res.json()).not.toHaveProperty('status');
  });
  it('hides a retained bib number after check-in was undone', async () => {
    const { token } = await seedPaid({ checkedInAt: null });
    const res = await app.inject({ method: 'GET', url: `/api/public/ticket/${token}` });
    expect(res.json().bibNumber).toBeNull();
  });
  it('serves the matching Melbourne-time calendar file for a paid ticket', async () => {
    const { token } = await seedPaid();
    const res = await app.inject({ method: 'GET', url: `/api/public/ticket/${token}/calendar` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.headers['content-disposition']).toContain('.ics');
    expect(res.body).toContain('DTSTART:20260911T230000Z');
    expect(res.body).toContain('DTEND:20260912T020000Z');
  });
  it('hides ticket and calendar details after the retention cutoff before cleanup runs', async () => {
    const event = await prisma.event.create({ data: eventFixture({ eventDate: new Date('2021-09-12T00:00:00Z') }) });
    const token = 'expired-retention-ticket-token-123456789012';
    await prisma.registration.create({ data: { ...registrationFixture(event.id), status: 'PAID', checkoutSessionId: 'old-retention-session', qrToken: token } });
    expect((await app.inject({ method: 'GET', url: `/api/public/ticket/${token}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/public/ticket/${token}/calendar` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/public/checkout-sessions/old-retention-session/status' })).json()).toEqual({ status: 'PAID' });
  });

  it('returns 404 for an unpaid registration token', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const reg = await prisma.registration.create({ data: { ...registrationFixture(event.id), status: 'PENDING', qrToken: null } });
    const res = await app.inject({ method: 'GET', url: `/api/public/ticket/${reg.id}` });
    expect(res.statusCode).toBe(404);
  });
});

async function seedPaid(overrides: { checkedInAt?: Date | null } = {}) {
  const event = await prisma.event.create({ data: eventFixture() });
  const token = 'a'.repeat(43);
  await prisma.registration.create({ data: { ...registrationFixture(event.id), status: 'PAID', bibNumber: 42, checkedInAt: new Date('2026-09-12T00:00:00Z'), qrToken: token, ...overrides } });
  return { token };
}
