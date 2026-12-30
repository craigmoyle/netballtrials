import { randomUUID } from 'node:crypto';
import type { PrismaClient, Registration } from '@prisma/client';
import type { AppDeps } from '../app';
import { sendEmailToRecipient } from '../messages/service';
import type { EmailProvider } from '../mail/provider';
import type { CheckoutSession, PaymentProvider } from '../payments/provider';
import type { Env } from '../env';
import { PENDING_TTL_MS } from './service';
import { isEventOver } from '../time/melbourne';

type CheckoutDeps = {
  prisma: PrismaClient;
  mailer: EmailProvider;
  payment: PaymentProvider;
  env: Pick<Env, 'PAYMENT_PROVIDER' | 'WEB_ORIGIN'>;
  log?: AppDeps['log'];
};

const STRIPE_CHECKOUT_MIN_LIFETIME_MS = 30 * 60_000;
const STRIPE_CHECKOUT_SAFETY_MS = 5 * 60_000;
const STRIPE_CHECKOUT_WINDOW_MS = STRIPE_CHECKOUT_MIN_LIFETIME_MS + STRIPE_CHECKOUT_SAFETY_MS;

async function checkoutExpiry(
  prisma: PrismaClient,
  registrationId: string,
  now: Date,
): Promise<Date | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await prisma.registration.findUnique({
      where: { id: registrationId },
      select: { status: true, checkoutSessionId: true, expiresAt: true, createdAt: true },
    });
    if (!current || current.status !== 'PENDING' || current.expiresAt <= now) return null;
    const remaining = current.expiresAt.getTime() - now.getTime();
    if (current.checkoutSessionId || remaining >= STRIPE_CHECKOUT_WINDOW_MS) return current.expiresAt;

    // Stripe requires a 30-minute minimum; this one-time extension adds a 5-minute safety margin.
    const originalExpiry = current.createdAt.getTime() + PENDING_TTL_MS;
    if (current.expiresAt.getTime() > originalExpiry) {
      return remaining >= STRIPE_CHECKOUT_MIN_LIFETIME_MS + 60_000 ? current.expiresAt : null;
    }
    const extendedExpiry = new Date(now.getTime() + STRIPE_CHECKOUT_WINDOW_MS);
    const extended = await prisma.registration.updateMany({
      where: { id: registrationId, status: 'PENDING', checkoutSessionId: null, expiresAt: current.expiresAt },
      data: { expiresAt: extendedExpiry },
    });
    if (extended.count === 1) return extendedExpiry;
  }
  return null;
}

