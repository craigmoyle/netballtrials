import { Worker } from 'node:worker_threads';
import type { PlannerInput, PlannerResult, PlanSlot } from './types';

type GenerationJob = { input: PlannerInput; seed: number } & (
  | { fromRound?: never; frozenSlots?: never; minimumTotalRounds?: never }
  | { fromRound: number; frozenSlots: PlanSlot[]; minimumTotalRounds: number }
);
type WorkerReply = { type: 'ready' } | { type: 'result'; result: PlannerResult };

const DEADLINE_MS = 30_000;
let worker: Worker | null = null;
let ready = false;
let readyPromise: Promise<void> | null = null;
let running = false;
let active: { resolve: (result: PlannerResult) => void; reject: (error: Error) => void; timer: NodeJS.Timeout } | null = null;

function discardWorker(current?: Worker | null): void {
  if (current && worker !== current) return;
  worker = null;
  ready = false;
  readyPromise = null;
}

function ensureWorker(): Promise<void> {
  if (ready) return Promise.resolve();
  if (readyPromise) return readyPromise;
  const current = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    (async () => {
      const { moduleUrl } = workerData;
      // The deployed API is bundled to JavaScript; everything else runs the TypeScript source.
      const generator = moduleUrl.endsWith('.ts')
        ? await (await import('tsx/esm/api')).tsImport(moduleUrl, moduleUrl)
        : await import(moduleUrl);
      parentPort.postMessage({ type: 'ready' });
      parentPort.on('message', (job) => {
        parentPort.postMessage({
          type: 'result',
          result: job.fromRound === undefined
            ? generator.generatePlan(job.input, job.seed)
            : generator.generatePlanFromPrefix(job.input, job.seed, job.frozenSlots, job.fromRound, job.minimumTotalRounds),
        });
      });
    })().catch((error) => { throw error; });
  `, {
    eval: true,
    execArgv: [],
    workerData: { moduleUrl: new URL(import.meta.url.endsWith('.ts') ? './generate.ts' : './generate.js', import.meta.url).href },
    resourceLimits: { maxOldGenerationSizeMb: 256 },
  });
  current.unref();
  worker = current;
  readyPromise = new Promise<void>((resolve, reject) => {
    const fail = (error: Error) => {
      discardWorker(current);
      reject(error);
      const pending = active;
      if (pending) {
        active = null;
        running = false;
        clearTimeout(pending.timer);
        pending.reject(error);
        ensureWorker().catch(() => undefined);
      }
    };
    current.on('message', (message: WorkerReply) => {
      if (message.type === 'ready') {
        ready = true;
        current.ref();
        resolve();
        current.unref();
        return;
      }
      const pending = active;
      if (!pending) return;
      active = null;
      running = false;
      clearTimeout(pending.timer);
      current.unref();
      pending.resolve(message.result);
    });
    current.once('error', fail);
    current.once('exit', (code) => {
      if (worker === current && active) fail(new Error(`Planner worker exited without a result (code ${code})`));
      else if (worker === current) discardWorker(current);
    });
  });
  return readyPromise;
}

// Warm the expensive TypeScript worker loader while the API is starting or while
// benchmarks perform their fast synchronous cases. The first job reuses it.
void ensureWorker().catch(() => undefined);

export function warmPlannerWorker(): Promise<void> {
  return ensureWorker();
}

export async function runGeneration(job: GenerationJob): Promise<PlannerResult> {
  if (running) return { ok: false, gaps: [{ code: 'no_solution', message: 'The planner is busy. Try again once the current draft is done.' }] };
  running = true;
  return new Promise<PlannerResult>((resolve, reject) => {
    const timer = setTimeout(async () => {
      if (!active) return;
      const timedOut = active;
      active = null;
      running = false;
      const current = worker;
      discardWorker(current);
      if (current) await current.terminate();
      timedOut.resolve({ ok: false, gaps: [{ code: 'no_solution', message: 'Planning took more than 30 seconds. No draft was saved. Shorten the playing window or change the roster, then try again.' }] });
      ensureWorker().catch(() => undefined);
    }, DEADLINE_MS);
    active = { resolve, reject, timer };
    void ensureWorker().then(() => {
      if (!active || active.timer !== timer || !worker) return;
      worker.ref();
      worker.postMessage(job);
    }).catch((error) => {
      if (!active || active.timer !== timer) return;
      active = null;
      running = false;
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
      ensureWorker().catch(() => undefined);
    });
  });
}
