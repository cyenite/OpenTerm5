import { isBrokerSymbol } from '../../shared/feeds';
import { session, terminal } from './session';
import { Store } from './store';

// What a watchlist row shows beyond the live quote, all of it from the broker's own hourly bars:
// where today opened, today's range, and the last day of closes for the sparkline.
export interface WatchStat {
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly closes: readonly number[];
}

export const watchStats = new Store<{ bySymbol: Readonly<Record<string, WatchStat>> }>({ bySymbol: {} });

const refreshMs = 5 * 60_000;
const hours = 48;
const sparkBars = 24;
const daySeconds = 86_400;

function statOf(bars: readonly { time: number; open: number; high: number; low: number; close: number }[]): WatchStat | null {
  const last = bars[bars.length - 1];
  if (!last) return null;
  // Bar times are the broker's clock, so its own day decides what "today" is.
  const day = Math.floor(last.time / daySeconds);
  const today = bars.filter((bar) => Math.floor(bar.time / daySeconds) === day);
  return {
    open: today[0].open,
    high: Math.max(...today.map((bar) => bar.high)),
    low: Math.min(...today.map((bar) => bar.low)),
    closes: bars.slice(-sparkBars).map((bar) => bar.close),
  };
}

let isRunning = false;

async function refresh(): Promise<void> {
  const state = session.get();
  if (isRunning || !state.account || document.hidden) return;
  isRunning = true;
  try {
    for (const symbol of state.watchedSymbols) {
      if (!isBrokerSymbol(symbol) || !session.get().account) continue;
      try {
        const stat = statOf(await terminal.request('rates.get', { symbol, timeframe: 'H1', count: hours }));
        if (stat) watchStats.set((current) => ({ bySymbol: { ...current.bySymbol, [symbol]: stat } }));
      } catch {
        // A symbol the broker has no hourly bars for keeps its row without the extras.
      }
    }
  } finally {
    isRunning = false;
  }
}

// One round of small requests when the watched symbols or the account change, then every five
// minutes while the window is visible: slow enough to stay out of the way of charts and orders.
export function startWatchStats(): void {
  let watched = session.get().watchedSymbols;
  let login = session.get().account?.login;
  session.subscribe(() => {
    const state = session.get();
    if (state.watchedSymbols === watched && state.account?.login === login) return;
    if (state.account?.login !== login) watchStats.set({ bySymbol: {} });
    watched = state.watchedSymbols;
    login = state.account?.login;
    void refresh();
  });
  setInterval(() => void refresh(), refreshMs);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  void refresh();
}