export async function createRegistrationCheckout(
  deps: CheckoutDeps,
  registration: Pick<Registration, 'id' | 'eventId' | 'parentEmail' | 'amountCents' | 'currency' | 'expiresAt' | 'checkoutSessionId' | 'checkoutAttempt'>,
  now = new Date(),
): Promise<CheckoutSession | null> {
  try {
    const blocked = await deps.prisma.reviewItem.findFirst({
      where: { registrationId: registration.id, reason: 'payment_without_registration', resolvedAt: null },
      select: { id: true },
    });
    if (blocked) return null;
    const active = await deps.prisma.registration.findUnique({
      where: { id: registration.id },
      select: { status: true, expiresAt: true, checkoutAttempt: true, ageFlagged: true, event: { select: { eventDate: true } } },
    });
    if (!active || active.status !== 'PENDING' || active.ageFlagged || active.expiresAt <= now || isEventOver(active.event.eventDate, now)) return null;
    if (deps.env.PAYMENT_PROVIDER === 'fake' && registration.checkoutSessionId?.startsWith('fake_sim_')) {
      const current = await deps.prisma.registration.findUnique({
        where: { id: registration.id },
        select: { status: true, checkoutSessionId: true },
      });
      if (current?.status !== 'PENDING' || current.checkoutSessionId !== registration.checkoutSessionId) return null;
      return {
        sessionId: registration.checkoutSessionId,
        url: `https://checkout.test/${registration.checkoutSessionId}`,
      };
    }

    const expiresAt = deps.env.PAYMENT_PROVIDER === 'stripe'
      ? await checkoutExpiry(deps.prisma, registration.id, now)
      : registration.expiresAt;
    if (!expiresAt) return null;
    const checkout = await deps.payment.createCheckout({
      registrationId: registration.id,
      amountCents: registration.amountCents,
      currency: registration.currency,
      productName: 'Netball trials registration',
      successUrl: `${deps.env.WEB_ORIGIN}/register/${registration.eventId}/pending?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${deps.env.WEB_ORIGIN}/register/${registration.eventId}`,
      expiresAt,
    }, active.checkoutAttempt === 0 ? registration.id : `${registration.id}:${active.checkoutAttempt}`);
    if (!checkout.url || !checkout.sessionId) return null;

    const saved = await deps.prisma.registration.updateMany({
      where: {
        id: registration.id,
        status: 'PENDING',
        checkoutSessionId: registration.checkoutSessionId,
      },
      data: { checkoutSessionId: checkout.sessionId },
    });
    if (saved.count === 0) {
      const current = await deps.prisma.registration.findUnique({
        where: { id: registration.id },
        select: { status: true, checkoutSessionId: true },
      });
      if (current?.status !== 'PENDING' || current.checkoutSessionId !== checkout.sessionId) return null;
    }

    return checkout;
  } catch {
    deps.log?.error({ code: 'checkout_outcome_unknown' }, 'checkout_create_failed');
    // A lost response or failed local write can follow provider success. Keep
    // the pending registration so retries reuse its original idempotency key.
    return null;
  }
}

export async function assertNoUnverifiedPendingCheckouts(prisma: PrismaClient): Promise<void> {
  const count = await prisma.registration.count({
    where: {
      parentEmailVerifiedAt: null,
      checkoutSessionId: { not: null },
      OR: [{ status: 'PENDING' }, { status: 'WITHDRAWN', paidAt: null }],
    },
  });
  if (count > 0) {
    throw new Error('Unverified Checkout sessions remain; run node --import tsx src/scripts/expire-unverified-checkouts.ts before serving traffic');
  }
}

export async function expireUnverifiedPendingCheckouts(
  prisma: PrismaClient,
  payment: PaymentProvider,
): Promise<{ found: number; markedExpired: number; unresolved: string[] }> {
  const registrations = await prisma.registration.findMany({
    where: {
      parentEmailVerifiedAt: null,
      checkoutSessionId: { not: null },
      OR: [{ status: 'PENDING' }, { status: 'WITHDRAWN', paidAt: null }],
    },
    select: { id: true, status: true, checkoutSessionId: true },
    orderBy: { id: 'asc' },
  });
  let markedExpired = 0;
  const unresolved: string[] = [];
  for (const registration of registrations) {
    let providerExpired = false;
    try {
      providerExpired = await payment.expireCheckout(registration.checkoutSessionId!);
    } catch {
      unresolved.push(registration.id);
      continue;
    }
    if (!providerExpired) {
      unresolved.push(registration.id);
      continue;
    }
    const changed = await prisma.registration.updateMany({
      where: {
        id: registration.id,
        status: registration.status,
        parentEmailVerifiedAt: null,
        checkoutSessionId: registration.checkoutSessionId,
        ...(registration.status === 'WITHDRAWN' ? { paidAt: null } : {}),
      },
      data: { ...(registration.status === 'PENDING' ? { status: 'EXPIRED' as const } : {}), checkoutSessionId: null },
    });
    if (changed.count !== 1) {
      unresolved.push(registration.id);
      continue;
    }
    markedExpired += 1;
  }
  return { found: registrations.length, markedExpired, unresolved };
}

