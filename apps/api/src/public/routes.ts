import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app';
import { sendCheckoutContinuation } from '../registrations/checkout';
import { sendConfirmation } from '../registrations/confirmation';
import {
  RegistrationConflictError,
  RegistrationIneligibleError,
  RegistrationValidationError,
  createPendingRegistration,
} from '../registrations/service';
import type { RegistrationInput } from '../registrations/schemas';
import { reserveVerificationSend, sendRegistrationEmailVerification } from '../parents/access';
import { normalizeEmail } from '../auth/service';
import { publicApiOrigin } from '../policy';
import { consumeRateLimit, rateLimitClientKey } from '../security/rate-limit';
import { processPaymentEvent, registerStripeWebhookRoute } from '../payments/webhook';
import type { WebhookEvent } from '../payments/provider';
import { getPublicEvent, getTicket, getTicketCalendar, listPublicEvents } from './service';

const REGISTRATION_LIMIT = 10;
const REGISTRATION_WINDOW_MS = 15 * 60_000;
const REGISTRATION_FOLLOW_UP_LIMIT = 3;
const NEUTRAL_ACKNOWLEDGEMENT = { status: 'received' } as const;

function registrationRateKey(eventId: string, clientIp: string): string {
  return createHash('sha256')
    .update(`registration\0${eventId}\0${clientIp}`)
    .digest('hex');
}

async function sendDuplicateGuidance(
  deps: AppDeps,
  registration: {
    id: string;
    eventId: string;
    status: string;
    playerFirstName: string;
    playerLastName: string;
    parentEmail: string;
    policyReference: string;
    qrToken: string | null;
  },
): Promise<void> {
  try {
    const event = await deps.prisma.event.findUnique({ where: { id: registration.eventId } });
    if (registration.status === 'PAID' && registration.qrToken && event) {
      await sendConfirmation(
        { prisma: deps.prisma, mailer: deps.mailer },
        registration,
        event,
        `${deps.env.WEB_ORIGIN}/ticket/${registration.qrToken}`,
        { batchId: `confirmation-resend:${registration.id}:${randomUUID()}` },
      );
      return;
    }
    // Sent only to the address on file, and without player details, in case someone else typed the names.
    const unpaid = ['EXPIRED', 'FAILED'].includes(registration.status);
    await deps.mailer.send({
      to: registration.parentEmail,
      subject: 'Netball Trials registration help',
      text: `Someone tried to register a player who already has a registration under this email address. ${unpaid
        ? `That registration isn’t complete because it hasn’t been paid for. To pay, sign in to Manage registrations: ${deps.env.WEB_ORIGIN}/manage-registration`
        : 'That registration is no longer active and can’t be restarted online. If the player wants to take part, contact the club.'}\n\nIf this wasn’t you, ignore this email.`,
    });
  } catch {
    // Do not reveal delivery or registration state to the address supplied in a duplicate attempt.
  }
}

