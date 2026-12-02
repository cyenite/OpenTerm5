import type { Bar } from '@meridian/charts';

// Market structure as a discretionary trader reads it off a chart, in a form an agent can weigh:
// swings found by how far price turned relative to its volatility (not by a fixed bar count), the
// legs between them with how they moved, breaks of structure, sweeps, liquidity and imbalances.
// Everything at a bar is computed from that bar and earlier ones only, so it holds in a replay.

export type Direction = 'up' | 'down';
export type SwingLabel = 'HH' | 'LH' | 'EQH' | 'HL' | 'LL' | 'EQL';
export type LegCharacter = 'impulsive' | 'corrective' | 'mixed';
export type StructureEventKind = 'bos' | 'choch' | 'sweep';

// Declaration order is the order a reading lists them, broadest last.
export const structureDegrees = [
  { key: 'minor', reversalAtr: 1, legs: 8, events: 6 },
  { key: 'major', reversalAtr: 3, legs: 6, events: 5 },
] as const;

export type StructureDegree = (typeof structureDegrees)[number]['key'];

export interface Pivot {
  readonly kind: 'high' | 'low';
  readonly time: number;
  readonly index: number;
  readonly price: number;
  readonly confirmedAt: number;
  readonly label: SwingLabel | null;
}

export interface Leg {
  readonly direction: Direction;
  readonly startTime: number;
  readonly endTime: number;
  readonly endLabel: SwingLabel | null;
  readonly start: number;
  readonly end: number;
  readonly bars: number;
  readonly sizeAtr: number;
  readonly speedAtr: number;
  readonly overlap: number;
  readonly bodyShare: number;
  readonly withShare: number;
  readonly largestBarAtr: number;
  // This leg's size as a share of the leg before it: how deep a pullback went.
  readonly retrace: number | null;
  readonly character: LegCharacter;
  readonly isOpen: boolean;
}

export interface Zone {
  readonly time: number;
  readonly high: number;
  readonly low: number;
}

export interface StructureEvent {
  readonly kind: StructureEventKind;
  readonly direction: Direction;
  readonly time: number;
  readonly swingTime: number;
  readonly level: number;
  readonly displacementAtr: number;
  readonly hasGap: boolean;
  // For a break: the last candle against it at the origin of the move that broke (an order block).
  readonly orderBlock: Zone | null;
}

export interface PriceMark {
  readonly time: number;
  readonly price: number;
}

export interface DegreeReading {
  readonly degree: StructureDegree;
  readonly reversalAtr: number;
  readonly trend: Direction | null;
  readonly legs: readonly Leg[];
  readonly events: readonly StructureEvent[];
  // Events in the period read that the cap left out (the earliest ones).
  readonly eventsLeftOut: number;
  // A close beyond this flips the trend; the next level a continuation must close beyond.
  readonly invalidation: PriceMark | null;
  readonly continuation: PriceMark | null;
  readonly momentum: string;
}

export interface FairValueGap {
  readonly direction: Direction;
  readonly time: number;
  readonly top: number;
  readonly bottom: number;
  readonly sizeAtr: number;
  readonly filled: number;
}

export interface LiquidityPool {
  // Buy-side liquidity rests above equal highs, sell-side below equal lows.
  readonly side: 'buy' | 'sell';
  readonly lastTime: number;
  readonly price: number;
  readonly touches: number;
  readonly distanceAtr: number;
}

export interface DealingRange {
  readonly highTime: number;
  readonly lowTime: number;
  readonly high: number;
  readonly low: number;
  readonly position: number;
  readonly zone: 'premium' | 'equilibrium' | 'discount';
}

export interface StructureReading {
  readonly time: number;
  readonly atr: number;
  readonly close: number;
  readonly degrees: readonly DegreeReading[];
  readonly range: DealingRange | null;
  readonly gaps: readonly FairValueGap[];
  readonly liquidity: readonly LiquidityPool[];
}

const ATR_PERIOD = 14;
const EQUAL_ATR = 0.1;
const POOL_ATR = 0.15;
const GAP_MIN_ATR = 0.15;
const MAX_GAPS = 6;
const MAX_POOLS_PER_SIDE = 3;
const MIN_BARS = 30;
const ORDER_BLOCK_LOOKBACK = 5;
// Reading a period (since) lists every event in it, up to this many per degree, and the latest legs.
const MAX_PERIOD_EVENTS = 80;
const MAX_PERIOD_LEGS = 12;

