import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db';
import { hashPin } from '../checkin/pin';
import { openCheckInSession, PinLockedError } from '../checkin/service';
import { safeErrorMessage } from '../errors';
import { listParentRegistrations } from '../parents/registrations';
import { getTicket } from '../public/service';
import { signInAsNewAdmin } from './helpers/auth';
import { resetDb } from './helpers/db';
import { eventFixture, registrationFixture } from './helpers/fixtures';

beforeEach(resetDb);

// eventFixture is dated 12 September 2026; 00:00Z is mid-morning in Melbourne.
const eventDay = new Date('2026-09-12T00:00:00Z');
const daysAfter = (days: number) => new Date(eventDay.getTime() + days * 86_400_000);
const header = { 'x-test-now': eventDay.toISOString() };

async function seed(event: Record<string, unknown> = {}) {
  const row = await prisma.event.create({ data: eventFixture(event) });
  const registration = await prisma.registration.create({
    data: registrationFixture(row.id, { status: 'PAID', qrToken: 't'.repeat(43), parentEmailVerifiedAt: eventDay }),
  });
  return { eventId: row.id, registration };
}

describe('ticket links', () => {
  it('stop showing the player a week after the trial', async () => {
    const { registration } = await seed();
    expect(await getTicket(prisma, registration.qrToken!, daysAfter(7))).not.toBeNull();
    expect(await getTicket(prisma, registration.qrToken!, daysAfter(8))).toBeNull();
    const [linked] = await listParentRegistrations(prisma, registration.parentEmail, daysAfter(8));
    expect(linked.ticketPath).toBeNull();
  });
});

describe('volunteer check-in', () => {
  async function volunteer() {
    const { eventId } = await seed({ checkInPinHash: await hashPin('482193') });
    const app = createApp();
    const opened = await app.inject({ method: 'POST', url: '/api/check-in/session', payload: { eventId, pin: '482193' }, headers: header });
    return { app, cookies: { nt_checkin: opened.cookies.find((cookie) => cookie.name === 'nt_checkin')!.value } };
  }

  it('returns no names until at least two characters are searched', async () => {
    const { app, cookies } = await volunteer();
    const lookup = (q: string) => app.inject({ method: 'POST', url: '/api/check-in/lookup', payload: { q }, cookies, headers: header });
    expect((await lookup('')).json()).toEqual([]);
    expect((await lookup(' a ')).json()).toEqual([]);
    expect((await lookup('ad')).json()).toHaveLength(1);
  });

  it('can be ended on a shared phone', async () => {
    const { app, cookies } = await volunteer();
    const ended = await app.inject({ method: 'DELETE', url: '/api/check-in/session', cookies, headers: header });
    expect(ended.statusCode).toBe(204);
    expect(ended.cookies.find((cookie) => cookie.name === 'nt_checkin')?.value).toBe('');
    expect((await app.inject({ method: 'GET', url: '/api/check-in/session', cookies, headers: header })).statusCode).toBe(401);
  });

  it('checks only one guess every 30 seconds once wrong PINs are capped', async () => {
    const { eventId } = await seed({ checkInPinHash: await hashPin('482193') });
    const attempt = (pin: string, second: number) => openCheckInSession(
      { prisma }, { eventId, pin, clientKey: `client-${second}` }, new Date(eventDay.getTime() + second * 1000),
    );
    for (let second = 1; second <= 31; second += 1) await attempt('000000', second).catch(() => undefined);
    await expect(attempt('482193', 45)).rejects.toBeInstanceOf(PinLockedError);
    await expect(attempt('482193', 62)).resolves.toMatchObject({ eventName: '15/U Ladies' });
  });

  it('refuses new PINs that are a simple run or repeat', async () => {
    const { eventId } = await seed();
    const app = createApp();
    const cookies = { nt_session: await signInAsNewAdmin(app, 'pin-admin@example.test') };
    const set = async (pin: string) => (await app.inject({ method: 'PUT', url: `/api/admin/events/${eventId}/check-in-pin`, payload: { pin }, cookies })).statusCode;
    for (const pin of ['123456', '87654321', '000000']) expect(await set(pin)).toBe(400);
    expect(await set('482193')).toBe(204);
  });
});

describe('job error output', () => {
  it('leaves out database error text, which can repeat personal data', async () => {
    const error = await prisma.registration.findMany({ where: { parentEmail: 'victim@example.test', nope: 1 } as never }).catch((caught) => caught);
    expect(String(error.message)).toContain('victim@example.test');
    expect(safeErrorMessage(error)).toBe('PrismaClientValidationError');
    expect(safeErrorMessage(new Error('Run the cutover first'))).toBe('Run the cutover first');
    expect(safeErrorMessage('boom', 'job_failed')).toBe('job_failed');
  });
});
