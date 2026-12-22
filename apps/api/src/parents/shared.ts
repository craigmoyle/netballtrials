import { createHash } from 'node:crypto';
import type { ParentAccessTokenPurpose, Prisma } from '@prisma/client';
import type { AppDeps } from '../app';
import { normalizeEmail } from '../auth/service';
import { generateToken, hashToken, LOGIN_TOKEN_TTL_MINUTES } from '../auth/tokens';

export const PARENT_SESSION_TTL_HOURS = 12;
export const INCOMPLETE_REGISTRATION_RETENTION_DAYS = 30;
export const PARENT_EMAIL_LIMIT = 3;
export const PARENT_EMAIL_WINDOW_MS = LOGIN_TOKEN_TTL_MINUTES * 60_000;
export class ParentAccessError extends Error {
  constructor(readonly code: 'not_found' | 'registration_locked' | 'duplicate_player' | 'email_change_conflict' | 'checkout_unavailable' | 'checkout_in_progress' | 'invalid_positions' | 'email_change_busy' | 'email_rate_limited') {
    super(code);
    this.name = 'ParentAccessError';
  }
}

// Lock normalised addresses in the same order before taking any event locks.
export async function lockParentEmails(tx: Prisma.TransactionClient, ...emails: string[]): Promise<void> {
  for (const email of emails.sort()) {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(0, hashtext(${email}))) AS lock`;
  }
}

export function parentEmailRateKey(email: string): string {
  return createHash('sha256').update(`parent-login-email\0${email}`).digest('hex');
}

export async function sendParentToken(
  deps: AppDeps,
  email: string,
  purpose: ParentAccessTokenPurpose,
  now: Date,
  registrationId?: string,
  newEmail?: string,
): Promise<void> {
  const token = generateToken();
  await deps.prisma.parentAccessToken.create({
    data: {
      email: normalizeEmail(email),
      purpose,
      registrationId,
      newEmail: newEmail ? normalizeEmail(newEmail) : null,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + LOGIN_TOKEN_TTL_MINUTES * 60_000),
      createdAt: now,
    },
  });

  const registrationEmailChange = purpose === 'REGISTRATION_EMAIL_CHANGE';
  const emailChange = purpose === 'EMAIL_CHANGE';
  const signIn = purpose === 'SIGN_IN';
  const action = emailChange ? 'email-change' : registrationEmailChange ? 'registration-email-change' : signIn ? 'sign-in' : null;
  const link = `${deps.env.WEB_ORIGIN}/manage-registration/verify#token=${token}${action ? `&action=${action}` : ''}`;
  const changesEmail = emailChange || registrationEmailChange;
  await deps.mailer.send({
    to: changesEmail && newEmail ? normalizeEmail(newEmail) : normalizeEmail(email),
    subject: emailChange ? 'Confirm your new Netball Trials email'
      : registrationEmailChange ? 'Confirm your Netball Trials email'
        : signIn ? 'Sign in to manage your Netball Trials registrations' : 'Confirm your Netball Trials email',
    text: emailChange
      ? `Confirm this email to update the address used for your Netball Trials registrations: ${link}\n\nYour existing email address must also be signed in to complete this change. This link expires in ${LOGIN_TOKEN_TTL_MINUTES} minutes. If you did not request this, ignore this email.`
      : registrationEmailChange
        ? `Confirm this email address to continue managing your Netball Trials registration: ${link}\n\nThis one-time link expires in ${LOGIN_TOKEN_TTL_MINUTES} minutes. If you did not ask the club to correct your email, contact the club.`
        : signIn
          ? `Use this one-time link to manage registrations associated with this email: ${link}\n\nThis link expires in ${LOGIN_TOKEN_TTL_MINUTES} minutes. If you did not request this, ignore this email.`
          : `Confirm your email to continue your Netball Trials registration or sign in to manage registrations: ${link}\n\nYour registration is not complete until this email is verified and payment is confirmed. This link expires in ${LOGIN_TOKEN_TTL_MINUTES} minutes. If you did not request this, ignore this email.`,
  });
}
