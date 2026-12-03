import type { Bar } from '@meridian/charts';
import { findLevels } from './analytics';
import { atrSeries, readStructure, type StructureReading } from './structure';

// A whole-chart reading for an agent to judge, the things a technical trader takes in at a glance:
// structure (see structure.ts), the last few candles, volatility, whether price is ranging, the
// levels that matter around price and what volume says. Facts and measures only; the judgement is
// the agent's.

export const candlePatterns = ['doji', 'marubozu', 'bullish pin', 'bearish pin', 'bullish engulfing', 'bearish engulfing', 'inside bar', 'outside bar', 'wide range'] as const;

export type CandlePattern = (typeof candlePatterns)[number];

export interface CandleRead {
  readonly time: number;
  readonly shape: 'bullish' | 'bearish' | 'doji';
  readonly sizeAtr: number;
  readonly bodyShare: number;
  readonly upperWick: number;
  readonly lowerWick: number;
  readonly patterns: readonly CandlePattern[];
}

export interface VolatilityRead {
  readonly state: 'compressed' | 'normal' | 'expanding';
  readonly atr: number;
  // Where the current ATR ranks among the ATRs of the bars read, 0 the quietest and 1 the wildest.
  readonly atrRank: number;
  readonly recentRangeAtr: number;
}

export interface Consolidation {
  readonly bars: number;
  readonly high: number;
  readonly low: number;
  readonly heightAtr: number;
}

export type KeyLevelKind = 'previous day high' | 'previous day low' | 'previous week high' | 'previous week low' | 'round number' | 'support' | 'resistance';

export interface KeyLevel {
  readonly kind: KeyLevelKind;
  readonly price: number;
  readonly distanceAtr: number;
  readonly touches?: number;
}

export interface VolumeRead {
  // The last 5 bars' mean volume against the last 50's.
  readonly relative: number;
  // Volume on rising bars over volume on falling ones, over the last 20.
  readonly upDownRatio: number;
}

export interface ChartReading {
  readonly structure: StructureReading;
  readonly candles: readonly CandleRead[];
  readonly volatility: VolatilityRead;
  readonly consolidation: Consolidation | null;
  readonly levels: readonly KeyLevel[];
  readonly volume: VolumeRead | null;
}

const DAY = 86_400_000;
const WEEK = 7 * DAY;
// 1970-01-01 was a Thursday; weeks here start on Monday, as the chart's own clock has them.
const MONDAY_OFFSET = 4 * DAY;
const CANDLES = 5;
const RANGE_ATR = 2.5;
const MIN_RANGE_BARS = 12;
const RECENT_BARS = 20;
const LEVELS_PER_SIDE = 3;
const MAX_RATIO = 99;

export function readCandle(bar: Bar, previous: Bar | null, atr: number): CandleRead {
  const range = bar.high - bar.low;
  const body = Math.abs(bar.close - bar.open);
  const share = (value: number) => (range > 0 ? value / range : 0);
  const upper = bar.high - Math.max(bar.open, bar.close);
  const lower = Math.min(bar.open, bar.close) - bar.low;
  const bodyShare = share(body);
  const shape = bodyShare <= 0.1 ? 'doji' : bar.close > bar.open ? 'bullish' : 'bearish';
  const patterns: CandlePattern[] = [];
  if (shape === 'doji') patterns.push('doji');
  if (bodyShare >= 0.85) patterns.push('marubozu');
  if (lower >= 2 * body && share(lower) >= 0.55) patterns.push('bullish pin');
  if (upper >= 2 * body && share(upper) >= 0.55) patterns.push('bearish pin');
  if (previous) {
    const previousTop = Math.max(previous.open, previous.close);
    const previousBottom = Math.min(previous.open, previous.close);
    const isEngulfing = Math.max(bar.open, bar.close) >= previousTop && Math.min(bar.open, bar.close) <= previousBottom && body > previousTop - previousBottom;
    if (isEngulfing && shape === 'bullish' && previous.close < previous.open) patterns.push('bullish engulfing');
    if (isEngulfing && shape === 'bearish' && previous.close > previous.open) patterns.push('bearish engulfing');
    if (bar.high <= previous.high && bar.low >= previous.low) patterns.push('inside bar');
    if (bar.high > previous.high && bar.low < previous.low) patterns.push('outside bar');
  }
  if (range >= 1.8 * atr) patterns.push('wide range');
  return { time: bar.time, shape, sizeAtr: range / atr, bodyShare, upperWick: share(upper), lowerWick: share(lower), patterns };
}

export function readVolatility(bars: readonly Bar[], atrs: readonly number[]): VolatilityRead {
  const atr = atrs[atrs.length - 1];
  const atrRank = atrs.filter((value) => value < atr).length / Math.max(1, atrs.length - 1);
  const recent = bars.slice(-RECENT_BARS);
  const recentRangeAtr = (Math.max(...recent.map((bar) => bar.high)) - Math.min(...recent.map((bar) => bar.low))) / atr;
  return { state: atrRank < 0.25 ? 'compressed' : atrRank > 0.75 ? 'expanding' : 'normal', atr, atrRank, recentRangeAtr };
}