// Volatility known at each bar: a 14-bar mean true range, or the mean of the bars so far before that.
export function atrSeries(bars: readonly Bar[]): number[] {
  const ranges = bars.map((bar, index) => (index ? Math.max(bar.high - bar.low, Math.abs(bar.high - bars[index - 1].close), Math.abs(bar.low - bars[index - 1].close)) : bar.high - bar.low));
  let total = 0;
  return ranges.map((range, index) => {
    total += range;
    if (index >= ATR_PERIOD) total -= ranges[index - ATR_PERIOD];
    const value = total / Math.min(index + 1, ATR_PERIOD);
    return value > 0 ? value : Number.EPSILON;
  });
}

// A swing is confirmed once price has turned `multiple` ATRs from it, as a trader sees a top only
// after the move away from it.
export function findPivots(bars: readonly Bar[], atrs: readonly number[], multiple: number): Pivot[] {
  const raw: Omit<Pivot, 'label'>[] = [];
  let trend: Direction | null = null;
  let high = 0;
  let low = 0;
  for (let index = 1; index < bars.length; index++) {
    const bar = bars[index];
    const threshold = multiple * atrs[index];
    if (trend !== 'down' && bar.high > bars[high].high) {
      high = index;
      if (trend === null && bars[high].high - bars[low].low >= threshold && low < high) {
        raw.push({ kind: 'low', index: low, time: bars[low].time, price: bars[low].low, confirmedAt: index });
        trend = 'up';
      }
      continue;
    }
    if (trend !== 'up' && bar.low < bars[low].low) {
      low = index;
      if (trend === null && bars[high].high - bars[low].low >= threshold && high < low) {
        raw.push({ kind: 'high', index: high, time: bars[high].time, price: bars[high].high, confirmedAt: index });
        trend = 'down';
      }
      continue;
    }
    if (trend === 'up' && bars[high].high - bar.low >= threshold) {
      raw.push({ kind: 'high', index: high, time: bars[high].time, price: bars[high].high, confirmedAt: index });
      trend = 'down';
      low = index;
    } else if (trend === 'down' && bar.high - bars[low].low >= threshold) {
      raw.push({ kind: 'low', index: low, time: bars[low].time, price: bars[low].low, confirmedAt: index });
      trend = 'up';
      high = index;
    }
  }
  // Each swing is labelled against the latest one of its kind, kept as the pass goes: searching back
  // through every earlier swing made a 100,000-bar series take seconds.
  const latest: { high: Omit<Pivot, 'label'> | null; low: Omit<Pivot, 'label'> | null } = { high: null, low: null };
  return raw.map((pivot) => {
    const previous = latest[pivot.kind];
    latest[pivot.kind] = pivot;
    if (!previous) return { ...pivot, label: null };
    const difference = pivot.price - previous.price;
    const isEqual = Math.abs(difference) <= EQUAL_ATR * atrs[pivot.index];
    const label: SwingLabel = pivot.kind === 'high' ? (isEqual ? 'EQH' : difference > 0 ? 'HH' : 'LH') : isEqual ? 'EQL' : difference > 0 ? 'HL' : 'LL';
    return { ...pivot, label };
  });
}

// Neighbouring bars overlap a good deal even in a strong trend, so speed and how many bars move
// with the leg decide first; overlap with small bodies marks the choppy pullback.
function characterOf(leg: Pick<Leg, 'speedAtr' | 'overlap' | 'bodyShare' | 'withShare'>): LegCharacter {
  if (leg.speedAtr < 0.3 || leg.withShare < 0.5 || (leg.overlap >= 0.75 && leg.bodyShare < 0.4)) return 'corrective';
  if (leg.speedAtr >= 0.5 && leg.withShare >= 0.6 && leg.bodyShare >= 0.45) return 'impulsive';
  return 'mixed';
}

