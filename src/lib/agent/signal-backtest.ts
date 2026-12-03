import type { Bar } from '@meridian/charts';
import type { ResearchTrade } from './backtest-research';

// A fast, systematic test of entry signals over history. A signal is read at a bar's close and
// filled at the next bar's open, so nothing is known before it happened. Within a bar the stop is
// assumed to trade before the target, and a bar that opens past either fills at its open: both
// make results worse, never better.

export const signalDirections = [
  { key: 'both', label: 'Long and short' },
  { key: 'long', label: 'Long only' },
  { key: 'short', label: 'Short only' },
] as const;

export type SignalDirection = (typeof signalDirections)[number]['key'];

export const exitReasons = [
  { key: 'stop', label: 'Stop loss' },
  { key: 'target', label: 'Target' },
  { key: 'time', label: 'Time limit' },
  { key: 'opposite', label: 'Opposite signal' },
  { key: 'exit', label: 'Exit signal' },
  { key: 'end', label: 'End of data' },
] as const;

export type ExitReason = (typeof exitReasons)[number]['key'];

export type StopRule =
  | { readonly kind: 'atr'; readonly multiple: number; readonly period: number }
  | { readonly kind: 'percent'; readonly value: number }
  | { readonly kind: 'distance'; readonly value: number };

export interface SignalRules {
  // Null when every trade takes its stop from the script's levels.
  readonly stop: StopRule | null;
  // Spread and commission together, in price, charged once per trade.
  readonly cost: number;
  readonly maxBars: number | null;
  readonly targetR: number | null;
  readonly direction: SignalDirection;
  readonly isExitOnOpposite: boolean;
}

// Levels the signal script plots, read bar by bar: a stop and a target price taken at the signal
// bar (a level such as the previous close or a Fibonacci of the daily ATR), and bars that call for
// the way out (the end of the session). Each overrides the fixed rule where the script sets it.
export interface SignalLevels {
  readonly stops: readonly (number | null)[] | null;
  readonly targets: readonly (number | null)[] | null;
  readonly exits: readonly boolean[] | null;
}

export const noLevels: SignalLevels = { stops: null, targets: null, exits: null };

export interface SignalTrade extends ResearchTrade {
  readonly exit: number;
  readonly stop: number;
  readonly entry: number;
  readonly target: number | null;
  readonly maeR: number;
  readonly mfeR: number;
  readonly reason: ExitReason;
  readonly barsHeld: number;
}

// The mean true range of the `period` bars ending at each index; null until there are enough.
export function trueRanges(bars: readonly Bar[], period: number): (number | null)[] {
  const ranges = bars.map((bar, index) => (index ? Math.max(bar.high - bar.low, Math.abs(bar.high - bars[index - 1].close), Math.abs(bar.low - bars[index - 1].close)) : bar.high - bar.low));
  let total = 0;
  return ranges.map((range, index) => {
    total += range;
    if (index >= period) total -= ranges[index - period];
    return index >= period ? total / period : null;
  });
}

function stopDistance(rule: StopRule, bar: Bar, atr: number | null): number | null {
  if (rule.kind === 'atr') return atr === null ? null : atr * rule.multiple;
  if (rule.kind === 'percent') return bar.close * rule.value / 100;
  return rule.value;
}

const priceAt = (values: readonly (number | null)[] | null, index: number) => {
  const value = values?.[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

export function simulateSignals(bars: readonly Bar[], longs: readonly boolean[], shorts: readonly boolean[], rules: SignalRules, levels: SignalLevels = noLevels): SignalTrade[] {
  const atr = rules.stop?.kind === 'atr' ? trueRanges(bars, rules.stop.period) : [];
  const trades: SignalTrade[] = [];
  const canLong = rules.direction !== 'short';
  const canShort = rules.direction !== 'long';
  let index = 0;
  while (index < bars.length - 1) {
    const isLong = canLong && !!longs[index];
    const isShort = canShort && !!shorts[index];
    const sign = isLong ? 1 : -1;
    const opening = index + 1;
    const entry = bars[opening].open;
    const stopLevel = priceAt(levels.stops, index);
    // A level stop is measured from the actual entry; one on the wrong side of it skips the trade.
    const distance = isLong === isShort ? null : stopLevel !== null ? sign * (entry - stopLevel) : rules.stop ? stopDistance(rules.stop, bars[index], atr[index] ?? null) : null;
    if (distance === null || !(distance > 0)) {
      index++;
      continue;
    }
    const stop = entry - sign * distance;
    const targetLevel = priceAt(levels.targets, index);
    const target = targetLevel !== null && sign * (targetLevel - entry) > 0 ? targetLevel : rules.targetR === null ? null : entry + sign * rules.targetR * distance;
    const opposite = isLong ? shorts : longs;
    let exit = bars[bars.length - 1].close;
    let reason: ExitReason = 'end';
    let closing = bars.length - 1;
    let best = 0;
    let worst = 0;
    for (let at = opening; at < bars.length; at++) {
      const bar = bars[at];
      const favourable = sign > 0 ? bar.high - entry : entry - bar.low;
      const adverse = sign > 0 ? entry - bar.low : bar.high - entry;
      const isGap = at > opening;
      const isStopped = sign > 0 ? bar.low <= stop : bar.high >= stop;
      const isTargeted = target !== null && (sign > 0 ? bar.high >= target : bar.low <= target);
      if (isStopped) {
        exit = isGap && (sign > 0 ? bar.open < stop : bar.open > stop) ? bar.open : stop;
        reason = 'stop';
      } else if (isTargeted) {
        exit = isGap && (sign > 0 ? bar.open > target! : bar.open < target!) ? bar.open : target!;
        reason = 'target';
      } else if (rules.maxBars !== null && at - opening + 1 >= rules.maxBars) {
        exit = bar.close;
        reason = 'time';
      } else if (rules.isExitOnOpposite && opposite[at] && at + 1 < bars.length) {
        exit = bars[at + 1].open;
        reason = 'opposite';
      } else if (levels.exits?.[at] && at + 1 < bars.length) {
        exit = bars[at + 1].open;
        reason = 'exit';
      }
      best = Math.max(best, isStopped ? Math.min(favourable, Math.abs(entry - exit)) : favourable);
      worst = Math.max(worst, Math.min(adverse, distance));
      if (reason !== 'end') {
        closing = reason === 'opposite' || reason === 'exit' ? at + 1 : at;
        break;
      }
    }
    const r = (sign * (exit - entry) - rules.cost) / distance;
    trades.push({
      r,
      side: isLong ? 'buy' : 'sell',
      openTime: bars[opening].time,
      closeTime: bars[closing].time,
      exit,
      stop,
      entry,
      target,
      maeR: worst / distance,
      mfeR: best / distance,
      reason,
      barsHeld: closing - opening + 1,
    });
    // An opposite signal both closes the trade and may open the next one, at the same open.
    index = reason === 'opposite' ? closing - 1 : closing;
    if (reason === 'end') break;
  }
  return trades;
}

// A plot's values as signals: any bar where the plot is set and not zero.
export function plotSignals(values: readonly (number | null)[]): boolean[] {
  return values.map((value) => value !== null && Number.isFinite(value) && value !== 0);
}
