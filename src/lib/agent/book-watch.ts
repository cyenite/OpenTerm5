import { archivePeriod } from '../../../shared/bar-archive';
import { log, session, terminal } from '../session';
import { Store } from '../store';
import { ArmingTracker } from '../study/watch';
import { bookNow } from './book-now-tool';

// Watched books are read on each newly closed bar while the app runs. A setup that arms raises a notice
// in the window, a journal line, and a "Study setups arming" notification to the targets that want it.

const CHECK_MS = 30_000;
// Read a bar this long after it should have closed, so the broker has it.
const SETTLE_SECONDS = 15;

export interface SetupArming {
  readonly time: number;
  readonly market: string;
  readonly setup: string;
  readonly detail: string;
}

export const setupArmings = new Store<{ armings: readonly SetupArming[] }>({ armings: [] });

const tracker = new ArmingTracker();
const readBars = new Map<string, number>();
let isChecking = false;
let lastError = '';

interface NowSetup {
  readonly name: string;
  readonly isArmed: boolean;
  readonly today: string;
  readonly levels?: string;
  readonly evidence: string;
}

async function check(): Promise<void> {
  if (isChecking || !session.get().account) return;
  isChecking = true;
  try {
    for (const market of await terminal.request('study.markets', {})) {
      if (!market.isWatched || !market.setups) continue;
      const name = `${market.symbol} ${market.timeframe}`;
      const bar = Math.floor((Date.now() / 1000 - SETTLE_SECONDS) / archivePeriod(market.timeframe));
      if (readBars.get(name) === bar) continue;
      readBars.set(name, bar);
      const now = await bookNow(market.symbol, market.timeframe, false);
      const setups = now.setups as NowSetup[];
      for (const fresh of tracker.newlyArmed(name, now.day as number, setups.filter((setup) => setup.isArmed).map((setup) => setup.name))) {
        const setup = setups.find((candidate) => candidate.name === fresh)!;
        const detail = `${setup.today.replace(/^armed at /, 'At ')} New York${setup.levels ? `; ${setup.levels}` : ''}. ${setup.evidence[0].toUpperCase()}${setup.evidence.slice(1)}.`;
        log(`${name}: ${fresh} ${detail}`, 'Study');
        setupArmings.set({ armings: [...setupArmings.get().armings.slice(-19), { time: Date.now(), market: name, setup: fresh, detail }] });
        void terminal.request('study.notify', { title: `${name}: ${fresh} armed`, message: detail }).catch(() => undefined);
      }
    }
    lastError = '';
  } catch (error) {
    // A read that fails (signed out, the connection down) is tried again at the next bar, and said once.
    const message = (error as Error).message;
    if (message !== lastError) log(`Watching books: ${message}`, 'Study');
    lastError = message;
  } finally {
    isChecking = false;
  }
}

export function startBookWatch(): void {
  setInterval(() => void check(), CHECK_MS);
}
