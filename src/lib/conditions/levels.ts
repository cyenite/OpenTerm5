import type { Bar } from '@meridian/charts';
import type { ExpressionFrame, Reader } from './expression';
import { tapePhases, type Tape, type TradingDay } from './model';
import { higher } from './structure-tape';

const ATR_DAYS = 14;

// Declaration order is the order they are named to the agent; d1 is the complete trading days.
export const frameTimeframes = [
  { key: 'm15', seconds: 900 },
  { key: 'h1', seconds: 3600 },
  { key: 'h4', seconds: 14400 },
  { key: 'd1', seconds: 86400 },
] as const;

export type FrameTimeframe = (typeof frameTimeframes)[number]['key'];

// Levels anchored to the session and to the day before, one column per name, one entry per bar.
export interface TapeLevels {
  // Volume-weighted average of the typical price (high + low + close) / 3 since the anchor.
  readonly vwap: Float64Array;
  readonly vwapSd: Float64Array;
  readonly vwapWeek: Float64Array;
  readonly vwapLondon: Float64Array;
  readonly vwapNewYork: Float64Array;
  // Saty ATR levels' anchors: the last complete day's (week's) close and Wilder's 14-period ATR to it.
  readonly satyAtr: Float64Array;
  readonly satyClose: Float64Array;
  readonly satyWeekAtr: Float64Array;
  readonly satyWeekClose: Float64Array;
}

const levelCache = new WeakMap<Tape, TapeLevels>();
const frameCache = new WeakMap<Tape, Map<FrameTimeframe, ExpressionFrame | null>>();

const filled = (length: number) => new Float64Array(length).fill(Number.NaN);
const readerOf = (values: ArrayLike<number>): Reader => (index) => (index >= 0 && index < values.length ? values[index] : Number.NaN);

function frameFrom(bars: readonly Bar[], latest: Int32Array): ExpressionFrame {
  const column = (pick: (bar: Bar) => number) => readerOf(bars.map(pick));
  return {
    values: {
      open: column((bar) => bar.open),
      high: column((bar) => bar.high),
      low: column((bar) => bar.low),
      close: column((bar) => bar.close),
      volume: column((bar) => bar.volume ?? 0),
      range: column((bar) => bar.high - bar.low),
    },
    latest: (index) => (index >= 0 && index < latest.length ? latest[index] : -1),
  };
}

// The complete trading days as daily bars, and for each tape bar the latest of them before its own day.
function dailyBars(tape: Tape): { bars: Bar[]; latest: Int32Array } {
  const complete = tape.days.filter((day) => day.isComplete);
  const volumeOf = (day: TradingDay) => {
    let volume = 0;
    for (let index = day.first; index <= day.last; index++) volume += tape.volume[index];
    return volume;
  };
  const bars = complete.map((day) => ({ time: day.day * 86400, open: day.open, high: day.high, low: day.low, close: day.close, volume: volumeOf(day) }));
  const before = new Int32Array(tape.days.length);
  let seen = -1;
  tape.days.forEach((day, position) => {
    before[position] = seen;
    if (day.isComplete) seen++;
  });
  return { bars, latest: Int32Array.from(tape.day, (position) => before[position]) };
}

// The weeks the tape's days fall in as weekly bars, and for each tape bar the latest week before its own.
function weeklyBars(tape: Tape): { bars: Bar[]; latest: Int32Array } {
  const bars: Bar[] = [];
  const weekOf = new Int32Array(tape.days.length);
  let week = Number.NaN;
  tape.days.forEach((day, position) => {
    if (day.week !== week) {
      week = day.week;
      bars.push({ time: day.day * 86400, open: day.open, high: day.high, low: day.low, close: day.close });
    } else {
      const last = bars[bars.length - 1];
      bars[bars.length - 1] = { ...last, high: Math.max(last.high, day.high), low: Math.min(last.low, day.low), close: day.close };
    }
    weekOf[position] = bars.length - 1;
  });
  return { bars, latest: Int32Array.from(tape.day, (position) => weekOf[position] - 1) };
}

// Wilder's average true range, as Pine's ta.atr: true ranges smoothed by 1/length, seeded with their simple average.
function wilderAtr(bars: readonly Bar[], length: number): Float64Array {
  const atr = filled(bars.length);
  let average = 0;
  bars.forEach((bar, index) => {
    const previous = bars[index - 1];
    const range = previous ? Math.max(bar.high - bar.low, Math.abs(bar.high - previous.close), Math.abs(bar.low - previous.close)) : bar.high - bar.low;
    if (index < length) {
      average += range / length;
      if (index === length - 1) atr[index] = average;
      return;
    }
    average = (average * (length - 1) + range) / length;
    atr[index] = average;
  });
  return atr;
}

