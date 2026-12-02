import type { Bar } from '@meridian/charts';
import { atrSeries, findPivots, liquidityPools, structureBreaks, structureDegrees, type StructureDegree, type StructureEvent } from './structure';

// Supply and demand as order blocks: the last candle before the impulse that broke structure, widened
// to the wick at the move's origin, on 15m to daily bars built from the chart's own. Each zone carries
// a checklist: untested since the impulse left, how strong the impulse was and whether it left a gap,
// with or against its timeframe's trend, the extreme of its leg, inside a larger timeframe's zone, and
// equal highs or lows resting in front of it. A zone lives until a close on its own timeframe goes
// through it. Everything is read from the bars given, so in a replay nothing is known before its bar
// closed.

// Declaration order is from the smallest timeframe to the largest.
export const zoneTimeframes = [
  { key: 'm15', label: '15m', seconds: 900 },
  { key: 'm30', label: '30m', seconds: 1800 },
  { key: 'h1', label: '1h', seconds: 3600 },
  { key: 'h2', label: '2h', seconds: 7200 },
  { key: 'h4', label: '4h', seconds: 14400 },
  { key: 'd1', label: '1D', seconds: 86400 },
] as const;

export type ZoneTimeframe = (typeof zoneTimeframes)[number]['key'];

// An impulse candle: at least this many ATR, mostly body, in the direction of the break.
const IMPULSE_ATR = 1.2;
const IMPULSE_BODY = 0.5;

export interface TradeZone {
  readonly kind: 'demand' | 'supply';
  readonly trend: 'up' | 'down' | null;
  readonly degree: StructureDegree;
  readonly breakKind: 'bos' | 'choch';
  readonly timeframe: ZoneTimeframe;
  readonly higher: ZoneTimeframe | null;
  readonly top: number;
  readonly bottom: number;
  // The base candle, the close of the impulse that left it, and the close of the break that made it a zone.
  readonly time: number;
  readonly leftAt: number;
  readonly formedAt: number;
  readonly touches: number;
  readonly impulseAtr: number;
  readonly hasGap: boolean;
  readonly isExtreme: boolean;
  readonly endedAt: number | null;
  readonly liquidity: number | null;
  readonly lastTouchAt: number | null;
}

// Time units per second: 1000 for chart bars, 1 for the study's tapes.
export interface BarClock {
  readonly period: number;
  readonly unit: number;
}

