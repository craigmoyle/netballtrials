import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { prisma } from '../../db';
import { createDevMailer } from '../../mail/dev-mailer';
import { createFakePaymentProvider } from '../../payments/fake';
import { GmailDeliveryError } from '../../mail/gmail-mailer';
import { sendDueReminders } from '../../messages/reminders';
import { hashToken } from '../../auth/tokens';
import { signInAsNewAdmin } from '../helpers/auth';
import { resetDb } from '../helpers/db';
import { eventFixture, registrationFixture } from '../helpers/fixtures';

let app: ReturnType<typeof createApp>;
let eventId: string;
let mailer: ReturnType<typeof createDevMailer>;
let payment: ReturnType<typeof createFakePaymentProvider>;

const env = {
  DATABASE_URL: '', NODE_ENV: 'test' as const, APP_ENV: 'testing' as const, PAYMENT_PROVIDER: 'fake' as const,
  ENABLE_TEST_INTEGRATIONS: false,
  WEB_ORIGIN: 'http://localhost:5173', API_PUBLIC_URL: 'http://localhost:3000', TRUST_PROXY: '',
  SESSION_COOKIE_SECURE: false, MAIL_FROM: 'chisholmnetball@gmail.com', MAIL_REPLY_TO: 'chisholmnetball@gmail.com',
  GMAIL_CLIENT_ID: '', GMAIL_CLIENT_SECRET: '', GMAIL_REFRESH_TOKEN: '',
  STRIPE_SECRET_KEY: 'x', STRIPE_WEBHOOK_SECRET: 'y',
  INFISICAL_API_URL: 'https://us.infisical.com', INFISICAL_UNIVERSAL_AUTH_CLIENT_ID: '', INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET: '',
  INFISICAL_PROJECT_ID: '', INFISICAL_ENVIRONMENT: '', INFISICAL_SECRET_PATH: '/', PORT: 3000,
};

beforeEach(async () => {
  await resetDb();
  const event = await prisma.event.create({ data: {
    ...eventFixture({ eventDate: new Date('2029-09-12T00:00:00.000Z') }), status: 'OPEN',
  } });
  eventId = event.id;
  await prisma.memberAssociation.create({ data: { name: 'MENA', active: true } });
  mailer = createDevMailer([]);
  payment = createFakePaymentProvider();
  app = createApp({ payment, mailer, env });
});

afterEach(async () => {
  await app?.close();
  vi.restoreAllMocks();
});

async function addRegistration(
  firstName: string,
  lastName: string,
  email: string,
  overrides: Record<string, unknown> = {},
) {
  return prisma.registration.create({
    data: {
      ...registrationFixture(eventId),
      playerFirstName: firstName,
      playerLastName: lastName,
      playerNameNormalized: `${firstName} ${lastName}`.trim().toLowerCase(),
      parentEmail: email,
      parentAuthorityConfirmedAt: new Date(),
      parentEmailVerifiedAt: new Date(),
      ...overrides,
    },
  });
}

function rawToken(text: string): string {
  const link = text.match(/https?:\/\/[^\s]+/)?.[0];
  if (!link) throw new Error('Email did not contain a link');
  const token = new URLSearchParams(new URL(link).hash.slice(1)).get('token');
  if (!token) throw new Error('Email link did not contain a token');
  return token;
}

async function parentSession(email: string): Promise<string> {
  const requested = await app.inject({ method: 'POST', url: '/api/public/parent-access/request-link', payload: { email } });
  expect(requested.statusCode).toBe(202);
  await vi.waitFor(() => expect(mailer.sent.some((message) => message.subject.includes('Sign in to manage'))).toBe(true));
  const signIn = [...mailer.sent].reverse().find((message) => message.subject.includes('Sign in to manage'));
  expect(signIn).toBeDefined();
  const token = rawToken(signIn!.text);
  const response = await app.inject({ method: 'POST', url: '/api/public/parent-access/verify', payload: { token } });
  expect(response.statusCode).toBe(200);
  return response.cookies.find((cookie) => cookie.name === 'nt_parent')!.value;
}

