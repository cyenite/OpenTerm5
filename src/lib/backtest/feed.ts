import { archiveTimeframes } from '../../../shared/bar-archive';
import { timeframes, type Timeframe } from '../../../shared/protocol';
import { terminal } from '../session';
import { covers, type Series } from './series';

// The bars a backtest fills orders from. The bar archive comes first: it can hold years of a
// timeframe. Otherwise the broker serves its latest bars (MetaTrader about 20 000, cTrader and the
// exchanges 5 000), so M1 reaches back days or weeks and H1 months or years. A backtest uses the
// finest timeframe that reaches back to its clock, never coarser than the replay's step unless
// nothing finer reaches that far.

const MAX_BARS = 20_000;
const FIELDS = 6;

const fillTimeframes: readonly Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

const cache = new Map<string, Promise<Series>>();

const secondsOf = (timeframe: Timeframe) => timeframes.find((candidate) => candidate.label === timeframe)!.seconds;

async function fromArchive(symbol: string, timeframe: Timeframe): Promise<Series | null> {
  if (!(archiveTimeframes as readonly string[]).includes(timeframe)) return null;
  const status = await terminal.request('archive.status', {});
  if (!status.series?.some((item) => item.symbol === symbol && item.timeframe === timeframe && item.bars > 0)) return null;
  const { rows } = await terminal.request('archive.rows', { symbol, timeframe: timeframe as (typeof archiveTimeframes)[number] });
  const bars = Array.from({ length: rows.length / FIELDS }, (_, index) => {
    const at = index * FIELDS;
    return { time: rows[at] * 1000, open: rows[at + 1], high: rows[at + 2], low: rows[at + 3], close: rows[at + 4] };
  });
  return { interval: secondsOf(timeframe) * 1000, bars };
}

// Brokers cap a request differently and say so in the refusal ("between 1 and 5000"), so a refused
// count is asked again at the broker's own limit.
async function fromBroker(symbol: string, timeframe: Timeframe): Promise<Series> {
  const ask = (count: number) => terminal.request('rates.get', { symbol, timeframe, count });
  const bars = await ask(MAX_BARS).catch((error: Error) => {
    const limit = Number(/between 1 and (\d+)/.exec(error.message)?.[1]);
    if (!(limit > 0 && limit < MAX_BARS)) throw error;
    return ask(limit);
  });
  return {
    interval: secondsOf(timeframe) * 1000,
    bars: bars.map((bar) => ({ time: bar.time * 1000, open: bar.open, high: bar.high, low: bar.low, close: bar.close })).sort((left, right) => left.time - right.time),
  };
}

function load(symbol: string, timeframe: Timeframe): Promise<Series> {
  const key = `${symbol},${timeframe}`;
  let series = cache.get(key);
  if (!series) {
    // An archive that cannot be read is no reason to stop: the broker's bars serve instead.
    series = fromArchive(symbol, timeframe).catch(() => null).then((archived) => archived ?? fromBroker(symbol, timeframe));
    // A failed request is asked again next time rather than remembered.
    series.catch(() => cache.delete(key));
    cache.set(key, series);
  }
  return series;
}

// Another account is another broker's prices.
export function clearFeed(): void {
  cache.clear();
}

// The finest series of the symbol that covers `time`, among timeframes no longer than `stepSeconds`;
// the coarsest of them when none reaches that far back.
export async function feedSeries(symbol: string, time: number, stepSeconds: number): Promise<Series> {
  const candidates = fillTimeframes.filter((timeframe) => secondsOf(timeframe) <= Math.max(60, stepSeconds));
  let fallback: Series | null = null;
  let failure: unknown = null;
  for (const timeframe of candidates) {
    try {
      const series = await load(symbol, timeframe);
      if (covers(series, time)) return series;
      fallback = series.bars.length ? series : fallback;
    } catch (error) {
      failure = error;
    }
  }
  if (fallback) return fallback;
  throw failure instanceof Error ? failure : new Error(`${symbol} has no history to backtest on.`);
}

export function feedTimeframeOf(series: Series): Timeframe | undefined {
  return fillTimeframes.find((timeframe) => secondsOf(timeframe) * 1000 === series.interval);
}
