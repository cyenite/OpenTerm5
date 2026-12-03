import type { Bar } from '@meridian/charts';
import { atrSeries, findPivots, type Pivot } from './structure';

// SMT divergence: two markets that normally move together (EURUSD and GBPUSD) or opposite
// (EURUSD and the dollar index) disagree at a swing, one making a new high or low the other does
// not confirm. Swings come from the base symbol; the other's extreme is taken around the same
// bars, mirrored when the two move opposite.

export type SwingMove = 'higher high' | 'lower high' | 'higher low' | 'lower low';

export interface SmtDivergence {
  readonly kind: 'bearish' | 'bullish';
  readonly time: number;
  readonly previousTime: number;
  readonly baseMove: SwingMove;
  readonly otherMove: SwingMove;
  readonly base: number;
  readonly other: number;
  readonly basePrevious: number;
  readonly otherPrevious: number;
}

export interface SmtReading {
  readonly bars: number;
  readonly correlation: number;
  readonly isInverse: boolean;
  readonly divergences: readonly SmtDivergence[];
}

const MIN_BARS = 30;
const WINDOW = 2;
const SWING_ATR = 1;
const MAX_DIVERGENCES = 12;

// Pearson correlation of bar-to-bar changes in close.
export function changeCorrelation(first: readonly Bar[], second: readonly Bar[]): number {
  const changes = (bars: readonly Bar[]) => bars.slice(1).map((bar, index) => bar.close - bars[index].close);
  const a = changes(first);
  const b = changes(second);
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const meanA = mean(a);
  const meanB = mean(b);
  let shared = 0;
  let spreadA = 0;
  let spreadB = 0;
  a.forEach((value, index) => {
    shared += (value - meanA) * (b[index] - meanB);
    spreadA += (value - meanA) ** 2;
    spreadB += (b[index] - meanB) ** 2;
  });
  return spreadA > 0 && spreadB > 0 ? shared / Math.sqrt(spreadA * spreadB) : 0;
}

function extremeAround(bars: readonly Bar[], index: number, isHigh: boolean): number {
  const window = bars.slice(Math.max(0, index - WINDOW), index + WINDOW + 1);
  return isHigh ? Math.max(...window.map((bar) => bar.high)) : Math.min(...window.map((bar) => bar.low));
}

function moveOf(isHigh: boolean, current: number, previous: number): SwingMove {
  if (isHigh) return current > previous ? 'higher high' : 'lower high';
  return current < previous ? 'lower low' : 'higher low';
}

export function smtDivergences(base: readonly Bar[], other: readonly Bar[], since: number | null = null): SmtReading | null {
  const byTime = new Map(other.map((bar) => [bar.time, bar]));
  const pairs = base.flatMap((bar) => {
    const match = byTime.get(bar.time);
    return match ? [[bar, match] as const] : [];
  });
  if (pairs.length < MIN_BARS) return null;
  const left = pairs.map(([bar]) => bar);
  const right = pairs.map(([, bar]) => bar);
  const correlation = changeCorrelation(left, right);
  const isInverse = correlation < 0;
  const pivots = findPivots(left, atrSeries(left), SWING_ATR);
  const divergences: SmtDivergence[] = [];
  for (const kind of ['high', 'low'] as const) {
    const swings = pivots.filter((pivot) => pivot.kind === kind);
    swings.slice(1).forEach((current, position) => {
      const previous: Pivot = swings[position];
      const isHigh = kind === 'high';
      // The other market's matching swing: its high at our high, or its low when the two move opposite.
      const isOtherHigh = isInverse ? !isHigh : isHigh;
      const otherPrevious = extremeAround(right, previous.index, isOtherHigh);
      const otherCurrent = extremeAround(right, current.index, isOtherHigh);
      const baseMove = moveOf(isHigh, current.price, previous.price);
      const otherMove = moveOf(isOtherHigh, otherCurrent, otherPrevious);
      const isBaseExtending = baseMove === 'higher high' || baseMove === 'lower low';
      const isOtherExtending = otherMove === 'higher high' || otherMove === 'lower low';
      if (isBaseExtending === isOtherExtending) return;
      divergences.push({ kind: isHigh ? 'bearish' : 'bullish', time: current.time, previousTime: previous.time, baseMove, otherMove, base: current.price, other: otherCurrent, basePrevious: previous.price, otherPrevious });
    });
  }
  const shown = divergences.filter((divergence) => since === null || divergence.time >= since).sort((first, second) => first.time - second.time);
  return { bars: pairs.length, correlation, isInverse, divergences: shown.slice(-MAX_DIVERGENCES) };
}