export function frameOf(tape: Tape, key: FrameTimeframe): ExpressionFrame | null {
  const kept = frameCache.get(tape) ?? new Map<FrameTimeframe, ExpressionFrame | null>();
  frameCache.set(tape, kept);
  if (kept.has(key)) return kept.get(key)!;
  const seconds = frameTimeframes.find((timeframe) => timeframe.key === key)!.seconds;
  let frame: ExpressionFrame | null = null;
  if (key === 'd1') {
    const { bars, latest } = dailyBars(tape);
    frame = frameFrom(bars, latest);
  } else if (seconds > tape.period) {
    const { bars, mapping } = higher(tape, seconds);
    frame = frameFrom(bars, mapping);
  }
  kept.set(key, frame);
  return frame;
}

// A running volume-weighted average and spread, started again wherever `isAnchor` says, NaN where `isOn` does not hold.
function anchoredVwap(tape: Tape, isAnchor: (index: number) => boolean, isOn: (index: number) => boolean, spread?: Float64Array): Float64Array {
  const vwap = filled(tape.length);
  let weight = 0;
  let sum = 0;
  let squares = 0;
  let origin = 0;
  for (let index = 0; index < tape.length; index++) {
    if (isAnchor(index)) {
      weight = 0;
      sum = 0;
      squares = 0;
    }
    if (!isOn(index)) continue;
    const typical = (tape.high[index] + tape.low[index] + tape.close[index]) / 3;
    if (weight === 0) origin = typical;
    const volume = Math.max(tape.volume[index], 0);
    const shifted = typical - origin;
    weight += volume;
    sum += volume * shifted;
    squares += volume * shifted * shifted;
    if (weight === 0) continue;
    const mean = sum / weight;
    vwap[index] = origin + mean;
    if (spread) spread[index] = Math.sqrt(Math.max(0, squares / weight - mean * mean));
  }
  return vwap;
}

export function levelsOf(tape: Tape): TapeLevels {
  const kept = levelCache.get(tape);
  if (kept) return kept;
  const london = tapePhases.findIndex((phase) => phase.key === 'london');
  const newYork = tapePhases.findIndex((phase) => phase.key === 'newYork');
  const dayOf = (index: number): TradingDay => tape.days[tape.day[index]];
  const isNewDay = (index: number) => index === 0 || tape.day[index] !== tape.day[index - 1];
  const isNewWeek = (index: number) => index === 0 || dayOf(index).week !== dayOf(index - 1).week;
  const isEntering = (phase: number) => (index: number) => isNewDay(index) || (tape.phase[index] === phase && tape.phase[index - 1] !== phase);
  const vwapSd = filled(tape.length);
  const daily = dailyBars(tape);
  const weekly = weeklyBars(tape);
  const dailyAtr = wilderAtr(daily.bars, ATR_DAYS);
  const weeklyAtr = wilderAtr(weekly.bars, ATR_DAYS);
  const anchored = (source: { bars: readonly Bar[]; latest: Int32Array }, pick: (bar: Bar, position: number) => number) => {
    const column = filled(tape.length);
    for (let index = 0; index < tape.length; index++) {
      const position = source.latest[index];
      if (position >= 0) column[index] = pick(source.bars[position], position);
    }
    return column;
  };
  const levels: TapeLevels = {
    vwap: anchoredVwap(tape, isNewDay, () => true, vwapSd),
    vwapSd,
    vwapWeek: anchoredVwap(tape, isNewWeek, () => true),
    vwapLondon: anchoredVwap(tape, isEntering(london), (index) => tape.phase[index] >= london),
    vwapNewYork: anchoredVwap(tape, isEntering(newYork), (index) => tape.phase[index] >= newYork),
    satyAtr: anchored(daily, (_, position) => dailyAtr[position]),
    satyClose: anchored(daily, (bar) => bar.close),
    satyWeekAtr: anchored(weekly, (_, position) => weeklyAtr[position]),
    satyWeekClose: anchored(weekly, (bar) => bar.close),
  };
  levelCache.set(tape, levels);
  return levels;
}