function measureLeg(bars: readonly Bar[], atrs: readonly number[], from: number, to: number, start: number, end: number, previous: Leg | null): Omit<Leg, 'startTime' | 'endTime' | 'endLabel' | 'isOpen'> {
  const direction: Direction = end >= start ? 'up' : 'down';
  const atr = atrs[from];
  const moving = bars.slice(from + 1, to + 1);
  const count = Math.max(1, moving.length);
  let bodies = 0;
  let along = 0;
  let overlaps = 0;
  let largest = 0;
  moving.forEach((bar, offset) => {
    const range = bar.high - bar.low;
    bodies += range > 0 ? Math.abs(bar.close - bar.open) / range : 0;
    if (direction === 'up' ? bar.close > bar.open : bar.close < bar.open) along++;
    largest = Math.max(largest, range);
    const before = bars[from + offset];
    const shared = Math.min(bar.high, before.high) - Math.max(bar.low, before.low);
    const smaller = Math.min(range, before.high - before.low);
    overlaps += smaller > 0 ? Math.max(0, shared) / smaller : 1;
  });
  const sizeAtr = Math.abs(end - start) / atr;
  const measured = {
    direction,
    start,
    end,
    bars: count,
    sizeAtr,
    speedAtr: sizeAtr / count,
    overlap: moving.length > 1 ? overlaps / moving.length : 0,
    bodyShare: bodies / count,
    withShare: along / count,
    largestBarAtr: largest / atr,
    retrace: previous && previous.direction !== direction && previous.sizeAtr > 0 ? Math.abs(end - start) / Math.abs(previous.end - previous.start) : null,
  };
  return { ...measured, character: characterOf(measured) };
}

function legsOf(bars: readonly Bar[], atrs: readonly number[], pivots: readonly Pivot[]): Leg[] {
  const legs: Leg[] = [];
  for (let position = 1; position < pivots.length; position++) {
    const from = pivots[position - 1];
    const to = pivots[position];
    legs.push({ ...measureLeg(bars, atrs, from.index, to.index, from.price, to.price, legs[legs.length - 1] ?? null), startTime: from.time, endTime: to.time, endLabel: to.label, isOpen: false });
  }
  const last = pivots[pivots.length - 1];
  if (!last) return legs;
  // The leg still running: from the last swing to the furthest price since, unconfirmed.
  let extreme = last.index;
  for (let index = last.index + 1; index < bars.length; index++) {
    if (last.kind === 'low' ? bars[index].high >= bars[extreme].high : bars[index].low <= bars[extreme].low) extreme = index;
  }
  if (extreme > last.index) {
    const end = last.kind === 'low' ? bars[extreme].high : bars[extreme].low;
    legs.push({ ...measureLeg(bars, atrs, last.index, extreme, last.price, end, legs[legs.length - 1] ?? null), startTime: last.time, endTime: bars[extreme].time, endLabel: null, isOpen: true });
  }
  return legs;
}

// The last candle closing against a break at the turn that launched it: a bearish candle at the
// low before a break up, a bullish one at the high before a break down. The turn's own bar when
// none closed against it.
export function orderBlockAt(bars: readonly Bar[], origin: number, direction: Direction): Zone {
  let found = origin;
  for (let index = origin; index >= Math.max(0, origin - ORDER_BLOCK_LOOKBACK); index--) {
    const bar = bars[index];
    if (direction === 'up' ? bar.close < bar.open : bar.close > bar.open) {
      found = index;
      break;
    }
  }
  return { time: bars[found].time, high: bars[found].high, low: bars[found].low };
}

interface WatchedSwing {
  readonly pivot: Pivot;
  isBroken: boolean;
  isSwept: boolean;
}

// Bits for the events a bar closed with; a bar can sweep one side and break the other.
export const structureFlags = { bosUp: 1, bosDown: 2, chochUp: 4, chochDown: 8, sweepUp: 16, sweepDown: 32 } as const;

interface BarState {
  readonly flags: number;
  readonly trend: Direction | null;
  readonly high: Pivot | null;
  readonly low: Pivot | null;
  readonly invalidation: PriceMark | null;
  // The order blocks of the breaks the bar closed with.
  readonly breaks: readonly { readonly direction: Direction; readonly zone: Zone }[];
}

