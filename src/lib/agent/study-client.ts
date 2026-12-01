import type { LedgerEntry } from '../../../shared/study';
import { terminal } from '../session';
import { StudyClient, type StudyTransport } from '../study/client';
import type { StudyJob } from '../study/engine';
import type { StudyReply } from '../study/study.worker';
import { cachedBrokerClock, fail } from './tool-support';

function workerTransport(): StudyTransport {
  const worker = new Worker(new URL('../study/study.worker.ts', import.meta.url), { type: 'module', name: 'study' });
  return {
    post: (request, transfer) => worker.postMessage(request, transfer),
    listen: (listener, onCrash) => {
      worker.onmessage = (event: MessageEvent<StudyReply>) => listener(event.data);
      worker.onerror = (event) => onCrash(event.message);
    },
  };
}

let client: StudyClient | null = null;
// Servers whose saved ledger the worker has been given; a job's series keys start with their server.
const loadedLedgers = new Set<string>();

const serverOf = (job: StudyJob) => (job.kind === 'pool' ? job.items[0]?.base.key : job.base.key)?.split('|')[0] ?? '';

// Runs a study job in the worker with the broker's clock; a refusal comes back as the agent's tool
// error. The tests a job records are kept on disk, so q stays honest across restarts.
export async function runStudy(job: StudyJob): Promise<Record<string, unknown>> {
  const clock = await cachedBrokerClock();
  if (!clock.weeks.length) fail('The broker\'s clock could not be read from its history yet (the symbol list may still be loading), and sessions would be an hour out for half the year. Try again in a minute.');
  client ??= new StudyClient(workerTransport(), async (ref) => (await terminal.request(ref.isLive ? 'archive.live' : 'archive.rows', { symbol: ref.symbol, timeframe: ref.timeframe })).rows);
  const server = serverOf(job);
  if (!loadedLedgers.has(server)) {
    client.load(await terminal.request('study.ledger', {}));
    loadedLedgers.add(server);
  }
  let result: Record<string, unknown>;
  try {
    result = await client.run(job, clock);
  } catch (error) {
    if ((error as { isExpected?: boolean }).isExpected) fail((error as Error).message);
    throw error;
  }
  const { recorded, ...rest } = result;
  if (Array.isArray(recorded) && recorded.length) await terminal.request('study.record', { entries: recorded as LedgerEntry[] });
  return rest;
}
