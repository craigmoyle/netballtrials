import type { Env } from './env';

export const DEFAULT_POLICY_URL = 'https://chisholmnetball.com/selection-policy/';

/** Where families' browsers reach the API. Hosted TEST serves it from the web origin. */
export function publicApiOrigin(env: Pick<Env, 'APP_ENV' | 'NODE_ENV' | 'WEB_ORIGIN' | 'API_PUBLIC_URL'>): string {
  const hostedTestMode = env.APP_ENV === 'testing' && env.NODE_ENV === 'production';
  return (hostedTestMode ? env.WEB_ORIGIN : env.API_PUBLIC_URL).replace(/\/$/, '');
}

export function policySnapshotUrl(baseUrl: string, eventId: string, version: number): string {
  return `${baseUrl.replace(/\/$/, '')}/api/public/events/${eventId}/policy-snapshots/${version}`;
}
