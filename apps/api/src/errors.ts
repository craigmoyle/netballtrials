export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';
}

/** Database errors can repeat query values, so only their kind is safe to log. Other messages are ours. */
export function safeErrorMessage(error: unknown, fallback = 'unknown_error'): string {
  if (!(error instanceof Error)) return fallback;
  if (!/^(PrismaClient|DriverAdapter)/.test(error.name)) return error.message;
  const { code } = error as { code?: string };
  const constraint = code ? /constraint "([^"]+)"/.exec(error.message)?.[1] : undefined;
  return [error.name, code, constraint].filter(Boolean).join(' ');
}
