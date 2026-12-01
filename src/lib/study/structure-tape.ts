import type { Bar } from '@meridian/charts';
import { structureDegrees, structureFlags, traceGaps, traceStructure, type StructureTrace } from '../agent/structure';
import type { ExpressionScope, Reader } from './expression';
import type { Tape } from './model';

// Declaration order is the order they are named to the agent; null is the tape's own timeframe.
export const structureTimeframes = [
  { key: null, seconds: null },
  { key: 'm15', seconds: 900 },
  { key: 'h1', seconds: 3600 },
  { key: 'h4', seconds: 14400 },
] as const;

export type StructureTimeframe = (typeof structureTimeframes)[number]['key'];

// A degree's structure on a timeframe, or (degree null) that timeframe's fair value gaps.
export interface StructureKey {
  readonly timeframe: StructureTimeframe;
  readonly degree: (typeof structureDegrees)[number]['key'] | null;
}

// Fibonacci ratios named as levels of the latest leg ("minor.fib618"), and extensions beyond it.
const retracements = [382, 500, 618, 705, 786] as const;
const extensions = [1272, 1618, 2000] as const;

// What a condition can read of one degree on one timeframe, per bar of the tape.
type StructureColumns = Record<string, Reader>;

const cache = new WeakMap<Tape, Map<string, StructureColumns>>();

// The timeframes and degrees a condition names, as "minor.trend", "h1.major.choch" or "GBPUSD.h4.minor.trend".
export function namedStructure(sources: readonly (string | null)[]): StructureKey[] {
  const keys = new Map<string, StructureKey>();
  for (const source of sources) {
    for (const match of (source ?? '').matchAll(/(?:^|[^\w])(?:(m15|h1|h4)\.)?(minor|major|fvg)\.\w/g)) {
      const timeframe = (match[1] ?? null) as StructureTimeframe;
      const degree = match[2] === 'fvg' ? null : match[2] as NonNullable<StructureKey['degree']>;
      keys.set(`${timeframe}|${degree}`, { timeframe, degree });
    }
  }
  return [...keys.values()];
}

export function barsOf(tape: Tape, from = 0, until = tape.length): Bar[] {
  return Array.from({ length: until - from }, (_, offset) => {
    const index = from + offset;
    return { time: tape.time[index], open: tape.open[index], high: tape.high[index], low: tape.low[index], close: tape.close[index], volume: tape.volume[index] };
  });
}

// Bars of a higher timeframe built from the tape's (on the broker's clock, as its own charts are), and
// for each tape bar the latest of them that had closed by the end of that bar.
export function higher(tape: Tape, seconds: number): { bars: Bar[]; mapping: Int32Array } {
  const bars: Bar[] = [];
  const ends: number[] = [];
  for (let index = 0; index < tape.length; index++) {
    const time = Math.floor(tape.time[index] / seconds) * seconds;
    const last = bars[bars.length - 1];
    if (last && last.time === time) {
      bars[bars.length - 1] = { ...last, high: Math.max(last.high, tape.high[index]), low: Math.min(last.low, tape.low[index]), close: tape.close[index], volume: (last.volume ?? 0) + tape.volume[index] };
    } else {
      bars.push({ time, open: tape.open[index], high: tape.high[index], low: tape.low[index], close: tape.close[index], volume: tape.volume[index] });
      ends.push(time + seconds);
    }
  }
  const mapping = new Int32Array(tape.length);
  let closed = -1;
  for (let index = 0; index < tape.length; index++) {
    while (closed + 1 < ends.length && ends[closed + 1] <= tape.time[index] + tape.period) closed++;
    mapping[index] = closed;
  }
  return { bars, mapping };
}

function sinceAndLast(trace: StructureTrace, up: number, down: number): { since: Float64Array; last: Float64Array } {
  const since = new Float64Array(trace.flags.length).fill(Number.NaN);
  const last = new Float64Array(trace.flags.length).fill(Number.NaN);
  let at = -1;
  let direction = Number.NaN;
  for (let index = 0; index < trace.flags.length; index++) {
    const flags = trace.flags[index];
    if (flags & (up | down)) {
      at = index;
      direction = flags & up ? 1 : -1;
    }
    if (at >= 0) {
      since[index] = index - at;
      last[index] = direction;
    }
  }
  return { since, last };
}

