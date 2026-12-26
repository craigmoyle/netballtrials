import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../env';
import { sendRetentionAlert } from '../../retention/alert';

const env = {
  APP_ENV: 'testing', MAIL_FROM: 'club@example.test', MAIL_REPLY_TO: 'club@example.test', WEB_ORIGIN: 'https://trials.example.test',
} as Env;
const gmail = { clientId: 'id', clientSecret: 'secret', refreshToken: 'token' };

function setup(mode: 'fake' | 'infisical') {
  const send = vi.fn().mockResolvedValue(undefined);
  const createMailer = vi.fn().mockReturnValue({ provider: 'gmail-api', send });
  const settings = { mode, configureConnection: vi.fn(), readCredentials: vi.fn().mockResolvedValue({ stripe: null, gmail: mode === 'fake' ? null : gmail }) };
  return { send, createMailer, settings };
}

describe('retention failure alert', () => {
  it('emails the sender address even when the database cannot be read', async () => {
    const { send, createMailer, settings } = setup('infisical');
    const savedConnection = vi.fn().mockRejectedValue(new Error('database is down'));

    await expect(sendRetentionAlert({ env, settings, savedConnection, createMailer })).resolves.toBe('sent');

    expect(createMailer).toHaveBeenCalledWith({ ...gmail, from: 'club@example.test', replyTo: 'club@example.test' });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      to: 'club@example.test',
      subject: '[TEST] Action needed: removing old records didn’t finish',
      text: expect.stringContaining('journalctl -u netball-trials-retention.service'),
    }));
  });

  it('uses the secret manager connection saved in Admin settings', async () => {
    const { createMailer, settings } = setup('infisical');
    const saved = { apiUrl: 'https://eu.infisical.com', projectId: 'p', environment: 'test', secretPath: '/' };

    await sendRetentionAlert({ env, settings, savedConnection: async () => saved, createMailer });

    expect(settings.configureConnection).toHaveBeenCalledWith(saved);
  });

  it('sends nothing where email is simulated', async () => {
    const { createMailer, settings } = setup('fake');

    await expect(sendRetentionAlert({ env, settings, savedConnection: async () => null, createMailer })).resolves.toBe('simulated');

    expect(createMailer).not.toHaveBeenCalled();
  });
});