function structureEvents(bars: readonly Bar[], atrs: readonly number[], pivots: readonly Pivot[], onBar?: (index: number, state: BarState) => void) {
  const events: StructureEvent[] = [];
  let trend: Direction | null = null;
  let invalidation: PriceMark | null = null;
  let high: WatchedSwing | null = null;
  let low: WatchedSwing | null = null;
  let next = 0;
  let flags = 0;
  let breaks: { direction: Direction; zone: Zone }[] = [];
  const event = (kind: StructureEventKind, direction: Direction, index: number, swing: Pivot, origin: number | null) => {
    flags |= kind === 'bos' ? (direction === 'up' ? structureFlags.bosUp : structureFlags.bosDown) : kind === 'choch' ? (direction === 'up' ? structureFlags.chochUp : structureFlags.chochDown) : direction === 'up' ? structureFlags.sweepUp : structureFlags.sweepDown;
    const bar = bars[index];
    const before = bars[index - 1];
    const after = bars[index + 1];
    const hasGap = !!before && !!after && (direction === 'up' ? after.low > before.high : after.high < before.low);
    const orderBlock = origin === null ? null : orderBlockAt(bars, origin, direction);
    if (orderBlock) breaks.push({ direction, zone: orderBlock });
    events.push({ kind, direction, time: bar.time, swingTime: swing.time, level: swing.price, displacementAtr: (bar.high - bar.low) / atrs[index], hasGap, orderBlock });
  };
  for (let index = 0; index < bars.length; index++) {
    flags = 0;
    breaks = [];
    while (next < pivots.length && pivots[next].confirmedAt < index) {
      const pivot = pivots[next++];
      if (pivot.kind === 'high') high = { pivot, isBroken: false, isSwept: false };
      else low = { pivot, isBroken: false, isSwept: false };
    }
    const bar = bars[index];
    if (high && !high.isBroken) {
      if (bar.close > high.pivot.price) {
        let lowest = high.pivot.index;
        for (let scan = high.pivot.index; scan <= index; scan++) if (bars[scan].low < bars[lowest].low) lowest = scan;
        event(trend === 'down' ? 'choch' : 'bos', 'up', index, high.pivot, lowest);
        trend = 'up';
        high.isBroken = true;
        invalidation = { time: bars[lowest].time, price: bars[lowest].low };
      } else if (bar.high > high.pivot.price && !high.isSwept) {
        event('sweep', 'up', index, high.pivot, null);
        high.isSwept = true;
      }
    }
    if (low && !low.isBroken) {
      if (bar.close < low.pivot.price) {
        let highest = low.pivot.index;
        for (let scan = low.pivot.index; scan <= index; scan++) if (bars[scan].high > bars[highest].high) highest = scan;
        event(trend === 'up' ? 'choch' : 'bos', 'down', index, low.pivot, highest);
        trend = 'down';
        low.isBroken = true;
        invalidation = { time: bars[highest].time, price: bars[highest].high };
      } else if (bar.low < low.pivot.price && !low.isSwept) {
        event('sweep', 'down', index, low.pivot, null);
        low.isSwept = true;
      }
    }
    onBar?.(index, { flags, trend, high: high?.pivot ?? null, low: low?.pivot ?? null, invalidation, breaks });
  }
  const ahead = trend === 'up' ? high : trend === 'down' ? low : null;
  let continuation: PriceMark | null = null;
  if (ahead && !ahead.isBroken) continuation = { time: ahead.pivot.time, price: ahead.pivot.price };
  else if (ahead) {
    let extreme = ahead.pivot.index;
    for (let scan = ahead.pivot.index; scan < bars.length; scan++) if (trend === 'up' ? bars[scan].high > bars[extreme].high : bars[scan].low < bars[extreme].low) extreme = scan;
    continuation = { time: bars[extreme].time, price: trend === 'up' ? bars[extreme].high : bars[extreme].low };
  }
  return { events, trend, invalidation, continuation };
}

// Every break of structure (BOS or CHoCH) at one degree that left an order block, in bar order.
export function structureBreaks(bars: readonly Bar[], reversalAtr: number): StructureEvent[] {
  const atrs = atrSeries(bars);
  return structureEvents(bars, atrs, findPivots(bars, atrs, reversalAtr)).events.filter((event) => event.kind !== 'sweep' && event.orderBlock !== null);
}

