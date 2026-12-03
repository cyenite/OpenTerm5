import { MeridianChart, timeframeMs, type Bar } from '@meridian/charts';
import { feedSymbol } from '../../../shared/feeds';
import { chartProvider } from '../feed-provider';
import { symbolDigits } from '../feed-symbols';
import { toChartTimeframe, type ChartTimeframe } from '../mt5-timeframes';
import { replayInterval } from '../replay';
import { isReplayingChart, replay } from '../replay-session';
import { chartTheme, themeStore } from '../theme';
import type { ChartConfig } from '../workspace';
import { LOAD_TIMEOUT_MS, loadedEngine, wait, withTimeout } from './tool-support';

// A chart the user never sees, so an agent can look at another timeframe without changing theirs.
// When the user's chart is in a replay or backtest, this one replays to the same clock, so it holds
// no bar the user's chart does not.

const WIDTH = 1200;
const HEIGHT = 675;
// Bars kept before a requested start, so swings and the trend are known when the period opens.
const WARMUP = 100;
const MAX_BARS = 6000;
const HISTORY_TIMEOUT_MS = 2 * LOAD_TIMEOUT_MS;

export interface BarRequest {
  readonly count: number;
  // Read back to this chart time instead of count bars.
  readonly from?: number | null;
  // Another symbol than the chart's, on the same clock.
  readonly symbol?: string;
}

export async function withStudyChart<T>(chart: ChartConfig, timeframe: ChartTimeframe, depth: number, use: (engine: MeridianChart) => Promise<T> | T, from: number | null = null): Promise<T> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, { position: 'fixed', left: '-20000px', top: '0', width: `${WIDTH}px`, height: `${HEIGHT}px`, pointerEvents: 'none' });
  document.body.append(host);
  const engine = new MeridianChart(host, {
    symbol: chart.symbol,
    timeframe: toChartTimeframe(timeframe),
    provider: chartProvider,
    theme: chartTheme(chart.theme, themeStore.get().theme),
    title: `${feedSymbol(chart.symbol)} · ${timeframe}`,
    priceStyle: 'candles',
    isDrawingToolbarShown: false,
    digits: symbolDigits(chart.symbol),
    historyBars: depth,
  });
  try {
    await withTimeout(engine.ready(), LOAD_TIMEOUT_MS, `${chart.symbol} ${timeframe} bars are still loading; a broker chart needs a logged-in account.`);
    if (from !== null) await withTimeout(engine.loadHistoryTo(from, WARMUP), HISTORY_TIMEOUT_MS, `${chart.symbol} ${timeframe} history back to the start is still loading; ask for a shorter period.`);
    const session = replay.get().session;
    if (session?.time != null && isReplayingChart(session, chart.id)) {
      await withTimeout(engine.loadHistoryTo(session.time, depth), LOAD_TIMEOUT_MS, `${chart.symbol} ${timeframe} history up to the replay clock is still loading.`);
      const interval = replayInterval(session);
      engine.setReplay({ time: session.time, step: interval ? toChartTimeframe(interval) : null, isMarked: false });
      const started = Date.now();
      while (engine.isReplayLoading() && Date.now() - started < LOAD_TIMEOUT_MS) await wait(50);
    }
    return await use(engine);
  } finally {
    engine.destroy();
    host.remove();
  }
}

function trimmed(bars: readonly Bar[], request: BarRequest): readonly Bar[] {
  const from = request.from ?? null;
  if (from === null) return bars.slice(-request.count);
  const start = bars.findIndex((bar) => bar.time >= from);
  return bars.slice(Math.max(0, (start < 0 ? bars.length : start) - WARMUP)).slice(-MAX_BARS);
}

// Bars of a chart's symbol, or another symbol, on any timeframe: the chart's own when they match
// (topping up its history), otherwise a study chart's.
export async function barsOn(chart: ChartConfig, timeframe: ChartTimeframe, request: BarRequest): Promise<readonly Bar[]> {
  const config = request.symbol ? { ...chart, symbol: request.symbol } : chart;
  const from = request.from ?? null;
  if (timeframe !== chart.timeframe || config.symbol !== chart.symbol) return withStudyChart(config, timeframe, request.count, (engine) => trimmed(engine.bars(), request), from);
  const engine = await loadedEngine(chart);
  const bars = engine.bars();
  if (!engine.isReplaying() && bars.length) {
    const interval = timeframeMs(toChartTimeframe(timeframe));
    const start = from ?? bars[bars.length - 1].time - request.count * interval;
    if (bars[0].time > start) await withTimeout(engine.loadHistoryTo(start, from === null ? 0 : WARMUP), HISTORY_TIMEOUT_MS, `${chart.symbol} history is still loading; ask for a shorter period.`);
  }
  return trimmed(engine.bars(), request);
}