export async function sendCheckoutContinuation(
  deps: CheckoutDeps,
  registration: Pick<Registration, 'id' | 'eventId' | 'parentEmail' | 'amountCents' | 'currency' | 'expiresAt' | 'checkoutSessionId' | 'checkoutAttempt'>,
  now = new Date(),
  options: { batchId?: string; senderUserId?: string } = {},
): Promise<boolean> {
  const checkout = await createRegistrationCheckout(deps, registration, now);
  if (!checkout) return false;

  try {
    const delivery = await sendEmailToRecipient(
      { prisma: deps.prisma, mailer: deps.mailer },
      {
        eventId: registration.eventId,
        registrationId: registration.id,
        to: registration.parentEmail,
        kind: 'checkout',
        batchId: options.batchId ?? `checkout:${registration.id}:${randomUUID()}`,
        senderUserId: options.senderUserId,
      },
      {
        subject: 'Continue your Netball Trials registration',
        text: `Use this link to pay for your Netball Trials registration: ${checkout.url}\n\nIf you didn’t ask for this, contact the club.`,
      },
      now,
    );
    return delivery.sent + delivery.simulated === 1;
  } catch {
    // Durable delivery diagnostics/retries are recorded by the email log.
    return false;
  }
}

export async function recoverRegistrationCheckout(
  deps: Pick<CheckoutDeps, 'prisma'> & { payment?: PaymentProvider },
  registrationId: string,
  now = new Date(),
): Promise<Registration | null> {
  const current = await deps.prisma.registration.findUnique({
    where: { id: registrationId },
    select: { status: true, checkoutSessionId: true, expiresAt: true, event: { select: { eventDate: true } } },
  });
  if (!current || isEventOver(current.event.eventDate, now)) return null;
  if (!['PENDING', 'EXPIRED', 'FAILED'].includes(current.status)) return null;
  if (current.status === 'PENDING' && current.expiresAt > now) {
    return deps.prisma.registration.findFirst({
      where: { id: registrationId, status: 'PENDING', parentEmailVerifiedAt: { not: null }, anonymizedAt: null },
    });
  }
  if (current.status === 'PENDING' && current.expiresAt <= now && current.checkoutSessionId) {
    if (!deps.payment) return null;
    try {
      if (!(await deps.payment.expireCheckout(current.checkoutSessionId))) {
        const row = await deps.prisma.registration.findUnique({ where: { id: registrationId }, select: { eventId: true, checkoutAttempt: true } });
        if (row) await deps.prisma.reviewItem.createMany({ data: [{
          eventId: row.eventId, registrationId, reason: 'payment_without_registration',
          note: 'Stripe says the earlier payment page is already complete or can’t be closed. Check whether they paid before charging again.',
          dedupeKey: `registration:${registrationId}:checkout_complete:${row.checkoutAttempt}`,
        }], skipDuplicates: true });
        return null;
      }
    } catch {
      return null;
    }
  }
  const blocked = await deps.prisma.reviewItem.findFirst({
    where: { registrationId, reason: 'payment_without_registration', resolvedAt: null },
    select: { id: true },
  });
  if (blocked) return null;
  const expiresAt = new Date(now.getTime() + PENDING_TTL_MS);
  await deps.prisma.registration.updateMany({
    where: {
      id: registrationId,
      status: current.status,
      checkoutSessionId: current.checkoutSessionId,
      ageFlagged: false,
      parentEmailVerifiedAt: { not: null },
      anonymizedAt: null,
    },
    data: {
      status: 'PENDING',
      expiresAt,
      checkoutSessionId: null,
      checkoutAttempt: { increment: 1 },
    },
  });
  return deps.prisma.registration.findFirst({
    where: {
      id: registrationId,
      status: 'PENDING',
      expiresAt: { gt: now },
      parentEmailVerifiedAt: { not: null },
      anonymizedAt: null,
    },
  });
}

export async function sendRecoveredCheckoutContinuation(
  deps: CheckoutDeps,
  registrationId: string,
  now = new Date(),
  options: { batchId?: string; senderUserId?: string } = {},
): Promise<boolean> {
  const registration = await recoverRegistrationCheckout(deps, registrationId, now);
  return registration ? sendCheckoutContinuation(deps, registration, now, options) : false;
}
