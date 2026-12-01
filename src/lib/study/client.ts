import type { ServerClock } from '../server-clock';
import type { LedgerEntry } from '../../../shared/study';
import type { SeriesRef, StudyJob } from './engine';
import type { StudyReply, StudyRequest } from './study.worker';

// The window's end of the study worker: posts jobs, answers the worker's requests for bars, and turns
// replies back into results. The transport is a Worker in the app and a direct call in the tests.

export interface StudyTransport {
  post(request: StudyRequest, transfer: Transferable[]): void;
  listen(listener: (reply: StudyReply) => void, onCrash: (message: string) => void): void;
}

interface Pending {
  readonly job: StudyJob;
  readonly resolve: (result: Record<string, unknown>) => void;
  readonly reject: (error: Error) => void;
}

// Every series a job names, so the worker's request for bars by key can be answered.
function refsOf(job: StudyJob): SeriesRef[] {
  switch (job.kind) {
    case 'profile':
    case 'shapes': return [job.base];
    case 'measure':
    case 'modifiers': return [job.base, ...job.peers, ...job.pairs];
    case 'relations': return [job.base, ...job.others, ...job.pairs];
    case 'mine': return [job.base, ...job.peers, ...job.pairs];
    case 'pool': return job.items.map((item) => item.base);
    case 'screenPlan': return [job.base, ...job.others];
    case 'screenDay': return [job.base, ...job.peers];
    case 'exam': return [job.base, ...job.peers, ...job.pairs];
    case 'examPlan': return [job.base, ...job.others];
    case 'examDay': return [job.base, ...job.peers, ...job.named, ...job.pairs];
    case 'bookNow': return [job.base, ...job.named, ...job.pairs];
  }
}

export class StudyClient {
  private nextId = 0;
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly transport: StudyTransport, private readonly rowsOf: (ref: SeriesRef) => Promise<Float64Array>) {
    transport.listen((reply) => { void this.receive(reply); }, (message) => {
      for (const { reject } of this.pending.values()) reject(new Error(`The study worker stopped: ${message}`));
      this.pending.clear();
    });
  }

  // Tests from earlier runs, sent before the next job; the worker handles messages in order.
  load(entries: readonly LedgerEntry[]): void {
    this.transport.post({ kind: 'ledger', entries }, []);
  }

  run(job: StudyJob, clock: ServerClock): Promise<Record<string, unknown>> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { job, resolve, reject });
      this.transport.post({ kind: 'run', id, job, clock }, []);
    });
  }

  private async receive(reply: StudyReply): Promise<void> {
    const pending = this.pending.get(reply.id);
    if (!pending) return;
    if (reply.kind === 'need') {
      try {
        const refs = refsOf(pending.job);
        const rows = await Promise.all(reply.keys.map(async (key) => ({ key, rows: await this.rowsOf(refs.find((ref) => ref.key === key)!) })));
        // The bars move to the worker rather than being copied; the window keeps none of them.
        this.transport.post({ kind: 'rows', id: reply.id, rows }, rows.map((entry) => entry.rows.buffer));
      } catch (error) {
        this.pending.delete(reply.id);
        pending.reject(error as Error);
        // The worker is still waiting for these rows; an empty answer lets it fail the job and go on.
        this.transport.post({ kind: 'rows', id: reply.id, rows: [] }, []);
      }
      return;
    }
    this.pending.delete(reply.id);
    if (reply.kind === 'done') pending.resolve(reply.result);
    else pending.reject(reply.isExpected ? Object.assign(new Error(reply.message), { isExpected: true }) : new Error(reply.message));
  }
}