export interface StructureTrace {
  // 1 up, -1 down, 0 before the first break.
  readonly trend: Int8Array;
  // structureFlags of the events the bar closed with.
  readonly flags: Uint8Array;
  // The latest swing high and low confirmed before the bar, and the price that would flip the trend.
  readonly swingHigh: Float64Array;
  readonly swingLow: Float64Array;
  readonly invalidation: Float64Array;
  // The latest order block of a break up (demand) and of a break down (supply). Zones, gaps and pools
  // last through the bar that ends them, so a condition can see the bar that breaks or sweeps one.
  readonly demandTop: Float64Array;
  readonly demandBottom: Float64Array;
  readonly supplyTop: Float64Array;
  readonly supplyBottom: Float64Array;
  // The latest finished leg runs between swingLow and swingHigh: 1 when it rose to the high, -1 when
  // it fell to the low, 0 before there are both.
  readonly legDirection: Int8Array;
  // The nearest equal highs above and equal lows below that nothing has traded through yet.
  readonly poolAbove: Float64Array;
  readonly poolBelow: Float64Array;
}

const filled = (length: number) => new Float64Array(length).fill(Number.NaN);

// The structure at every bar as a reading taken at that bar would see it, for measuring conditions
// bar by bar: the same walk as readStructure, which only knows swings confirmed before each bar.
export function traceStructure(bars: readonly Bar[], reversalAtr: number): StructureTrace {
  const atrs = atrSeries(bars);
  const size = bars.length;
  const trace = {
    trend: new Int8Array(size),
    flags: new Uint8Array(size),
    swingHigh: filled(size),
    swingLow: filled(size),
    invalidation: filled(size),
    demandTop: filled(size),
    demandBottom: filled(size),
    supplyTop: filled(size),
    supplyBottom: filled(size),
    legDirection: new Int8Array(size),
    poolAbove: filled(size),
    poolBelow: filled(size),
  };
  const pivots = findPivots(bars, atrs, reversalAtr);
  let demand: Zone | null = null;
  let supply: Zone | null = null;
  // Swings nothing has traded through, and the equal highs and lows among them.
  let highs: Pivot[] = [];
  let lows: Pivot[] = [];
  let buySide: number[] = [];
  let sellSide: number[] = [];
  let next = 0;
  structureEvents(bars, atrs, pivots, (index, state) => {
    const bar = bars[index];
    trace.trend[index] = state.trend === 'up' ? 1 : state.trend === 'down' ? -1 : 0;
    trace.flags[index] = state.flags;
    trace.swingHigh[index] = state.high?.price ?? Number.NaN;
    trace.swingLow[index] = state.low?.price ?? Number.NaN;
    trace.invalidation[index] = state.invalidation?.price ?? Number.NaN;
    for (const made of state.breaks) {
      if (made.direction === 'up') demand = made.zone;
      else supply = made.zone;
    }
    trace.demandTop[index] = demand?.high ?? Number.NaN;
    trace.demandBottom[index] = demand?.low ?? Number.NaN;
    trace.supplyTop[index] = supply?.high ?? Number.NaN;
    trace.supplyBottom[index] = supply?.low ?? Number.NaN;
    if (demand && bar.close < demand.low) demand = null;
    if (supply && bar.close > supply.high) supply = null;
    if (state.high && state.low) trace.legDirection[index] = state.high.index > state.low.index ? 1 : -1;
    while (next < pivots.length && pivots[next].confirmedAt < index) {
      const pivot = pivots[next++];
      const tolerance = POOL_ATR * atrs[pivot.index];
      const isHigh = pivot.kind === 'high';
      const equal = (isHigh ? highs : lows).find((other) => Math.abs(other.price - pivot.price) <= tolerance);
      if (equal) (isHigh ? buySide : sellSide).push(isHigh ? Math.max(equal.price, pivot.price) : Math.min(equal.price, pivot.price));
      if (isHigh) highs.push(pivot);
      else lows.push(pivot);
    }
    trace.poolAbove[index] = buySide.length ? Math.min(...buySide) : Number.NaN;
    trace.poolBelow[index] = sellSide.length ? Math.max(...sellSide) : Number.NaN;
    highs = highs.filter((pivot) => bar.high <= pivot.price);
    lows = lows.filter((pivot) => bar.low >= pivot.price);
    buySide = buySide.filter((price) => bar.high <= price);
    sellSide = sellSide.filter((price) => bar.low >= price);
  });
  return trace;
}

