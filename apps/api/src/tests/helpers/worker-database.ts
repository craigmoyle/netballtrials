/** Test files run in parallel, so each worker resets a database of its own. */
export const TEST_WORKERS = 4;

export function workerDatabaseUrl(base: string, worker: number | string): string {
  const url = new URL(base);
  url.pathname = url.pathname.replace(/(_w\d+)?_test$/, `_w${worker}_test`);
  return url.toString();
}
