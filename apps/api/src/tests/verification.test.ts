import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db';
import { createDevMailer } from '../mail/dev-mailer';
import { createFakePaymentProvider } from '../payments/fake';
import { dropUnverifiedRegistrations, startUnverifiedCleanup } from '../registrations/unverified';
import { resetDb } from './helpers/db';
import { eventFixture, registrationFixture } from './helpers/fixtures';

let app: ReturnType<typeof createApp>;
let mailer: ReturnType<typeof createDevMailer>;
let eventId: string;

beforeEach(async () => {
  await resetDb();
  const event = await prisma.event.create({ data: { ...eventFixture({ eventDate: new Date('2099-09-12T00:00:00.000Z') }), status: 'OPEN' } });
  eventId = event.id;
  await prisma.memberAssociation.create({ data: { name: 'MENA', active: true } });
  mailer = createDevMailer([]);
  app = createApp({ mailer, payment: createFakePaymentProvider() });
});

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const payload = {
  playerFirstName: 'Ada', playerLastName: 'Lovelace', dateOfBirth: '2012-04-02', parentName: 'Anne',
  parentEmail: 'anne@example.test', parentMobile: '0400000000', memberAssociation: 'MENA', rank1Position: 'GS',
  optInExtraPositions: false, parentAuthorityConfirmed: true, eligibilityConfirmed: true,
};

const register = () => app.inject({ method: 'POST', url: `/api/public/events/${eventId}/registrations`, payload });
const lastToken = (to: string) => [...mailer.sent].reverse().find((message) => message.to === to && message.text.includes('#token='))!
  .text.match(/token=([^&\s]+)/)![1];
const verify = (token: string, dateOfBirth?: string) => app.inject({ method: 'POST', url: '/api/public/parent-access/verify', payload: { token, dateOfBirth } });
const row = (overrides: Record<string, unknown> = {}) => prisma.registration.create({ data: registrationFixture(eventId, { parentEmail: 'anne@example.test', ...overrides }) });
const drop = () => prisma.$transaction((tx) => dropUnverifiedRegistrations(tx, new Date()));

describe('confirming a registration', () => {
  it('needs the player date of birth as well as the emailed link', async () => {
    await register();
    const token = lastToken('anne@example.test');

    expect((await verify(token)).json()).toEqual({ error: 'date_of_birth_mismatch' });
    expect((await verify(token, '2012-04-03')).statusCode).toBe(400);
    expect((await prisma.registration.findFirstOrThrow()).parentEmailVerifiedAt).toBeNull();

    expect((await verify(token, '2012-04-02')).statusCode).toBe(200);
    expect((await prisma.registration.findFirstOrThrow()).parentEmailVerifiedAt).not.toBeNull();
  });

  it('stops checking dates of birth after five tries', async () => {
    await register();
    const token = lastToken('anne@example.test');
    for (let attempt = 0; attempt < 5; attempt += 1) await verify(token, '2000-01-01');
    expect((await verify(token, '2012-04-02')).statusCode).toBe(429);
  });

  it('does not count right answers towards the limit, however many children there are', async () => {
    for (let child = 0; child < 6; child += 1) {
      await app.inject({ method: 'POST', url: `/api/public/events/${eventId}/registrations`, payload: { ...payload, playerFirstName: `Child${child}` } });
      expect((await verify(lastToken('anne@example.test'), '2012-04-02')).statusCode).toBe(200);
    }
  });

  it('is not done by signing in with the same address', async () => {
    await row({ playerFirstName: 'Own', playerNameNormalized: 'own child', parentEmailVerifiedAt: new Date() });
    const mistyped = await row({ dateOfBirth: new Date('2013-01-01T00:00:00Z') });
    await app.inject({ method: 'POST', url: '/api/public/parent-access/request-link', payload: { email: 'anne@example.test' } });
    await vi.waitFor(() => expect(mailer.sent.some((message) => message.subject.includes('Sign in'))).toBe(true));
    const signIn = mailer.sent.find((message) => message.subject.includes('Sign in'))!.text.match(/token=([^&\s]+)/)![1];

    const signedIn = await verify(signIn);
    expect(signedIn.statusCode).toBe(200);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: mistyped.id } })).parentEmailVerifiedAt).toBeNull();
    const cookies = { nt_parent: signedIn.cookies.find((cookie) => cookie.name === 'nt_parent')!.value };
    const listed = await app.inject({ method: 'GET', url: '/api/parent/registrations', cookies });
    expect(listed.json()).toHaveLength(1);
  });
});