export interface GapTrace {
  // 1 on the bar a fair value gap up (bull) or down (bear) completed, otherwise 0.
  readonly bull: Uint8Array;
  readonly bear: Uint8Array;
  // The latest gap of each kind that price had not traded all the way back through before the bar.
  readonly bullTop: Float64Array;
  readonly bullBottom: Float64Array;
  readonly bearTop: Float64Array;
  readonly bearBottom: Float64Array;
}

// Fair value gaps as they form and fill, bar by bar: the gap between the first and third candles of
// three, at least GAP_MIN_ATR wide, through the bar that trades through its far side.
export function traceGaps(bars: readonly Bar[]): GapTrace {
  const atrs = atrSeries(bars);
  const size = bars.length;
  const trace = { bull: new Uint8Array(size), bear: new Uint8Array(size), bullTop: filled(size), bullBottom: filled(size), bearTop: filled(size), bearBottom: filled(size) };
  let bulls: { top: number; bottom: number }[] = [];
  let bears: { top: number; bottom: number }[] = [];
  for (let index = 0; index < size; index++) {
    const bar = bars[index];
    if (index >= 2) {
      const first = bars[index - 2];
      const minimum = GAP_MIN_ATR * atrs[index - 1];
      if (bar.low > first.high && bar.low - first.high >= minimum) {
        bulls.push({ top: bar.low, bottom: first.high });
        trace.bull[index] = 1;
      } else if (bar.high < first.low && first.low - bar.high >= minimum) {
        bears.push({ top: first.low, bottom: bar.high });
        trace.bear[index] = 1;
      }
    }
    const bull = bulls.at(-1);
    const bear = bears.at(-1);
    trace.bullTop[index] = bull?.top ?? Number.NaN;
    trace.bullBottom[index] = bull?.bottom ?? Number.NaN;
    trace.bearTop[index] = bear?.top ?? Number.NaN;
    trace.bearBottom[index] = bear?.bottom ?? Number.NaN;
    bulls = bulls.filter((gap) => bar.low > gap.bottom);
    bears = bears.filter((gap) => bar.high < gap.top);
  }
  return trace;
}

const fixed = (value: number) => value.toFixed(1);

function tendency(sizes: readonly number[]): string {
  if (sizes.length < 2) return 'too few to compare';
  const [previous, last] = sizes.slice(-2);
  const shape = last > previous * 1.15 ? 'growing' : last < previous * 0.85 ? 'shrinking' : 'steady';
  return `${shape} (${sizes.map(fixed).join(', ')} ATR)`;
}

// How the latest legs each way compare, the way a trader sees momentum build or fade.
export function momentumRead(legs: readonly Leg[]): string {
  const sizes = (direction: Direction) => legs.filter((leg) => leg.direction === direction).slice(-3).map((leg) => leg.sizeAtr);
  return `Up legs ${tendency(sizes('up'))}; down legs ${tendency(sizes('down'))}.`;
}

export function fairValueGaps(bars: readonly Bar[], atrs: readonly number[], close: number): FairValueGap[] {
  const gaps: FairValueGap[] = [];
  for (let index = 2; index < bars.length; index++) {
    const first = bars[index - 2];
    const third = bars[index];
    const direction: Direction | null = third.low > first.high ? 'up' : third.high < first.low ? 'down' : null;
    if (!direction) continue;
    const top = direction === 'up' ? third.low : first.low;
    const bottom = direction === 'up' ? first.high : third.high;
    const size = top - bottom;
    if (size < GAP_MIN_ATR * atrs[index - 1]) continue;
    let deepest = direction === 'up' ? top : bottom;
    for (let later = index + 1; later < bars.length; later++) deepest = direction === 'up' ? Math.min(deepest, bars[later].low) : Math.max(deepest, bars[later].high);
    const filled = Math.min(1, (direction === 'up' ? top - deepest : deepest - bottom) / size);
    if (filled < 1) gaps.push({ direction, time: bars[index - 1].time, top, bottom, sizeAtr: size / atrs[index - 1], filled });
  }
  const distance = (gap: FairValueGap) => (close > gap.top ? close - gap.top : close < gap.bottom ? gap.bottom - close : 0);
  return gaps.sort((first, second) => distance(first) - distance(second)).slice(0, MAX_GAPS);
}

