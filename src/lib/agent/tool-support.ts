import type { MeridianChart } from '@meridian/charts';
import { isBrokerSymbol } from '../../../shared/feeds';
import { brokerClock } from '../broker-clock';
import { chartInstance } from '../chart-instances';
import { chartToUtc } from '../market-sessions';
import { isChartTimeframe, parseTimeframe, type ChartTimeframe } from '../mt5-timeframes';
import type { ServerClock } from '../server-clock';
import { activeChart, workspace, type ChartConfig } from '../workspace';

// What every agent tool executor shares: argument reading, chart lookup and the error that goes
// back to the agent as a sentence.

export const LOAD_TIMEOUT_MS = 15_000;

export type Args = Readonly<Record<string, unknown>>;

export class ToolError extends Error {}

export function fail(message: string): never {
  throw new ToolError(message);
}

export function chartFor(args: Args): ChartConfig {
  const state = workspace.get();
  if (args.chartId === undefined) return activeChart(state) ?? fail('No chart is open.');
  return state.charts.find((chart) => chart.id === args.chartId) ?? fail(`There is no chart ${String(args.chartId)}; chart_state lists them.`);
}

export function engineFor(chart: ChartConfig): MeridianChart {
  return chartInstance(chart.id) ?? fail(`Chart ${chart.id} (${chart.symbol}) is not on screen; open its layout first.`);
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ToolError(message)), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

export async function loadedEngine(chart: ChartConfig): Promise<MeridianChart> {
  const engine = engineFor(chart);
  await withTimeout(engine.ready(), LOAD_TIMEOUT_MS, `${chart.symbol} ${chart.timeframe} bars are still loading; a broker chart needs a logged-in account.`);
  return engine;
}

export function chartSummary(chart: ChartConfig) {
  return { id: chart.id, symbol: chart.symbol, timeframe: chart.timeframe };
}

export const integerArg = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
export const numberArg = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

// A timeframe in MetaTrader ("H4") or TradingView ("4h") form; null when none was given.
export function timeframeArg(value: unknown): ChartTimeframe | null {
  if (value === undefined) return null;
  const text = typeof value === 'string' ? value : fail('timeframe must be text, such as "H4".');
  return parseTimeframe(text) ?? (isChartTimeframe(text) ? text : fail(`"${text}" is not a timeframe the terminal offers.`));
}

const CLOCK_TTL_MS = 3_600_000;

let clockCache: { clock: ServerClock; time: number } | null = null;

// Broker bars carry the broker's clock; reading it costs a history request, so it is kept an hour.
// A clock read before the symbols load has no history behind it (only the server's offset now, an
// hour out for half the year), so it is used once and read again next time instead of kept.
export async function cachedBrokerClock(): Promise<ServerClock> {
  if (clockCache && Date.now() - clockCache.time <= CLOCK_TTL_MS) return clockCache.clock;
  const { clock } = await brokerClock();
  clockCache = clock.weeks.length ? { clock, time: Date.now() } : null;
  return clock;
}

// Takes and returns chart times (epoch ms).
export async function chartClock(symbol: string): Promise<(time: number) => number> {
  if (!isBrokerSymbol(symbol)) return (time) => time;
  const clock = await cachedBrokerClock();
  return (time) => chartToUtc(clock, time);
}