function columnsFor(tape: Tape, key: StructureKey): StructureColumns | null {
  const timeframe = structureTimeframes.find((candidate) => candidate.key === key.timeframe)!;
  if (timeframe.seconds !== null && timeframe.seconds < tape.period) return null;
  const { bars, mapping } = timeframe.seconds === null ? { bars: barsOf(tape), mapping: null } : higher(tape, timeframe.seconds);
  const position = (index: number) => (index < 0 || index >= tape.length ? -1 : mapping ? mapping[index] : index);
  const read = (values: ArrayLike<number>): Reader => (index) => {
    const at = position(index);
    return at < 0 ? Number.NaN : values[at];
  };
  // A higher timeframe's event is news only on the bar its own bar closed with, not on every bar after.
  const isNews = (index: number) => !mapping || position(index - 1) !== position(index);
  if (key.degree === null) {
    const gaps = traceGaps(bars);
    const formed = (values: Uint8Array): Reader => (index) => {
      const at = position(index);
      return at < 0 || !isNews(index) ? 0 : values[at];
    };
    return { bull: formed(gaps.bull), bear: formed(gaps.bear), bullTop: read(gaps.bullTop), bullBottom: read(gaps.bullBottom), bearTop: read(gaps.bearTop), bearBottom: read(gaps.bearBottom) };
  }
  const trace = traceStructure(bars, structureDegrees.find((degree) => degree.key === key.degree)!.reversalAtr);
  const bos = sinceAndLast(trace, structureFlags.bosUp, structureFlags.bosDown);
  const choch = sinceAndLast(trace, structureFlags.chochUp, structureFlags.chochDown);
  const sweep = sinceAndLast(trace, structureFlags.sweepUp, structureFlags.sweepDown);
  const event = (up: number, down: number): Reader => (index) => {
    const at = position(index);
    if (at < 0 || !isNews(index)) return 0;
    const flags = trace.flags[at];
    return flags & up ? 1 : flags & down ? -1 : 0;
  };
  // The latest leg, measured against the price now (the tape's own close, also on a higher timeframe).
  const leg = (index: number) => {
    const at = position(index);
    const high = at < 0 ? Number.NaN : trace.swingHigh[at];
    const low = at < 0 ? Number.NaN : trace.swingLow[at];
    return { high, low, size: high - low, direction: at < 0 ? 0 : trace.legDirection[at] };
  };
  const retrace: Reader = (index) => {
    const { high, low, size, direction } = leg(index);
    if (!(size > 0) || !direction) return Number.NaN;
    return direction > 0 ? (high - tape.close[index]) / size : (tape.close[index] - low) / size;
  };
  const level = (ratio: number, isExtension: boolean): Reader => (index) => {
    const { high, low, size, direction } = leg(index);
    if (!(size > 0) || !direction) return Number.NaN;
    if (isExtension) return direction > 0 ? low + ratio * size : high - ratio * size;
    return direction > 0 ? high - ratio * size : low + ratio * size;
  };
  return {
    trend: read(trace.trend),
    bos: event(structureFlags.bosUp, structureFlags.bosDown),
    choch: event(structureFlags.chochUp, structureFlags.chochDown),
    sweep: event(structureFlags.sweepUp, structureFlags.sweepDown),
    lastBos: read(bos.last),
    lastChoch: read(choch.last),
    lastSweep: read(sweep.last),
    sinceBos: read(bos.since),
    sinceChoch: read(choch.since),
    sinceSweep: read(sweep.since),
    swingHigh: read(trace.swingHigh),
    swingLow: read(trace.swingLow),
    invalidation: read(trace.invalidation),
    demandTop: read(trace.demandTop),
    demandBottom: read(trace.demandBottom),
    supplyTop: read(trace.supplyTop),
    supplyBottom: read(trace.supplyBottom),
    leg: (index) => leg(index).direction || Number.NaN,
    retrace,
    ...Object.fromEntries(retracements.map((ratio) => [`fib${ratio}`, level(ratio / 1000, false)])),
    ...Object.fromEntries(extensions.map((ratio) => [`ext${ratio}`, level(ratio / 1000, true)])),
    poolAbove: read(trace.poolAbove),
    poolBelow: read(trace.poolBelow),
  };
}

// Adds "minor.trend", "h1.major.choch" and the rest for the keys a condition names, and the words up
// and down (1 and -1) to compare them with. Columns are kept per tape, so a second question is free.
export function withStructure(tape: Tape, scope: ExpressionScope, keys: readonly StructureKey[]): ExpressionScope {
  if (!keys.length) return scope;
  const kept = cache.get(tape) ?? new Map<string, StructureColumns>();
  cache.set(tape, kept);
  const values: Record<string, Reader> = { ...scope.values };
  for (const key of keys) {
    const id = `${key.timeframe}|${key.degree}`;
    const columns = kept.get(id) ?? columnsFor(tape, key);
    if (!columns) continue;
    kept.set(id, columns);
    const prefix = `${key.timeframe ? `${key.timeframe}.` : ''}${key.degree ?? 'fvg'}.`;
    for (const [name, read] of Object.entries(columns)) values[`${prefix}${name}`] = read;
  }
  return { ...scope, values, constants: { ...scope.constants, up: 1, down: -1 } };
}
