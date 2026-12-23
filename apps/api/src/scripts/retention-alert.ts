import 'dotenv/config';
import { prisma } from '../db';
import { loadEnv } from '../env';
import { safeErrorMessage } from '../errors';
import { IntegrationSettings } from '../integrations/settings';
import { sendRetentionAlert } from '../retention/alert';

async function main(): Promise<void> {
  const env = loadEnv();
  const result = await sendRetentionAlert({
    env,
    settings: new IntegrationSettings(env),
    savedConnection: () => prisma.infisicalConnectionSettings.findUnique({
      where: { id: 'infisical' },
      select: { apiUrl: true, projectId: true, environment: true, secretPath: true },
    }),
  });
  console.log(result === 'sent'
    ? `retention alert: emailed ${env.MAIL_FROM}`
    : 'retention alert: email is simulated in this environment, so nothing was sent');
}

main()
  .catch((error: unknown) => {
    console.error(safeErrorMessage(error, 'Retention alert failed'));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