describe('parent registration access', () => {
  it('uses a neutral, single-use sign-in link and scopes access to all matching registrations', async () => {
    const ada = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const grace = await addRegistration('Grace', 'Hopper', 'parent@example.test');
    await addRegistration('Katherine', 'Johnson', 'other@example.test');

    const unknown = await app.inject({ method: 'POST', url: '/api/public/parent-access/request-link', payload: { email: 'unknown@example.test' } });
    expect(unknown.statusCode).toBe(202);
    expect(unknown.json()).toEqual({ status: 'sent' });
    expect(mailer.sent).toHaveLength(0);

    const known = await app.inject({ method: 'POST', url: '/api/public/parent-access/request-link', payload: { email: 'parent@example.test' } });
    expect(known.statusCode).toBe(202);
    await vi.waitFor(() => expect(mailer.sent).toHaveLength(1));
    const signIn = mailer.sent[0];
    expect(signIn.subject).toContain('Sign in to manage');
    expect(signIn.text).not.toContain('Ada Lovelace');
    expect(signIn.text).not.toContain('Grace Hopper');

    const token = rawToken(signIn.text);
    expect(await prisma.parentAccessToken.findUnique({ where: { tokenHash: hashToken(token) } })).toMatchObject({ usedAt: null, purpose: 'SIGN_IN' });
    const verified = await app.inject({ method: 'POST', url: '/api/public/parent-access/verify', payload: { token } });
    expect(verified.statusCode).toBe(200);
    const cookie = verified.cookies.find((item) => item.name === 'nt_parent')!.value;
    const listed = await app.inject({ method: 'GET', url: '/api/parent/registrations', cookies: { nt_parent: cookie } });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().map((registration: { id: string }) => registration.id).sort()).toEqual([ada.id, grace.id].sort());

    const replay = await app.inject({ method: 'POST', url: '/api/public/parent-access/verify', payload: { token } });
    expect(replay.statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/parent/registrations' })).statusCode).toBe(401);
  });

  it('treats "_" in a parent email literally instead of as a wildcard', async () => {
    const victim = await addRegistration('Ada', 'Lovelace', 'jane@example.test');
    const attacker = await addRegistration('Grace', 'Hopper', 'j_ne@example.test');
    const cookie = await parentSession('j_ne@example.test');
    const listed = await app.inject({ method: 'GET', url: '/api/parent/registrations', cookies: { nt_parent: cookie } });
    expect(listed.json().map((registration: { id: string }) => registration.id)).toEqual([attacker.id]);
    const patched = await app.inject({
      method: 'PATCH', url: `/api/parent/registrations/${victim.id}`, cookies: { nt_parent: cookie }, payload: { parentName: 'Mallory' },
    });
    expect(patched.statusCode).toBe(404);
  });

  it('returns DUPLICATE as a terminal parent-visible status instead of pending', async () => {
    const retained = await addRegistration('Retained', 'Player', 'parent@example.test', { status: 'PAID' });
    const duplicate = await addRegistration('Ada', 'Lovelace', 'parent@example.test', {
      status: 'DUPLICATE', removedAt: new Date(), removalReason: 'Duplicate', duplicateOfRegistrationId: retained.id,
    });
    const cookie = await parentSession('parent@example.test');

    const listed = await app.inject({ method: 'GET', url: '/api/parent/registrations', cookies: { nt_parent: cookie } });

    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toContainEqual(expect.objectContaining({
      id: duplicate.id, status: 'DUPLICATE', canContinueCheckout: false, canWithdraw: false, canEdit: false,
    }));
  });

  it('recovers an expired registration during automatic email verification', async () => {
    const registration = await addRegistration('Ada', 'Lovelace', 'recover@example.test', {
      parentEmailVerifiedAt: null,
      status: 'EXPIRED',
      expiresAt: new Date('2026-09-01T00:00:00Z'),
      checkoutSessionId: 'cs_expired_before_verification',
    });
    const token = 'expired-registration-verification-token';
    await prisma.parentAccessToken.create({ data: {
      email: registration.parentEmail,
      purpose: 'REGISTRATION_VERIFY',
      registrationId: registration.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 60_000),
    } });

    const response = await app.inject({
      method: 'POST', url: '/api/public/parent-access/verify', payload: { token, dateOfBirth: '2011-04-02' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'signed_in', checkout_status: 'ready' });
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({
      status: 'PENDING', checkoutAttempt: 1,
    });
    expect(payment.checkouts).toHaveLength(1);
  });

  it('returns the neutral access-link response without waiting on the mail provider', async () => {
    await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const send = vi.spyOn(mailer, 'send').mockImplementation(() => new Promise<void>(() => {}));

    const response = await app.inject({ method: 'POST', url: '/api/public/parent-access/request-link', payload: { email: 'parent@example.test' } });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ status: 'sent' });
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
  });

  it('rejects expired links', async () => {
    await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    await app.inject({ method: 'POST', url: '/api/public/parent-access/request-link', payload: { email: 'parent@example.test' } });
    await vi.waitFor(() => expect(mailer.sent).toHaveLength(1));
    const token = rawToken(mailer.sent[0].text);
    await prisma.parentAccessToken.update({ where: { tokenHash: hashToken(token) }, data: { expiresAt: new Date(Date.now() - 1) } });

    const response = await app.inject({ method: 'POST', url: '/api/public/parent-access/verify', payload: { token } });
    expect(response.statusCode).toBe(400);
    expect(response.cookies.some((cookie) => cookie.name === 'nt_parent')).toBe(false);
  });

  it('allows edits only within the verified email group and records changes', async () => {
    const ada = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const grace = await addRegistration('Grace', 'Hopper', 'parent@example.test');
    const other = await addRegistration('Katherine', 'Johnson', 'other@example.test');
    const cookie = await parentSession('parent@example.test');
    const cookies = { nt_parent: cookie };

    const repeatedPosition = await app.inject({ method: 'PATCH', url: `/api/parent/registrations/${ada.id}`, cookies, payload: { rank2Position: 'GS' } });
    expect(repeatedPosition.statusCode).toBe(400);
    const thirdWithoutSecond = await app.inject({ method: 'PATCH', url: `/api/parent/registrations/${ada.id}`, cookies, payload: { rank3Position: 'GA' } });
    expect(thirdWithoutSecond.statusCode).toBe(400);

    const updated = await app.inject({ method: 'PATCH', url: `/api/parent/registrations/${ada.id}`, cookies, payload: { playerFirstName: 'Augusta' } });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ playerName: 'Augusta Lovelace' });
    const auditRows = await prisma.registrationChangeLog.findMany({ where: { registrationId: ada.id } });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].changeData).toEqual({ playerFirstName: { from: 'Ada', to: 'Augusta' } });

    const siblingCollision = await app.inject({ method: 'PATCH', url: `/api/parent/registrations/${ada.id}`, cookies, payload: { playerFirstName: 'Grace', playerLastName: 'Hopper' } });
    expect(siblingCollision.statusCode).toBe(409);
    const isolated = await app.inject({ method: 'PATCH', url: `/api/parent/registrations/${other.id}`, cookies, payload: { playerFirstName: 'Changed' } });
    expect(isolated.statusCode).toBe(404);

    await prisma.event.update({ where: { id: eventId }, data: { status: 'CLOSED' } });
    const locked = await app.inject({ method: 'PATCH', url: `/api/parent/registrations/${grace.id}`, cookies, payload: { playerFirstName: 'Closed' } });
    expect(locked.statusCode).toBe(409);
  });

  it('lets a parent correct date of birth and association under the same rules as an Admin', async () => {
    await prisma.memberAssociation.create({ data: { name: 'Waverley', active: true } });
    await prisma.memberAssociation.create({ data: { name: 'Closed', active: false } });
    const ada = await addRegistration('Ada', 'Lovelace', 'parent@example.test', { dateOfBirth: new Date('2012-04-02') });
    await addRegistration('Ada', 'Lovelace', 'other@example.test', { dateOfBirth: new Date('2013-01-01') });
    const flagged = await addRegistration('Grace', 'Hopper', 'parent@example.test', { dateOfBirth: new Date('2012-04-02'), ageFlagged: true, memberAssociation: 'Closed' });
    const cookies = { nt_parent: await parentSession('parent@example.test') };
    // The daily limit has its own test.
    const patch = async (id: string, payload: object) => {
      await prisma.requestRateLimitBucket.deleteMany();
      return app.inject({ method: 'PATCH', url: `/api/parent/registrations/${id}`, cookies, payload });
    };

    expect((await patch(ada.id, { dateOfBirth: '2005-01-01' })).json()).toEqual({ error: 'ineligible' });
    expect((await patch(ada.id, { dateOfBirth: '2999-01-01' })).json()).toMatchObject({ fields: ['dateOfBirth'] });
    expect((await patch(ada.id, { dateOfBirth: '2013-01-01' })).json()).toEqual({ error: 'already_registered' });
    expect((await patch(ada.id, { memberAssociation: 'Closed' })).json()).toMatchObject({ fields: ['memberAssociation'] });
    expect(await prisma.registrationChangeLog.count()).toBe(0);

    const saved = await patch(ada.id, { dateOfBirth: '2012-05-04', memberAssociation: 'Waverley' });
    expect(saved.json()).toMatchObject({ dateOfBirth: '2012-05-04', memberAssociation: 'Waverley' });
    const change = await prisma.registrationChangeLog.findFirstOrThrow({ where: { registrationId: ada.id } });
    expect(change).toMatchObject({ actorType: 'PARENT', changeData: {
      dateOfBirth: { from: '2012-04-02', to: '2012-05-04' }, memberAssociation: { from: 'MENA', to: 'Waverley' },
    } });
    expect(await prisma.auditEvent.findFirstOrThrow({ where: { registrationId: ada.id } }))
      .toMatchObject({ actorType: 'PARENT', action: 'REGISTRATION_CORRECTED' });

    // Only the club clears an age flag; resending unchanged values must not block other edits.
    expect((await patch(flagged.id, { dateOfBirth: '2012-06-01' })).json()).toEqual({ error: 'age_review' });
    expect((await patch(flagged.id, { dateOfBirth: '2012-04-02', memberAssociation: 'Closed', parentName: 'Anne B' })).statusCode).toBe(200);
  });

  it('limits date of birth changes, so they cannot be used to guess another child’s', async () => {
    const own = await addRegistration('Ada', 'Lovelace', 'parent@example.test', { dateOfBirth: new Date('2012-04-02') });
    await addRegistration('Ada', 'Lovelace', 'other@example.test', { dateOfBirth: new Date('2013-07-09') });
    const cookies = { nt_parent: await parentSession('parent@example.test') };
    const patch = (payload: object) => app.inject({ method: 'PATCH', url: `/api/parent/registrations/${own.id}`, cookies, payload });

    for (const dateOfBirth of ['2013-07-07', '2013-07-08']) expect((await patch({ dateOfBirth })).statusCode).toBe(200);
    expect((await patch({ dateOfBirth: '2013-07-09' })).statusCode).toBe(409);
    const limited = await patch({ dateOfBirth: '2013-07-10' });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: 'too_many_attempts' });
    // Unchanged dates and other details are not counted.
    expect((await patch({ dateOfBirth: '2013-07-08', parentName: 'Anne B' })).statusCode).toBe(200);
  });

  it('serializes overlapping position edits so they cannot create duplicate ranks', async () => {
    const ada = await addRegistration('Ada', 'Lovelace', 'parent@example.test', { rank1Position: 'GS', rank2Position: 'WA' });
    const cookie = await parentSession('parent@example.test');
    const [rankOne, rankTwo] = await Promise.all([
      app.inject({ method: 'PATCH', url: `/api/parent/registrations/${ada.id}`, cookies: { nt_parent: cookie }, payload: { rank1Position: 'GA' } }),
      app.inject({ method: 'PATCH', url: `/api/parent/registrations/${ada.id}`, cookies: { nt_parent: cookie }, payload: { rank2Position: 'GA' } }),
    ]);
    expect([rankOne.statusCode, rankTwo.statusCode].sort()).toEqual([200, 400]);
    const saved = await prisma.registration.findUniqueOrThrow({ where: { id: ada.id } });
    expect(new Set([saved.rank1Position, saved.rank2Position, saved.rank3Position].filter(Boolean)).size)
      .toBe([saved.rank1Position, saved.rank2Position, saved.rank3Position].filter(Boolean).length);
  });

  it('expires an open Checkout before withdrawing an unpaid registration', async () => {
    const pending = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const cookie = await parentSession('parent@example.test');
    const cookies = { nt_parent: cookie };
    const checkout = await app.inject({ method: 'POST', url: `/api/parent/registrations/${pending.id}/checkout`, cookies });
    const simulationToken = checkout.json().simulationToken as string;

    const withdrawn = await app.inject({ method: 'POST', url: `/api/parent/registrations/${pending.id}/withdraw`, cookies });
    expect(withdrawn.statusCode).toBe(200);
    expect(payment.expiredCheckouts).toContain(simulationToken);
    const completion = await app.inject({ method: 'POST', url: '/api/public/fake-checkouts/complete', payload: { simulationToken } });
    expect(completion.json()).toEqual({ status: 'not_completed' });
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe('WITHDRAWN');
  });

  it('does not withdraw when Checkout has already completed or cannot be expired', async () => {
    const pending = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const cookie = await parentSession('parent@example.test');
    const cookies = { nt_parent: cookie };
    await app.inject({ method: 'POST', url: `/api/parent/registrations/${pending.id}/checkout`, cookies });
    vi.spyOn(payment, 'expireCheckout').mockResolvedValueOnce(false);

    const withdrawn = await app.inject({ method: 'POST', url: `/api/parent/registrations/${pending.id}/withdraw`, cookies });
    expect(withdrawn.statusCode).toBe(409);
    expect(withdrawn.json()).toEqual({ error: 'checkout_in_progress' });
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe('PENDING');
  });

  it('withdraws a registration without issuing a refund', async () => {
    const paid = await addRegistration('Ada', 'Lovelace', 'parent@example.test', { status: 'PAID', qrToken: 'ticket-token' });
    const cookie = await parentSession('parent@example.test');
    const response = await app.inject({ method: 'POST', url: `/api/parent/registrations/${paid.id}/withdraw`, cookies: { nt_parent: cookie } });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'WITHDRAWN', ticketPath: null });
    expect(await prisma.registrationChangeLog.findMany({ where: { registrationId: paid.id } })).toHaveLength(1);
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: paid.id } })).toMatchObject({ status: 'WITHDRAWN', qrToken: 'ticket-token' });
    expect(await prisma.auditEvent.findFirstOrThrow({ where: { registrationId: paid.id } })).toMatchObject({ actorType: 'PARENT', actorEmailSnapshot: 'parent@example.test' });
  });

  it('leaves a sibling still being registered for the family to confirm', async () => {
    await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const cookies = { nt_parent: await parentSession('parent@example.test') };
    await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'family@example.test' } });
    const token = rawToken(mailer.sent.at(-1)!.text);

    // Hold the event until registration queues, then queue the email change behind it: neither may deadlock.
    const pending: Promise<number>[] = [];
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "id" = ${eventId} FOR UPDATE`;
      const waiting = () => tx.$queryRaw<{ pid: number }[]>`
        SELECT pid FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
      `;
      pending.push(app.inject({
        method: 'POST', url: `/api/public/events/${eventId}/registrations`,
        payload: {
          playerFirstName: 'Grace', playerLastName: 'Hopper', dateOfBirth: '2012-04-02',
          parentName: 'Anne', parentEmail: 'Parent@Example.test', parentMobile: '0400000000',
          memberAssociation: 'MENA', rank1Position: 'GS', optInExtraPositions: false,
          parentAuthorityConfirmed: true, eligibilityConfirmed: true,
        },
      }).then((res) => res.statusCode));
      const registrationPid = await vi.waitFor(async () => {
        const [blocked] = await waiting();
        expect(blocked).toBeDefined();
        return blocked.pid;
      });
      pending.push(app.inject({ method: 'POST', url: '/api/parent/email-change/confirm', cookies, payload: { token } })
        .then((res) => res.statusCode));
      await vi.waitFor(async () => {
        const blocked = await tx.$queryRaw`
          SELECT pid FROM pg_locks WHERE NOT granted AND ${registrationPid}::int = ANY(pg_blocking_pids(pid))
        `;
        expect(blocked).toHaveLength(1);
      });
    }).finally(() => Promise.allSettled(pending));
    expect(await Promise.all(pending)).toEqual([202, 200]);
    expect(await prisma.registration.count({ where: { parentEmail: 'family@example.test' } })).toBe(1);
    expect(await prisma.registration.count({ where: { parentEmail: 'parent@example.test', parentEmailVerifiedAt: null } })).toBe(1);
  });

  it('changes every registration only after the new address confirms and keeps an audit trail', async () => {
    const ada = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const grace = await addRegistration('Grace', 'Hopper', 'parent@example.test');
    const cookie = await parentSession('parent@example.test');
    const cookies = { nt_parent: cookie };
    const requested = await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'family@example.test' } });
    expect(requested.statusCode).toBe(202);
    const confirmation = mailer.sent.find((message) => message.subject.endsWith('Confirm your new Netball Trials email'));
    expect(confirmation?.to).toBe('family@example.test');
    const token = rawToken(confirmation!.text);

    const changed = await app.inject({ method: 'POST', url: '/api/parent/email-change/confirm', cookies, payload: { token } });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toEqual({ status: 'email_updated', email: 'family@example.test' });
    const registrations = await prisma.registration.findMany({ where: { id: { in: [ada.id, grace.id] } } });
    expect(registrations.every((registration) => registration.parentEmail === 'family@example.test' && registration.parentEmailVerifiedAt)).toBe(true);
    const changes = await prisma.registrationChangeLog.findMany({ where: { registrationId: { in: [ada.id, grace.id] } } });
    expect(changes).toHaveLength(2);
    expect(changes.every((change) => Array.isArray(change.changedFields) && change.changedFields.includes('parentEmail'))).toBe(true);
    expect(changes[0].changeData).toEqual({ parentEmail: { from: 'parent@example.test', to: 'family@example.test' } });
    const listed = await app.inject({ method: 'GET', url: '/api/parent/registrations', cookies });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toHaveLength(2);
    const notification = await prisma.emailLog.findFirstOrThrow({
      where: { eventId, kind: 'email-change', to: 'parent@example.test' },
    });
    expect(notification).toMatchObject({ status: 'PENDING', attempts: 0 });
    expect(mailer.sent.some((message) => message.subject.endsWith('Your Netball Trials email was changed'))).toBe(false);

    vi.spyOn(mailer, 'send').mockRejectedValueOnce(new GmailDeliveryError('rejected', 403));
    const firstRun = await sendDueReminders({ prisma, mailer }, new Date('2026-09-10T22:30:00Z'));
    expect(firstRun).toMatchObject({ failed: 1, ambiguous: 0 });
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: notification.id } })).status).toBe('FAILED');

    const secondRun = await sendDueReminders({ prisma, mailer }, new Date('2026-09-10T22:31:00Z'));
    expect(secondRun).toMatchObject({ sent: 0, simulated: 1, failed: 0, ambiguous: 0 });
    const thirdRun = await sendDueReminders({ prisma, mailer }, new Date('2026-09-10T22:32:00Z'));
    expect(thirdRun).toMatchObject({ sent: 0 });
    expect(mailer.sent.filter((message) => message.to === 'parent@example.test' && message.subject.endsWith('Your Netball Trials email was changed'))).toHaveLength(1);
  });

  it('rebinds pending confirmation and checkout mail after a parent email change', async () => {
    const paid = await addRegistration('Ada', 'Lovelace', 'parent@example.test', { status: 'PAID', qrToken: 'paid-ticket' });
    const pending = await addRegistration('Grace', 'Hopper', 'parent@example.test');
    const oldToken = 'old-address-token-after-email-change';
    await prisma.parentAccessToken.create({ data: {
      email: 'parent@example.test', purpose: 'SIGN_IN', tokenHash: hashToken(oldToken),
      expiresAt: new Date(Date.now() + 60 * 60_000),
    } });
    const confirmation = await prisma.emailLog.create({ data: {
      eventId, registrationId: paid.id, batchId: 'confirmation-rebind', idempotencyKey: 'confirmation-rebind-old',
      to: 'parent@example.test', subject: 'Ticket', body: 'Ticket details', kind: 'confirmation', status: 'FAILED', attempts: 1,
    } });
    const checkout = await prisma.emailLog.create({ data: {
      eventId, registrationId: pending.id, batchId: 'checkout-rebind', idempotencyKey: 'checkout-rebind-old',
      to: 'parent@example.test', subject: 'Continue checkout', body: 'Checkout details', kind: 'checkout', status: 'PENDING',
    } });
    const cookie = await parentSession('parent@example.test');
    const cookies = { nt_parent: cookie };
    await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'family@example.test' } });
    const verification = mailer.sent.find((message) => message.subject.endsWith('Confirm your new Netball Trials email'));
    const changed = await app.inject({ method: 'POST', url: '/api/parent/email-change/confirm', cookies, payload: { token: rawToken(verification!.text) } });

    expect(changed.statusCode).toBe(200);
    expect(await prisma.parentAccessToken.findUnique({ where: { tokenHash: hashToken(oldToken) } })).toBeNull();
    expect(await prisma.emailLog.findUniqueOrThrow({ where: { id: confirmation.id } })).toMatchObject({
      to: 'family@example.test', status: 'FAILED', subject: 'Ticket', body: 'Ticket details',
    });
    expect(await prisma.emailLog.findUniqueOrThrow({ where: { id: checkout.id } })).toMatchObject({
      to: 'family@example.test', status: 'PENDING', subject: 'Continue checkout', body: 'Checkout details',
    });
  });

  it('reports an interrupted durable email-change notice for operator review', async () => {
    const registration = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const now = new Date('2026-09-10T22:30:00Z');
    const delivery = await prisma.emailLog.create({ data: {
      eventId, registrationId: registration.id, batchId: 'email-change-interrupted', idempotencyKey: 'email-change-interrupted',
      to: 'parent@example.test', subject: 'Your Netball Trials email was changed', body: 'Review the change.', kind: 'email-change',
      status: 'SENDING', attempts: 1, lastAttemptAt: new Date(now.getTime() - 11 * 60_000),
    } });

    const result = await sendDueReminders({ prisma, mailer }, now);

    expect(result.failed).toBe(0);
    expect(result.errors).toContainEqual({ eventId, message: expect.stringContaining(`email_change_notification_interrupted:${delivery.id}:attempt_1`) });
    expect(await prisma.emailLog.findUniqueOrThrow({ where: { id: delivery.id } })).toMatchObject({ status: 'AMBIGUOUS' });
  });

  it('returns a retryable response when email-change requests are rate limited', async () => {
    await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const cookie = await parentSession('parent@example.test');
    const cookies = { nt_parent: cookie };
    await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'family-one@example.test' } });
    await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'family-two@example.test' } });

    const limited = await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'family-three@example.test' } });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: 'try_again_later' });
  });

  it('reports an email-change delivery failure instead of claiming the link was sent', async () => {
    await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const cookie = await parentSession('parent@example.test');
    vi.spyOn(mailer, 'send').mockRejectedValueOnce(new Error('mail unavailable'));

    const response = await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies: { nt_parent: cookie }, payload: { email: 'family@example.test' } });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: 'email_change_unavailable' });
  });

  it('lets an Admin correct an unverified typo only after the new address confirms', async () => {
    const registration = await addRegistration('Ada', 'Lovelace', 'typo@example.test', { parentEmailVerifiedAt: null });
    const sibling = await addRegistration('Grace', 'Hopper', 'typo@example.test', { parentEmailVerifiedAt: null });
    const adminCookie = await signInAsNewAdmin(app, 'correction-admin@example.test');
    const unconfirmed = await app.inject({
      method: 'POST',
      url: `/api/admin/events/${eventId}/incomplete-registrations/${registration.id}/email-correction`,
      cookies: { nt_session: adminCookie },
      payload: { email: 'correct@example.test' },
    });
    expect(unconfirmed.statusCode).toBe(400);
    expect(mailer.sent.some((message) => message.to === 'correct@example.test')).toBe(false);
    const corrected = await app.inject({
      method: 'POST',
      url: `/api/admin/events/${eventId}/incomplete-registrations/${registration.id}/email-correction`,
      cookies: { nt_session: adminCookie },
      payload: { email: 'correct@example.test', familyConfirmed: true },
    });
    expect(corrected.statusCode).toBe(202);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).parentEmail).toBe('typo@example.test');
    const email = mailer.sent.find((message) => message.subject.endsWith('Confirm your Netball Trials email') && message.to === 'correct@example.test');
    expect(email).toBeDefined();
    const token = rawToken(email!.text);

    const verified = await app.inject({ method: 'POST', url: '/api/public/parent-access/verify', payload: { token, dateOfBirth: '2011-04-02' } });
    expect(verified.statusCode).toBe(200);
    const updated = await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } });
    expect(updated).toMatchObject({ parentEmail: 'correct@example.test', parentEmailVerifiedAt: expect.any(Date) });

    const siblingCorrection = await app.inject({
      method: 'POST',
      url: `/api/admin/events/${eventId}/incomplete-registrations/${sibling.id}/email-correction`,
      cookies: { nt_session: adminCookie },
      payload: { email: 'correct@example.test', familyConfirmed: true },
    });
    expect(siblingCorrection.statusCode).toBe(202);
    const siblingEmail = [...mailer.sent].reverse().find((message) => message.subject.endsWith('Confirm your Netball Trials email') && message.to === 'correct@example.test');
    const siblingToken = rawToken(siblingEmail!.text);
    const siblingVerified = await app.inject({ method: 'POST', url: '/api/public/parent-access/verify', payload: { token: siblingToken, dateOfBirth: '2011-04-02' } });
    expect(siblingVerified.statusCode).toBe(200);
    const siblingSession = siblingVerified.cookies.find((cookie) => cookie.name === 'nt_parent')!.value;
    const listed = await app.inject({ method: 'GET', url: '/api/parent/registrations', cookies: { nt_parent: siblingSession } });
    expect(listed.json()).toHaveLength(2);

    const audit = await prisma.registrationChangeLog.findFirstOrThrow({ where: { registrationId: registration.id } });
    expect(audit).toMatchObject({ actorType: 'ADMIN', changeData: { parentEmail: { from: 'typo@example.test', to: 'correct@example.test' } } });
  });

  it('waits for an in-flight message before changing the parent email', async () => {
    const registration = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const cookie = await parentSession('parent@example.test');
    const cookies = { nt_parent: cookie };
    await prisma.emailLog.create({
      data: {
        eventId, registrationId: registration.id, batchId: 'sending-old-address', idempotencyKey: 'sending-old-address-key',
        to: 'parent@example.test', subject: 'Checkout', body: 'Checkout link', kind: 'checkout', status: 'SENDING', attempts: 1,
      },
    });
    await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'family@example.test' } });
    const confirmation = mailer.sent.find((message) => message.subject.endsWith('Confirm your new Netball Trials email'));
    const token = rawToken(confirmation!.text);

    const changed = await app.inject({ method: 'POST', url: '/api/parent/email-change/confirm', cookies, payload: { token } });
    expect(changed.statusCode).toBe(409);
    expect(changed.json()).toEqual({ error: 'email_change_busy' });
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).parentEmail).toBe('parent@example.test');
    expect((await prisma.parentAccessToken.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } })).usedAt).toBeNull();
  });

  it('refuses to merge a parent group into an email already linked to another registration', async () => {
    const ada = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const existing = await addRegistration('Grace', 'Hopper', 'family@example.test');
    const cookie = await parentSession('parent@example.test');
    const cookies = { nt_parent: cookie };
    await app.inject({ method: 'POST', url: '/api/parent/email-change', cookies, payload: { email: 'family@example.test' } });
    const confirmation = mailer.sent.find((message) => message.subject.endsWith('Confirm your new Netball Trials email'));
    const token = rawToken(confirmation!.text);

    const result = await app.inject({ method: 'POST', url: '/api/parent/email-change/confirm', cookies, payload: { token } });
    expect(result.statusCode).toBe(409);
    expect(result.json()).toEqual({ error: 'email_change_unavailable' });
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: ada.id } })).toMatchObject({ parentEmail: 'parent@example.test' });
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: existing.id } })).toMatchObject({ parentEmail: 'family@example.test' });
    expect((await app.inject({ method: 'GET', url: '/api/parent/registrations', cookies })).json()).toHaveLength(1);
  });

  it('lets Admins inspect the recorded before-and-after values', async () => {
    const ada = await addRegistration('Ada', 'Lovelace', 'parent@example.test');
    const parentCookie = await parentSession('parent@example.test');
    await app.inject({ method: 'PATCH', url: `/api/parent/registrations/${ada.id}`, cookies: { nt_parent: parentCookie }, payload: { parentMobile: '0411111111' } });
    const adminCookie = await signInAsNewAdmin(app, 'audit-admin@example.test');

    const response = await app.inject({
      method: 'GET',
      url: `/api/admin/events/${eventId}/registrations/${ada.id}/changes`,
      cookies: { nt_session: adminCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([expect.objectContaining({
      actorType: 'PARENT', changedFields: ['parentMobile'],
      changes: [{ field: 'parentMobile', before: '0400000000', after: '0411111111' }],
    })]);
  });

  it('reports incomplete stages and only sends payment reminders to verified, pending registrations', async () => {
    const pending = await addRegistration('Ada', 'Lovelace', 'verified@example.test');
    const unverified = await addRegistration('Grace', 'Hopper', 'unverified@example.test', { parentEmailVerifiedAt: null });
    const expired = await addRegistration('Katherine', 'Johnson', 'expired@example.test', { status: 'EXPIRED', expiresAt: new Date(Date.now() - 1000) });
    const paid = await addRegistration('Dorothy', 'Vaughan', 'paid@example.test', { status: 'PAID' });
    const adminCookie = await signInAsNewAdmin(app, 'follow-up-admin@example.test');

    const denied = await app.inject({ method: 'GET', url: `/api/admin/events/${eventId}/incomplete-registrations` });
    expect(denied.statusCode).toBe(401);
    const list = await app.inject({ method: 'GET', url: `/api/admin/events/${eventId}/incomplete-registrations`, cookies: { nt_session: adminCookie } });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(3);
    expect(list.json()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: pending.id, stage: 'PAYMENT', parentEmailVerified: true }),
      expect.objectContaining({ id: unverified.id, stage: 'EMAIL_CONFIRMATION', parentEmailVerified: false }),
      expect.objectContaining({ id: expired.id, stage: 'PAYMENT_EXPIRED' }),
    ]));
    expect(list.json().some((registration: { id: string }) => registration.id === paid.id)).toBe(false);

    const refused = await app.inject({ method: 'POST', url: `/api/admin/events/${eventId}/incomplete-registrations/${unverified.id}/reminder`, cookies: { nt_session: adminCookie } });
    expect(refused.statusCode).toBe(409);
    expect(mailer.sent.some((message) => message.to === 'unverified@example.test')).toBe(false);

    const reminder = await app.inject({ method: 'POST', url: `/api/admin/events/${eventId}/incomplete-registrations/${pending.id}/reminder`, cookies: { nt_session: adminCookie } });
    expect(reminder.statusCode).toBe(200);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: pending.id } })).parentFollowUpSentAt).toBeInstanceOf(Date);
    const recovered = await app.inject({ method: 'POST', url: `/api/admin/events/${eventId}/incomplete-registrations/${expired.id}/reminder`, cookies: { nt_session: adminCookie } });
    expect(recovered.statusCode).toBe(200);
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: expired.id } })).toMatchObject({ status: 'PENDING', checkoutAttempt: 1 });
    expect(mailer.sent.some((message) => message.to === 'verified@example.test' && message.subject.endsWith('Continue your Netball Trials registration'))).toBe(true);
    const listAfter = await app.inject({ method: 'GET', url: `/api/admin/events/${eventId}/incomplete-registrations`, cookies: { nt_session: adminCookie } });
    expect(listAfter.json().find((registration: { id: string }) => registration.id === pending.id).followUpSentAt).toBeTruthy();
  });
  it('signs in with a differently cased email and reaches registrations stored in lowercase', async () => {
    const ada = await addRegistration('Ada', 'Lovelace', 'parent1@example.test');
    const cookie = await parentSession('  PARENT1@Example.TEST  ');
    const listed = await app.inject({ method: 'GET', url: '/api/parent/registrations', cookies: { nt_parent: cookie } });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().map((registration: { id: string }) => registration.id)).toEqual([ada.id]);
  });
});