// Equal highs or lows nothing has traded through since: where stops are likely to rest.
export function liquidityPools(bars: readonly Bar[], pivots: readonly Pivot[], atr: number, close: number): LiquidityPool[] {
  const pools: LiquidityPool[] = [];
  for (const kind of ['high', 'low'] as const) {
    const swings = pivots.filter((pivot) => pivot.kind === kind);
    const used = new Set<Pivot>();
    for (const swing of [...swings].reverse()) {
      if (used.has(swing)) continue;
      const cluster = swings.filter((other) => !used.has(other) && Math.abs(other.price - swing.price) <= POOL_ATR * atr);
      if (cluster.length < 2) continue;
      cluster.forEach((member) => used.add(member));
      const price = kind === 'high' ? Math.max(...cluster.map((member) => member.price)) : Math.min(...cluster.map((member) => member.price));
      const latest = Math.max(...cluster.map((member) => member.index));
      const isTaken = bars.slice(latest + 1).some((bar) => (kind === 'high' ? bar.high > price : bar.low < price));
      if (isTaken) continue;
      pools.push({ side: kind === 'high' ? 'buy' : 'sell', lastTime: bars[latest].time, price, touches: cluster.length, distanceAtr: Math.abs(price - close) / atr });
    }
  }
  const nearest = (side: LiquidityPool['side']) => pools.filter((pool) => pool.side === side).sort((first, second) => first.distanceAtr - second.distanceAtr).slice(0, MAX_POOLS_PER_SIDE);
  return [...nearest('buy'), ...nearest('sell')];
}

// The latest major swing high and low, stretched to any price beyond them since: the range price
// is trading in, and whether it sits high (premium) or low (discount) in it.
function dealingRange(bars: readonly Bar[], pivots: readonly Pivot[], close: number): DealingRange | null {
  const lastHigh = [...pivots].reverse().find((pivot) => pivot.kind === 'high');
  const lastLow = [...pivots].reverse().find((pivot) => pivot.kind === 'low');
  if (!lastHigh || !lastLow) return null;
  let high = lastHigh.index;
  let low = lastLow.index;
  for (let index = Math.min(high, low); index < bars.length; index++) {
    if (bars[index].high > bars[high].high) high = index;
    if (bars[index].low < bars[low].low) low = index;
  }
  const span = bars[high].high - bars[low].low;
  if (!(span > 0)) return null;
  const position = Math.min(1, Math.max(0, (close - bars[low].low) / span));
  return { highTime: bars[high].time, lowTime: bars[low].time, high: bars[high].high, low: bars[low].low, position, zone: position > 0.55 ? 'premium' : position < 0.45 ? 'discount' : 'equilibrium' };
}

// With since, events and legs cover that period (events from it on, up to a cap) rather than the
// latest few; the bars before it still count, so swings and trend are known when it starts.
export function readStructure(bars: readonly Bar[], since: number | null = null): StructureReading | null {
  if (bars.length < MIN_BARS) return null;
  const atrs = atrSeries(bars);
  const last = bars[bars.length - 1];
  const atr = atrs[atrs.length - 1];
  const pivotsBy = new Map(structureDegrees.map((degree) => [degree.key, findPivots(bars, atrs, degree.reversalAtr)]));
  const degrees = structureDegrees.map((degree): DegreeReading => {
    const pivots = pivotsBy.get(degree.key) ?? [];
    const legs = legsOf(bars, atrs, pivots);
    const { events, trend, invalidation, continuation } = structureEvents(bars, atrs, pivots);
    const inPeriod = since === null ? events : events.filter((item) => item.time >= since);
    const shownEvents = inPeriod.slice(since === null ? -degree.events : -MAX_PERIOD_EVENTS);
    const shownLegs = since === null ? legs.slice(-degree.legs) : legs.filter((item) => item.endTime >= since).slice(-MAX_PERIOD_LEGS);
    return { degree: degree.key, reversalAtr: degree.reversalAtr, trend, legs: shownLegs, events: shownEvents, eventsLeftOut: since === null ? 0 : inPeriod.length - shownEvents.length, invalidation, continuation, momentum: momentumRead(legs) };
  });
  return {
    time: last.time,
    atr,
    close: last.close,
    degrees,
    range: dealingRange(bars, pivotsBy.get('major') ?? [], last.close),
    gaps: fairValueGaps(bars, atrs, last.close),
    liquidity: liquidityPools(bars, pivotsBy.get('minor') ?? [], atr, last.close),
  };
}