export function registerPublicRoutes(app: FastifyInstance, deps: AppDeps): void {
  const confirmations = new Set<Promise<void>>();
  registerStripeWebhookRoute(app, deps, confirmations);

  if (deps.env.PAYMENT_PROVIDER === 'fake' && deps.env.APP_ENV === 'testing') {
    app.post('/api/public/fake-checkouts/complete', async (req) => {
      const body = req.body as { simulationToken?: unknown } | null;
      const simulationToken = body?.simulationToken;
      if (typeof simulationToken !== 'string' || simulationToken.length === 0) {
        return { status: 'not_completed' as const };
      }

      const registration = await deps.prisma.registration.findUnique({
        where: { checkoutSessionId: simulationToken },
      });
      if (!registration) return { status: 'not_completed' as const };
      if (registration.status === 'PAID') return { status: 'paid' as const };

      const now = new Date();
      if (registration.status !== 'PENDING' || registration.expiresAt <= now || !deps.payment.completeLocalCheckout || !(await deps.payment.completeLocalCheckout(simulationToken))) {
        return { status: 'not_completed' as const };
      }

      const event: WebhookEvent = {
        kind: 'checkout_completed',
        stripeEventId: `fake:${simulationToken}:completed`,
        registrationId: registration.id,
        sessionId: simulationToken,
        amountCents: registration.amountCents,
        currency: registration.currency,
        paymentStatus: 'paid',
        paymentIntentId: `fake_pi_${simulationToken}`,
      };
      const result = await processPaymentEvent(deps, event, now, confirmations);
      return {
        status: result?.outcome === 'paid' || result?.outcome === 'already_paid' ? 'paid' : 'not_completed',
      } as const;
    });
  }

  app.get('/api/public/events', async () => listPublicEvents(deps.prisma));

  app.get('/api/public/events/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = await getPublicEvent(deps.prisma, id, publicApiOrigin(deps.env));
    if (!event) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return event;
  });

  app.get('/api/public/checkout-sessions/:sessionId/status', async (req, reply) => {
    const { sessionId } = req.params as { sessionId: string };
    // Pending pages slow down after the first checks so families can share venue Wi-Fi.
    const statusKey = createHash('sha256').update(`checkout-status\0${rateLimitClientKey(req.ip)}`).digest('hex');
    if (!(await consumeRateLimit(deps.prisma, statusKey, new Date(), 120, 60_000))) {
      return reply.header('Retry-After', '60').code(429).send({ error: 'try_again_later' });
    }
    const registration = await deps.prisma.registration.findUnique({
      where: { checkoutSessionId: sessionId },
      select: { status: true, qrToken: true },
    });
    if (!registration) {
      return reply.code(404).send({ error: 'not_found' });
    }
    if (registration.status !== 'PAID' || !registration.qrToken) return { status: registration.status };
    const ticket = await getTicket(deps.prisma, registration.qrToken);
    if (!ticket) return { status: registration.status };
    const token = encodeURIComponent(registration.qrToken);
    return {
      status: registration.status,
      ticketPath: `/ticket/${token}`,
      calendarUrl: `${publicApiOrigin(deps.env)}/api/public/ticket/${token}/calendar`,
      ticket,
    };
  });

  app.get('/api/public/ticket/:token/calendar', async (req, reply) => {
    const { token } = req.params as { token: string };
    const file = await getTicketCalendar(deps.prisma, token);
    if (!file) return reply.code(404).send({ error: 'not_found' });
    return reply
      .type('text/calendar; charset=utf-8')
      .header('content-disposition', `attachment; filename="${file.filename}"`)
      .send(file.calendar);
  });

  app.get('/api/public/ticket/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const ticket = await getTicket(deps.prisma, token);
    if (!ticket) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return ticket;
  });

  app.post('/api/public/events/:id/registrations', async (req, reply) => {
    const { id } = req.params as { id: string };
    const now = new Date();
    // Unknown event ids must not mint rate-limit buckets.
    if (!await deps.prisma.event.findUnique({ where: { id }, select: { id: true } })) {
      return reply.code(404).send({ error: 'not_found' });
    }
    const key = registrationRateKey(id, rateLimitClientKey(req.ip));
    if (!(await consumeRateLimit(deps.prisma, key, now, REGISTRATION_LIMIT, REGISTRATION_WINDOW_MS))) {
      return reply.code(429).send({ error: 'try_again_later' });
    }

    try {
      const registration = await createPendingRegistration(
        deps.prisma,
        id,
        req.body as RegistrationInput,
        now,
        publicApiOrigin(deps.env),
      );
      const sent = await sendRegistrationEmailVerification(deps, registration, now);
      if (sent === 'rate_limited') return reply.code(429).send({ error: 'verification_rate_limited' });
      if (!sent) {
        return reply.code(503).send({ error: 'email_verification_unavailable' });
      }
      return reply.code(202).send(NEUTRAL_ACKNOWLEDGEMENT);
    } catch (error) {
      if (error instanceof RegistrationValidationError) {
        return reply.code(400).send({ error: 'validation_failed', fields: error.fields });
      }
      if (error instanceof RegistrationIneligibleError) {
        return reply.code(422).send({ error: 'ineligible', competitionYear: error.competitionYear, minAge: error.minAge, maxAge: error.maxAge });
      }
      if (error instanceof RegistrationConflictError) {
        if (error.reason === 'duplicate') {
          const registration = error.existing;
          const submitted = normalizeEmail((req.body as RegistrationInput).parentEmail);
          // Errors about the stored address are only shown to someone who typed that address.
          const ownAddress = registration?.parentEmail === submitted;
          let followUp = false;
          if (registration) {
            const followUpKey = createHash('sha256').update(`registration-follow-up\0${registration.id}`).digest('hex');
            followUp = await consumeRateLimit(deps.prisma, followUpKey, now, REGISTRATION_FOLLOW_UP_LIMIT, REGISTRATION_WINDOW_MS);
          }
          const verify = followUp && registration?.status === 'PENDING' && !registration.parentEmailVerifiedAt;
          // Every submission counts once against the address typed in, as a new registration does,
          // so the limit cannot reveal that a player is already registered. The send below counts its own.
          if (!(ownAddress && verify) && !(await reserveVerificationSend(deps.prisma, submitted, now))) {
            return reply.code(429).send({ error: 'verification_rate_limited' });
          }
          if (registration && followUp) {
            if (registration.status === 'PENDING') {
              const sent = registration.parentEmailVerifiedAt
                ? await sendCheckoutContinuation(deps, registration, now)
                : await sendRegistrationEmailVerification(deps, registration, now);
              if (ownAddress && sent === 'rate_limited') return reply.code(429).send({ error: 'verification_rate_limited' });
              if (ownAddress && !sent) return reply.code(503).send({ error: registration.parentEmailVerifiedAt ? 'registration_follow_up_unavailable' : 'email_verification_unavailable' });
            } else {
              await sendDuplicateGuidance(deps, registration);
            }
          }
          return reply.code(202).send(NEUTRAL_ACKNOWLEDGEMENT);
        }
        return reply.code(404).send({ error: 'not_found' });
      }
      throw error;
    }
  });
}