// The first bar at or after a time, by halving: zones over years of bars would make a scan from the
// start quadratic.
function firstFrom(bars: readonly Bar[], time: number): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (bars[middle].time < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

const labelOf = (key: ZoneTimeframe) => zoneTimeframes.find((timeframe) => timeframe.key === key)!.label;
const secondsOf = (key: ZoneTimeframe) => zoneTimeframes.find((timeframe) => timeframe.key === key)!.seconds;

// Bars of a larger timeframe, buckets aligned to the bars' own clock, leaving out the last one until
// the bars reach its end.
export function closedBars(bars: readonly Bar[], seconds: number, clock: BarClock): Bar[] {
  const size = seconds * clock.unit;
  const merged: Bar[] = [];
  for (const bar of bars) {
    const time = Math.floor(bar.time / size) * size;
    const last = merged[merged.length - 1];
    if (last && last.time === time) merged[merged.length - 1] = { ...last, high: Math.max(last.high, bar.high), low: Math.min(last.low, bar.low), close: bar.close, volume: (last.volume ?? 0) + (bar.volume ?? 0) };
    else merged.push({ ...bar, time });
  }
  const lastBar = bars[bars.length - 1];
  if (merged.length && lastBar && lastBar.time + clock.period < merged[merged.length - 1].time + size) merged.pop();
  return merged;
}

// The base of a break: the move's origin (the extreme between the broken swing and the break), the
// first impulse candle out of it, and the last candle before that impulse, widened to the origin's wick.
function baseOf(frame: readonly Bar[], atrs: readonly number[], swing: number, broke: number, isUp: boolean) {
  let origin = swing;
  for (let index = swing; index <= broke; index++) if (isUp ? frame[index].low < frame[origin].low : frame[index].high > frame[origin].high) origin = index;
  let impulse = broke;
  for (let index = origin; index <= broke; index++) {
    const bar = frame[index];
    const range = bar.high - bar.low;
    const body = isUp ? bar.close - bar.open : bar.open - bar.close;
    if (body > 0 && body >= IMPULSE_BODY * range && range >= IMPULSE_ATR * atrs[index]) {
      impulse = index;
      break;
    }
  }
  const base = impulse > origin ? impulse - 1 : Math.max(0, origin - 1);
  let top = frame[base].high;
  let bottom = frame[base].low;
  for (let index = Math.min(base, origin); index <= Math.max(base, origin); index++) {
    if (isUp) bottom = Math.min(bottom, frame[index].low);
    else top = Math.max(top, frame[index].high);
  }
  const before = frame[impulse - 1];
  const after = frame[impulse + 1];
  const hasGap = !!before && !!after && (isUp ? after.low > before.high : after.high < before.low);
  return { base, impulse, top, bottom, hasGap, impulseAtr: (frame[impulse].high - frame[impulse].low) / atrs[impulse] };
}

function zonesOn(bars: readonly Bar[], timeframe: (typeof zoneTimeframes)[number], clock: BarClock): TradeZone[] {
  const frame = clock.period === timeframe.seconds * clock.unit ? [...bars] : closedBars(bars, timeframe.seconds, clock);
  if (frame.length < 3) return [];
  const size = timeframe.seconds * clock.unit;
  const atrs = atrSeries(frame);
  const indexOf = new Map(frame.map((bar, index) => [bar.time, index]));
  const breaks = new Map<StructureDegree, StructureEvent[]>(structureDegrees.map((degree) => [degree.key, structureBreaks(frame, degree.reversalAtr)]));
  const trend = breaks.get('major')!.at(-1)?.direction ?? null;
  const byBase = new Map<string, TradeZone>();
  // Major first: when both degrees break off the same base, the major break names the zone.
  for (const degree of [...structureDegrees].reverse()) {
    for (const event of breaks.get(degree.key)!) {
      const broke = indexOf.get(event.time);
      const swing = indexOf.get(event.swingTime);
      if (broke === undefined || swing === undefined) continue;
      const isUp = event.direction === 'up';
      const found = baseOf(frame, atrs, swing, broke, isUp);
      const kind = isUp ? 'demand' : 'supply';
      const key = `${kind}|${frame[found.base].time}`;
      if (byBase.has(key) || !(found.top > found.bottom)) continue;
      byBase.set(key, {
        kind,
        trend,
        degree: degree.key,
        breakKind: event.kind === 'choch' ? 'choch' : 'bos',
        timeframe: timeframe.key,
        higher: null,
        top: found.top,
        bottom: found.bottom,
        time: frame[found.base].time,
        leftAt: frame[found.impulse].time + size,
        formedAt: event.time + size,
        touches: 0,
        impulseAtr: found.impulseAtr,
        hasGap: found.hasGap,
        isExtreme: false,
        endedAt: null,
        liquidity: null,
        lastTouchAt: null,
      });
    }
  }
  const lived = [...byBase.values()].map((zone) => {
    const isDemand = zone.kind === 'demand';
    let endedAt: number | null = null;
    for (let index = firstFrom(frame, zone.leftAt); index < frame.length && endedAt === null; index++) {
      const bar = frame[index];
      if (isDemand ? bar.close < zone.bottom : bar.close > zone.top) endedAt = bar.time + size;
    }
    let touches = 0;
    let lastTouchAt: number | null = null;
    let isInside = false;
    for (let index = firstFrom(bars, zone.leftAt); index < bars.length; index++) {
      const bar = bars[index];
      if (endedAt !== null && bar.time >= endedAt) break;
      const isIn = isDemand ? bar.low <= zone.top : bar.high >= zone.bottom;
      if (isIn && !isInside) {
        touches++;
        lastTouchAt = bar.time;
      }
      isInside = isIn;
    }
    return { ...zone, touches, lastTouchAt, endedAt };
  });
  const close = frame[frame.length - 1].close;
  const pools = liquidityPools(frame, findPivots(frame, atrs, 1), atrs[atrs.length - 1], close);
  // The leg a zone belongs to began with the latest break the other way; its extreme is the untested
  // zone furthest from price.
  const minor = breaks.get('minor')!;
  const legStart = (kind: TradeZone['kind']) => minor.filter((event) => event.direction === (kind === 'demand' ? 'down' : 'up')).at(-1)?.time ?? Number.NEGATIVE_INFINITY;
  const extremes = new Set((['demand', 'supply'] as const).flatMap((kind) => {
    const candidates = lived.filter((zone) => zone.kind === kind && zone.endedAt === null && zone.touches === 0 && zone.time > legStart(kind));
    const furthest = candidates.sort((left, right) => (kind === 'demand' ? left.bottom - right.bottom : right.top - left.top))[0];
    return furthest ? [furthest] : [];
  }));
  return lived.map((zone) => {
    const isDemand = zone.kind === 'demand';
    const between = pools.filter((pool) => (isDemand ? pool.side === 'sell' && pool.price < close && pool.price > zone.top : pool.side === 'buy' && pool.price > close && pool.price < zone.bottom));
    const nearest = between.sort((left, right) => (isDemand ? left.price - right.price : right.price - left.price))[0];
    return { ...zone, isExtreme: extremes.has(zone), liquidity: zone.endedAt === null && nearest ? nearest.price : null };
  });
}

// Every zone on each timeframe from the bars' own up to 4h, oldest first; a zone that lies inside a
// same-kind zone of a larger timeframe names the nearest such timeframe.
export function zonesOf(bars: readonly Bar[], clock: BarClock): TradeZone[] {
  if (!bars.length) return [];
  const zones = zoneTimeframes.filter((timeframe) => timeframe.seconds * clock.unit >= clock.period).flatMap((timeframe) => zonesOn(bars, timeframe, clock));
  return zones.map((zone) => {
    const containing = zones.filter((other) => other.kind === zone.kind && other.endedAt === null && secondsOf(other.timeframe) > secondsOf(zone.timeframe) && other.bottom <= zone.top && other.top >= zone.bottom);
    const nearest = containing.sort((left, right) => secondsOf(left.timeframe) - secondsOf(right.timeframe))[0];
    return { ...zone, higher: nearest?.timeframe ?? null };
  }).sort((left, right) => left.formedAt - right.formedAt);
}

export const isAlive = (zone: TradeZone, at: number) => zone.formedAt <= at && (zone.endedAt === null || zone.endedAt > at);

// How far a bar is from a zone, in price: 0 when it trades inside it.
export function distanceTo(zone: Pick<TradeZone, 'top' | 'bottom'>, bar: Pick<Bar, 'high' | 'low'>): number {
  if (bar.low > zone.top) return bar.low - zone.top;
  if (bar.high < zone.bottom) return zone.bottom - bar.high;
  return 0;
}

export const zoneName = (zone: TradeZone) => `${labelOf(zone.timeframe)} ${zone.kind}`;

// A zone as one line for the agent: where it is, then its checklist, then how far price is.
export function zoneLine(zone: TradeZone, price: (value: number) => string, time: (value: number) => string, distanceAtr: number): string {
  const isWithTrend = zone.trend === (zone.kind === 'demand' ? 'up' : 'down');
  const checks = [
    zone.touches === 0 ? 'untested' : `tested ${zone.touches} ${zone.touches === 1 ? 'time' : 'times'}, last ${time(zone.lastTouchAt!)}`,
    `${zone.impulseAtr.toFixed(1)} ATR impulse${zone.hasGap ? ' leaving a gap' : ''} that broke structure (${zone.degree} ${zone.breakKind === 'choch' ? 'CHoCH' : 'BOS'})`,
    zone.trend === null ? `no ${labelOf(zone.timeframe)} trend yet` : `${isWithTrend ? 'with' : 'against'} the ${labelOf(zone.timeframe)} ${zone.trend}trend`,
    ...(zone.isExtreme ? ['the extreme of its leg'] : []),
    ...(zone.higher ? [`inside a ${labelOf(zone.higher)} ${zone.kind} zone`] : []),
    ...(zone.liquidity === null ? [] : [`equal ${zone.kind === 'demand' ? 'lows' : 'highs'} at ${price(zone.liquidity)} rest in front of it (inducement)`]),
  ];
  const where = distanceAtr === 0 ? 'price is inside it' : `${distanceAtr.toFixed(1)} ATR away`;
  return `${zoneName(zone)} ${price(zone.bottom)}-${price(zone.top)} (base ${time(zone.time)}): ${checks.join('; ')}; ${where}`;
}
