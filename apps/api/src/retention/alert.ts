import type { Env } from '../env';
import type { InfisicalConnectionSettings } from '../integrations/infisical';
import type { IntegrationSettings } from '../integrations/settings';
import { createGmailMailer } from '../mail/gmail-mailer';
import { createTestingMailer } from '../mail/testing-mailer';

type AlertDeps = {
  env: Env;
  settings: Pick<IntegrationSettings, 'mode' | 'readCredentials' | 'configureConnection'>;
  savedConnection: () => Promise<InfisicalConnectionSettings | null>;
  createMailer?: typeof createGmailMailer;
};

/**
 * Tells the club mailbox that retention failed. It goes straight to Gmail rather than through the app's
 * mailer, which needs the database and, on hosted TEST, holds non-Admin mail in a test outbox.
 */
export async function sendRetentionAlert({ env, settings, savedConnection, createMailer = createGmailMailer }: AlertDeps): Promise<'sent' | 'simulated'> {
  if (settings.mode === 'fake') return 'simulated';
  if (settings.mode === 'infisical') {
    // A database outage may be why retention failed, so fall back to the deployment's own connection.
    const saved = await savedConnection().catch(() => null);
    if (saved) settings.configureConnection(saved);
  }
  const { gmail } = await settings.readCredentials();
  if (!gmail) throw new Error('No Gmail credentials for the retention alert.');
  const gmailMailer = createMailer({ ...gmail, from: env.MAIL_FROM, replyTo: env.MAIL_REPLY_TO });
  const mailer = env.APP_ENV === 'testing' ? createTestingMailer(gmailMailer) : gmailMailer;
  await mailer.send({
    to: env.MAIL_FROM,
    subject: 'Action needed: data retention did not finish',
    text: [
      `The daily job that removes or anonymises old registrations on ${env.WEB_ORIGIN} did not finish cleanly. Some personal data may be kept longer than the Privacy notice says.`,
      'Please pass this to whoever runs the server. To see what happened:',
      'sudo journalctl -u netball-trials-retention.service -n 50',
      'To run it again:',
      'sudo systemctl start netball-trials-retention.service',
      'It also runs again overnight, and you will get this email again if it still fails.',
    ].join('\n\n'),
  });
  return 'sent';
}