// The run of latest bars that fits in a band a few ATRs tall: price going sideways.
export function readConsolidation(bars: readonly Bar[], atr: number): Consolidation | null {
  let high = -Infinity;
  let low = Infinity;
  let count = 0;
  for (let index = bars.length - 1; index >= 0; index--) {
    const nextHigh = Math.max(high, bars[index].high);
    const nextLow = Math.min(low, bars[index].low);
    if (nextHigh - nextLow > RANGE_ATR * atr) break;
    high = nextHigh;
    low = nextLow;
    count++;
  }
  return count >= MIN_RANGE_BARS ? { bars: count, high, low, heightAtr: (high - low) / atr } : null;
}

function periodExtremes(bars: readonly Bar[], periodOf: (time: number) => number) {
  const last = bars[bars.length - 1];
  const current = periodOf(last.time);
  let previous: number | null = null;
  let high = -Infinity;
  let low = Infinity;
  for (let index = bars.length - 1; index >= 0; index--) {
    const period = periodOf(bars[index].time);
    if (period === current) continue;
    if (previous === null) previous = period;
    if (period !== previous) break;
    high = Math.max(high, bars[index].high);
    low = Math.min(low, bars[index].low);
  }
  return previous === null ? null : { high, low };
}

// Whole and half steps of a size that suits the market's volatility: 1.0800 and 1.0850 for an
// intraday EURUSD, 2600 and 2650 for gold.
export function roundNumbers(close: number, atr: number): { above: number; below: number } {
  const step = 10 ** Math.floor(Math.log10(atr * 10)) / 2;
  const below = Math.floor(close / step) * step;
  const above = below + step;
  const tidy = (value: number) => Number(value.toFixed(10));
  return { above: tidy(above), below: tidy(below === close ? below - step : below) };
}

export function keyLevels(bars: readonly Bar[], atr: number, interval: number): KeyLevel[] {
  const close = bars[bars.length - 1].close;
  const level = (kind: KeyLevelKind, price: number, touches?: number): KeyLevel => ({ kind, price, distanceAtr: (price - close) / atr, ...(touches === undefined ? {} : { touches }) });
  const levels: KeyLevel[] = [];
  const day = interval < DAY ? periodExtremes(bars, (time) => Math.floor(time / DAY)) : null;
  const week = interval < WEEK ? periodExtremes(bars, (time) => Math.floor((time - MONDAY_OFFSET) / WEEK)) : null;
  if (day) levels.push(level('previous day high', day.high), level('previous day low', day.low));
  if (week) levels.push(level('previous week high', week.high), level('previous week low', week.low));
  const round = roundNumbers(close, atr);
  levels.push(level('round number', round.above), level('round number', round.below));
  for (const found of findLevels(bars, { limit: 12 })) levels.push(level(found.price >= close ? 'resistance' : 'support', found.price, found.touches));
  const side = (isAbove: boolean) => levels.filter((candidate) => (candidate.price >= close) === isAbove).sort((first, second) => Math.abs(first.distanceAtr) - Math.abs(second.distanceAtr));
  const pick = (candidates: KeyLevel[]) => {
    const kept = candidates.filter((candidate) => candidate.kind !== 'support' && candidate.kind !== 'resistance');
    const clusters = candidates.filter((candidate) => candidate.kind === 'support' || candidate.kind === 'resistance').slice(0, LEVELS_PER_SIDE);
    return [...kept, ...clusters].sort((first, second) => Math.abs(first.distanceAtr) - Math.abs(second.distanceAtr));
  };
  return [...pick(side(true)).reverse(), ...pick(side(false))];
}

export function readVolume(bars: readonly Bar[]): VolumeRead | null {
  const volumes = bars.slice(-50).map((bar) => bar.volume ?? 0);
  if (volumes.length < 20 || volumes.filter((volume) => volume > 0).length < volumes.length * 0.8) return null;
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const recent = bars.slice(-RECENT_BARS);
  const rising = recent.filter((bar) => bar.close > bar.open).reduce((sum, bar) => sum + (bar.volume ?? 0), 0);
  const falling = recent.filter((bar) => bar.close < bar.open).reduce((sum, bar) => sum + (bar.volume ?? 0), 0);
  return { relative: mean(volumes.slice(-5)) / Math.max(Number.EPSILON, mean(volumes)), upDownRatio: falling > 0 ? rising / falling : rising > 0 ? MAX_RATIO : 1 };
}

// With since, structure lists every event from that time on (see readStructure); the rest still
// describes the chart as it stands now.
export function readChart(bars: readonly Bar[], interval: number, since: number | null = null): ChartReading | null {
  const structure = readStructure(bars, since);
  if (!structure) return null;
  const atrs = atrSeries(bars);
  const atr = structure.atr;
  const candles = bars.slice(-CANDLES).map((bar, offset, recent) => readCandle(bar, recent[offset - 1] ?? bars[bars.length - CANDLES - 1] ?? null, atr));
  return {
    structure,
    candles,
    volatility: readVolatility(bars, atrs),
    consolidation: readConsolidation(bars, atr),
    levels: keyLevels(bars, atr, interval),
    volume: readVolume(bars),
  };
}
