import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDeps } from '../../app';
import { prisma } from '../../db';
import { loadEnv } from '../../env';
import { createDevMailer } from '../../mail/dev-mailer';
import { createFakePaymentProvider } from '../../payments/fake';
import { assertNoUnverifiedPendingCheckouts, createRegistrationCheckout, expireUnverifiedPendingCheckouts, sendCheckoutContinuation, sendRecoveredCheckoutContinuation } from '../../registrations/checkout';
import { continueParentCheckout, listParentRegistrations } from '../../parents/registrations';
import { resetDb } from '../helpers/db';
import { eventFixture, registrationFixture } from '../helpers/fixtures';

// Checkout closes once the event date passes.
const UPCOMING = new Date('2099-09-12T00:00:00.000Z');

beforeEach(async () => {
  await resetDb();
  await prisma.memberAssociation.create({ data: { name: 'MENA', active: true } });
});

function makeDeps(provider: 'fake' | 'stripe' = 'fake') {
  const payment = createFakePaymentProvider();
  const mailer = createDevMailer([]);
  const deps = {
    prisma,
    payment,
    mailer,
    env: loadEnv(provider === 'fake'
      ? { NODE_ENV: 'test', PAYMENT_PROVIDER: 'fake' }
      : { NODE_ENV: 'test', PAYMENT_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' }),
  } satisfies AppDeps;
  return { deps, payment, mailer };
}

async function createPendingRegistration(overrides: Record<string, unknown> = {}) {
  const event = await prisma.event.create({ data: { ...eventFixture({ eventDate: UPCOMING }), status: 'OPEN' } });
  return prisma.registration.create({ data: registrationFixture(event.id, {
    parentEmailVerifiedAt: new Date('2026-09-01T00:00:00Z'), ...overrides,
  }) });
}

describe('expireUnverifiedPendingCheckouts', () => {
  it('expires legacy unverified sessions and reports sessions that cannot be expired', async () => {
    const expiredRegistration = await createPendingRegistration({ parentEmailVerifiedAt: null });
    const unresolvedRegistration = await prisma.registration.create({
      data: registrationFixture(expiredRegistration.eventId, {
        playerFirstName: 'Grace', playerNameNormalized: 'grace hopper', checkoutSessionId: 'cs_unresolved',
      }),
    });
    const withdrawnRegistration = await prisma.registration.create({
      data: registrationFixture(expiredRegistration.eventId, { playerFirstName: 'Dorothy', playerNameNormalized: 'dorothy vaughan' }),
    });
    const { deps, payment } = makeDeps();
    const session = await createRegistrationCheckout(deps, expiredRegistration);
    const withdrawnSession = await createRegistrationCheckout(deps, withdrawnRegistration);
    expect(session).not.toBeNull();
    expect(withdrawnSession).not.toBeNull();
    await prisma.registration.update({ where: { id: withdrawnRegistration.id }, data: { status: 'WITHDRAWN' } });

    const result = await expireUnverifiedPendingCheckouts(prisma, payment);
    expect(result).toEqual({ found: 3, markedExpired: 2, unresolved: [unresolvedRegistration.id] });
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: expiredRegistration.id } })).toMatchObject({ status: 'EXPIRED', checkoutSessionId: null });
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: withdrawnRegistration.id } })).toMatchObject({ status: 'WITHDRAWN', checkoutSessionId: null });
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: unresolvedRegistration.id } })).toMatchObject({ status: 'PENDING', checkoutSessionId: 'cs_unresolved' });
    await expect(assertNoUnverifiedPendingCheckouts(prisma)).rejects.toThrow('node --import tsx src/scripts/expire-unverified-checkouts.ts');
    await prisma.registration.update({ where: { id: unresolvedRegistration.id }, data: { status: 'EXPIRED', checkoutSessionId: null } });
    await expect(assertNoUnverifiedPendingCheckouts(prisma)).resolves.toBeUndefined();
  });
});

