import type { LedgerEntry } from '../../../shared/study';
import type { ServerClock } from '../server-clock';
import { isExpected, StudyEngine, type StudyJob } from './engine';

// The study's worker: tapes, structure, shapes, measurements and the test ledger live here, so a long
// question never holds up the charts. It runs one job at a time and asks the window for any bars it
// does not hold.

export type StudyRequest =
  | { readonly kind: 'run'; readonly id: number; readonly job: StudyJob; readonly clock: ServerClock }
  | { readonly kind: 'rows'; readonly id: number; readonly rows: readonly { readonly key: string; readonly rows: Float64Array }[] }
  | { readonly kind: 'ledger'; readonly entries: readonly LedgerEntry[] };

export type StudyReply =
  | { readonly kind: 'need'; readonly id: number; readonly keys: readonly string[] }
  | { readonly kind: 'done'; readonly id: number; readonly result: Record<string, unknown> }
  | { readonly kind: 'failed'; readonly id: number; readonly message: string; readonly isExpected: boolean };

interface WorkerScope {
  postMessage(message: StudyReply): void;
  onmessage: ((event: MessageEvent<StudyRequest>) => void) | null;
}

export function serveStudy(post: (reply: StudyReply) => void): (request: StudyRequest) => void {
  const engine = new StudyEngine();
  const queue: Extract<StudyRequest, { kind: 'run' }>[] = [];
  let waiting: Extract<StudyRequest, { kind: 'run' }> | null = null;
  const finish = (request: Extract<StudyRequest, { kind: 'run' }>, rows: ReadonlyMap<string, Float64Array>) => {
    try {
      post({ kind: 'done', id: request.id, result: engine.run(request.job, request.clock, rows) });
    } catch (error) {
      post({ kind: 'failed', id: request.id, message: (error as Error).message, isExpected: isExpected(error) });
    }
  };
  const next = () => {
    while (!waiting && queue.length) {
      const request = queue.shift()!;
      const keys = engine.missing(request.job);
      if (keys.length) {
        waiting = request;
        post({ kind: 'need', id: request.id, keys });
      } else finish(request, new Map());
    }
  };
  return (request) => {
    if (request.kind === 'ledger') {
      engine.load(request.entries);
      return;
    }
    if (request.kind === 'run') {
      queue.push(request);
      next();
      return;
    }
    if (!waiting || waiting.id !== request.id) return;
    const job = waiting;
    waiting = null;
    finish(job, new Map(request.rows.map((entry) => [entry.key, entry.rows] as const)));
    next();
  };
}

// Only in a worker: the tests import serveStudy without starting one.
if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined') {
  const scope = globalThis as unknown as WorkerScope;
  const handle = serveStudy((reply) => scope.postMessage(reply));
  scope.onmessage = (event) => handle(event.data);
}