describe('the one-hour limit', () => {
  it('refuses a link used after an hour, even before the cleanup has run', async () => {
    await register();
    await prisma.registration.updateMany({ data: { createdAt: minutesAgo(61) } });
    expect((await verify(lastToken('anne@example.test'), '2012-04-02')).statusCode).toBe(400);
    expect(await prisma.registration.count({ where: { parentEmailVerifiedAt: null } })).toBe(1);
  });

  it('lets the family register again with the same details', async () => {
    await register();
    const first = await prisma.registration.findFirstOrThrow();
    await prisma.registration.update({ where: { id: first.id }, data: { createdAt: minutesAgo(61) } });

    expect((await register()).statusCode).toBe(202);
    const rows = await prisma.registration.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).not.toBe(first.id);
  });

  it('removes only registrations that were never confirmed, with their personal data', async () => {
    const old = { createdAt: minutesAgo(61) };
    const stale = await row(old);
    await prisma.auditEvent.create({ data: { eventId, registrationId: stale.id, action: 'X', entityType: 'Registration', entityId: stale.id, afterState: { requestedEmail: 'anne@example.test' } } });
    const recent = await row({ playerNameNormalized: 'recent', createdAt: minutesAgo(59) });
    const verified = await row({ ...old, playerNameNormalized: 'verified', parentEmailVerifiedAt: new Date() });
    const paying = await row({ ...old, playerNameNormalized: 'paying', checkoutSessionId: 'cs_1' });
    const corrected = await row({ ...old, playerNameNormalized: 'corrected' });
    await prisma.parentAccessToken.create({ data: { email: 'anne@example.test', newEmail: 'new@example.test', purpose: 'REGISTRATION_EMAIL_CHANGE', registrationId: corrected.id, tokenHash: 'h', expiresAt: new Date(Date.now() + 60_000) } });

    expect(await drop()).toBe(1);
    const kept = (await prisma.registration.findMany({ select: { id: true } })).map((r) => r.id).sort();
    expect(kept).toEqual([recent.id, verified.id, paying.id, corrected.id].sort());
    expect((await prisma.auditEvent.findFirstOrThrow()).afterState).toBeNull();
  });

  it('is applied on a timer while the API runs', async () => {
    await row({ createdAt: minutesAgo(61) });
    const stop = startUnverifiedCleanup(prisma, { info: () => undefined, error: () => undefined }, 20);
    await vi.waitFor(async () => expect(await prisma.registration.count()).toBe(0));
    stop();
  });
});

describe('changing a parent email', () => {
  it('does not carry over or confirm an unconfirmed registration', async () => {
    await row({ playerNameNormalized: 'mine', parentEmailVerifiedAt: new Date() });
    const unconfirmed = await row();
    await app.inject({ method: 'POST', url: '/api/public/parent-access/request-link', payload: { email: 'anne@example.test' } });
    await vi.waitFor(() => expect(mailer.sent.some((message) => message.subject.includes('Sign in'))).toBe(true));
    const signedIn = await verify(mailer.sent.find((message) => message.subject.includes('Sign in'))!.text.match(/token=([^&\s]+)/)![1]);
    const cookies = { nt_parent: signedIn.cookies.find((cookie) => cookie.name === 'nt_parent')!.value };

    await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'new@example.test' } });
    await app.inject({ method: 'POST', url: '/api/parent/email-change/confirm', cookies, payload: { token: lastToken('new@example.test') } });

    expect(await prisma.registration.findUniqueOrThrow({ where: { id: unconfirmed.id } }))
      .toMatchObject({ parentEmail: 'anne@example.test', parentEmailVerifiedAt: null });
  });
});