describe('createRegistrationCheckout', () => {
  it.each(['PENDING', 'EXPIRED', 'FAILED'] as const)('takes payment for a %s registration on the event date but not after it', async (status) => {
    const registration = await createPendingRegistration({ status, expiresAt: new Date('2099-09-14T00:00:00Z') });
    const { deps, payment } = makeDeps('stripe');
    // 00:30 the next day in Melbourne.
    const after = new Date('2099-09-12T14:30:00Z');
    expect(await sendRecoveredCheckoutContinuation(deps, registration.id, after)).toBe(false);
    await expect(continueParentCheckout(deps, registration.parentEmail, registration.id, after)).rejects.toMatchObject({ code: 'checkout_unavailable' });
    expect((await listParentRegistrations(prisma, registration.parentEmail, after))[0].canContinueCheckout).toBe(false);
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({ status, checkoutSessionId: null, checkoutAttempt: 0 });
    expect(payment.checkouts).toHaveLength(0);

    const onTheDay = new Date('2099-09-12T01:00:00Z');
    expect((await listParentRegistrations(prisma, registration.parentEmail, onTheDay))[0].canContinueCheckout).toBe(true);
    expect(await sendRecoveredCheckoutContinuation(deps, registration.id, onTheDay)).toBe(true);
  });

  it.each(['EXPIRED', 'FAILED'] as const)('recovers a verified %s registration with a fresh expiry and idempotency key', async (status) => {
    const now = new Date('2026-10-10T00:00:00.000Z');
    const registration = await createPendingRegistration({ status, expiresAt: new Date('2026-10-09T00:00:00.000Z'), checkoutSessionId: `cs_old_${status}` });
    const { deps, mailer } = makeDeps('stripe');
    const createCheckout = vi.fn(async (_request: unknown, key: string) => ({
      sessionId: `cs_${key}`, url: `https://checkout.test/${key}`,
    }));

    await expect(sendRecoveredCheckoutContinuation({ ...deps, payment: { ...deps.payment, createCheckout } }, registration.id, now)).resolves.toBe(true);

    expect(createCheckout.mock.calls[0]?.[1]).toBe(`${registration.id}:1`);
    const recovered = await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } });
    expect(recovered).toMatchObject({ status: 'PENDING', checkoutAttempt: 1, checkoutSessionId: `cs_${registration.id}:1` });
    expect(recovered.expiresAt.getTime()).toBe(now.getTime() + 24 * 60 * 60_000);
    expect(mailer.sent).toHaveLength(1);
  });

  it.each([
    ['withdrawn', { status: 'WITHDRAWN' }],
    ['anonymized', { status: 'EXPIRED', anonymizedAt: new Date('2026-10-01T00:00:00.000Z') }],
    ['unverified', { status: 'FAILED', parentEmailVerifiedAt: null }],
  ] as const)('does not recover a %s registration', async (_label, overrides) => {
    const registration = await createPendingRegistration(overrides);
    const { deps, payment } = makeDeps();

    await expect(sendRecoveredCheckoutContinuation(deps, registration.id)).resolves.toBe(false);

    expect(payment.checkouts).toHaveLength(0);
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject(overrides);
  });

  it('persists a fake session without sending a checkout email', async () => {
    const registration = await createPendingRegistration();
    const { deps, payment, mailer } = makeDeps();

    const session = await createRegistrationCheckout(deps, registration);
    const saved = await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } });

    expect(session?.sessionId).toMatch(/^fake_/);
    expect(saved.checkoutSessionId).toBe(session?.sessionId);
    expect(payment.checkouts).toHaveLength(1);
    expect(mailer.sent).toHaveLength(0);
  });

  it('keeps sending the Checkout link to the stored parent when requested', async () => {
    const registration = await createPendingRegistration();
    const { deps, mailer } = makeDeps();

    await expect(sendCheckoutContinuation(deps, registration)).resolves.toBe(true);

    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0].to).toBe('anne@example.com');
    expect(mailer.sent[0].text).toContain('https://checkout.test/fake_');
  });

  it('treats a simulated checkout delivery as sent', async () => {
    const registration = await createPendingRegistration();
    const { deps } = makeDeps();
    const mailer = { send: vi.fn(async () => 'simulated' as const) };

    await expect(sendCheckoutContinuation({ ...deps, mailer }, registration)).resolves.toBe(true);

    expect(mailer.send).toHaveBeenCalledOnce();
    expect(await prisma.emailLog.findFirstOrThrow()).toMatchObject({ status: 'SENT', simulated: true });
  });

  it('extends a late first Stripe Checkout to the provider minimum and keeps retries idempotent', async () => {
    const event = await prisma.event.create({ data: { ...eventFixture({ eventDate: UPCOMING }), status: 'OPEN' } });
    const now = new Date('2026-10-10T00:00:00.000Z');
    const createdAt = new Date(now.getTime() - 23 * 60 * 60_000 - 45 * 60_000);
    const registration = await prisma.registration.create({ data: registrationFixture(event.id, {
      createdAt, expiresAt: new Date(createdAt.getTime() + 24 * 60 * 60_000),
    }) });
    const { deps, payment } = makeDeps('stripe');
    const requests: Array<{ expiresAt: Date }> = [];
    const stripe = { ...payment, createCheckout: async (request: { expiresAt: Date }) => {
      requests.push(request);
      return { sessionId: 'cs_late', url: 'https://checkout.test/cs_late' };
    } };
    const stripeDeps = { ...deps, payment: stripe };

    const first = await createRegistrationCheckout(stripeDeps, registration, now);
    const retry = await createRegistrationCheckout(stripeDeps, registration, new Date(now.getTime() + 60_000));
    expect(first?.sessionId).toBe('cs_late');
    expect(retry?.sessionId).toBe('cs_late');
    expect(requests).toHaveLength(2);
    expect(requests[0]?.expiresAt).toEqual(requests[1]?.expiresAt);
    expect(requests[0]!.expiresAt.getTime() - now.getTime()).toBeGreaterThanOrEqual(35 * 60_000);
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({
      checkoutSessionId: 'cs_late', expiresAt: requests[0]!.expiresAt,
    });
  });

  it('uses an injected registration clock when checking checkout mail expiry', async () => {
    const now = new Date('2026-09-11T14:30:00Z');
    const registration = await createPendingRegistration();
    await prisma.registration.update({ where: { id: registration.id }, data: { expiresAt: new Date(+now + 86_400_000) } });
    const { deps, mailer } = makeDeps();
    expect(await sendCheckoutContinuation(deps, registration, now)).toBe(true);
    expect(mailer.sent).toHaveLength(1);
  });

  it('keeps an unbound registration pending when the provider outcome is unknown', async () => {
    const registration = await createPendingRegistration();
    const { deps } = makeDeps('stripe');
    const failing = { ...deps, payment: { ...deps.payment, createCheckout: async () => { throw new Error('Stripe unavailable'); } } };

    await expect(createRegistrationCheckout(failing, registration)).resolves.toBeNull();

    const saved = await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } });
    expect(saved.status).toBe('PENDING');
  });

  it.each(['response lost', 'database write failed'])('recovers the same external session after %s without abandoning the registration', async (failure) => {
    const registration = await createPendingRegistration();
    const { deps } = makeDeps('stripe');
    const sessions = new Map<string, { sessionId: string; url: string }>();
    let first = true;
    const createCheckout = vi.fn(async (_request, key: string) => {
      if (!sessions.has(key)) sessions.set(key, { sessionId: `cs_${key}`, url: `https://checkout.test/${key}` });
      if (failure === 'response lost' && first) {
        first = false;
        throw new Error('response lost with secret-token');
      }
      return sessions.get(key)!;
    });
    const extended = prisma.$extends({ query: { registration: { async updateMany({ args, query }) {
      if (failure === 'database write failed' && first && args.data.checkoutSessionId) {
        first = false;
        throw new Error('DB query containing secret-token');
      }
      return query(args);
    } } } });
    const log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    const recovering = { ...deps, prisma: extended as typeof prisma, payment: { ...deps.payment, createCheckout }, log };
    expect(await createRegistrationCheckout(recovering, registration)).toBeNull();
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({ status: 'PENDING', checkoutSessionId: null });
    expect(await createRegistrationCheckout(recovering, registration)).toEqual(sessions.get(registration.id));
    expect(sessions.size).toBe(1);
    expect(createCheckout.mock.calls.map((call) => call[1])).toEqual([registration.id, registration.id]);
    expect(await prisma.registration.count()).toBe(1);
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({ status: 'PENDING', checkoutSessionId: `cs_${registration.id}` });
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('secret-token');
  });

  it('does not let a failing concurrent caller invalidate a successful checkout', async () => {
    const registration = await createPendingRegistration();
    const { deps } = makeDeps('stripe');
    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const finish = new Promise<void>((resolve) => { release = resolve; });
    const session = { sessionId: 'cs_shared', url: 'https://checkout.test/shared' };
    let calls = 0;
    const concurrent = { ...deps, payment: { ...deps.payment, createCheckout: async () => {
      if (++calls === 1) { entered(); await finish; return session; }
      throw new Error('idempotency key in use');
    } } };
    const successful = createRegistrationCheckout(concurrent, registration);
    await started;
    try { expect(await createRegistrationCheckout(concurrent, registration)).toBeNull(); }
    finally { release(); }
    expect(await successful).toEqual(session);
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({ status: 'PENDING', checkoutSessionId: 'cs_shared' });
  });

  it('leaves a registration with an existing Checkout session pending when a refresh fails', async () => {
    const event = await prisma.event.create({ data: { ...eventFixture({ eventDate: UPCOMING }), status: 'OPEN' } });
    const registration = await prisma.registration.create({ data: { ...registrationFixture(event.id), checkoutSessionId: 'cs_existing' } });
    const { deps } = makeDeps('stripe');
    const failing = { ...deps, payment: { ...deps.payment, createCheckout: async () => { throw new Error('Stripe unavailable'); } } };

    await expect(createRegistrationCheckout(failing, registration)).resolves.toBeNull();

    const saved = await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } });
    expect(saved).toMatchObject({ status: 'PENDING', checkoutSessionId: 'cs_existing' });
  });
  it('creates Checkout again once an orphaned-payment review item is resolved, and not before', async () => {
    const event = await prisma.event.create({ data: eventFixture({ eventDate: UPCOMING }) });
    const registration = await prisma.registration.create({ data: registrationFixture(event.id, { status: 'PENDING', expiresAt: new Date(Date.now() + 3_600_000) }) });
    const item = await prisma.reviewItem.create({ data: { eventId: event.id, registrationId: registration.id, reason: 'payment_without_registration' } });
    let created = 0;
    const payment = { createCheckout: async () => { created += 1; return { sessionId: 'cs_1', url: 'https://c/1' }; } } as unknown as AppDeps['payment'];
    const deps = { prisma, mailer: createDevMailer([]), payment, env: { PAYMENT_PROVIDER: 'stripe', WEB_ORIGIN: 'http://x' } } as unknown as Parameters<typeof createRegistrationCheckout>[0];
    expect(await createRegistrationCheckout(deps, registration)).toBeNull();
    expect(created).toBe(0);
    await prisma.reviewItem.update({ where: { id: item.id }, data: { resolvedAt: new Date() } });
    expect(await createRegistrationCheckout(deps, registration)).not.toBeNull();
    expect(created).toBe(1);
  });
});
