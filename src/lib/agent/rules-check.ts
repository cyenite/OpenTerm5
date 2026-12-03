import { isBrokerSymbol } from '../../../shared/feeds';
import { archiveRows } from '../archive-history';
import { knownScope, MeasureError, prepare, simulate, type DayWindow, type MeasureRequest } from '../conditions/measure';
import type { Tape, TradingDay } from '../conditions/model';
import type { ExpressionScope } from '../conditions/expression';
import { buildTape } from '../conditions/tape';
import { chartToUtc } from '../market-sessions';
import { session } from '../session';
import { watchFrames, type WatchFrame } from '../watch/watch-model';
import type { RuleTrade } from './honesty-model';
import { cachedBrokerClock } from './tool-support';

// A strategy's clear rules as conditions, traded mechanically on the archive's bars: long when one
// condition holds, short when another does, the first of the day taking the day's one trade, entered
// at the next bar's open and out at the stop, the target or the day's end (or holdDays later).

export interface RulesSpec {
  readonly long: string | null;
  readonly short: string | null;
  readonly stop: string;
  readonly symbol: string;
  readonly target: string | null;
  readonly holdDays: number;
  readonly costPips: number;
  readonly shortStop: string | null;
  readonly timeframe: WatchFrame;
  readonly shortTarget: string | null;
}

export interface RulesRun {
  readonly trades: readonly RuleTrade[];
  readonly lastDay: number;
  readonly skipped: number;
  readonly firstDay: number;
}

interface Built {
  readonly tape: Tape;
  readonly known: ExpressionScope;
}

const tapes = new Map<string, Promise<Built>>();

// A pip: the fourth decimal for a five-digit quote, the second for a three-digit one, else the point.
export function pipSize(digits: number): number {
  return digits === 5 || digits === 3 ? 10 ** -(digits - 1) : 10 ** -digits;
}

export function defaultCostPips(symbol: string): number {
  const spec = session.get().symbols[symbol];
  if (!spec?.spread || !spec.point) return 1;
  return Math.round((spec.spread * spec.point) / pipSize(spec.digits) * 10) / 10;
}

export function tapeOf(symbol: string, timeframe: WatchFrame): Promise<Built> {
  const key = `${symbol}|${timeframe}`;
  const known = tapes.get(key);
  if (known) return known;
  const built = (async (): Promise<Built> => {
    const seconds = watchFrames.find((frame) => frame.key === timeframe)!.seconds;
    const rows = await archiveRows(symbol, seconds);
    if (!rows?.length) throw new MeasureError(`The bar history holds no ${symbol} bars; download them with history first.`);
    const clock = isBrokerSymbol(symbol) ? await cachedBrokerClock() : null;
    const tape = buildTape(rows, seconds, (time) => (clock ? chartToUtc(clock, time * 1000) / 1000 : time));
    return { tape, known: knownScope(tape) };
  })();
  tapes.set(key, built);
  built.catch(() => tapes.delete(key));
  return built;
}

export function runRules(built: Built, spec: RulesSpec, window: DayWindow = {}): RulesRun {
  const { tape, known } = built;
  if (!spec.long && !spec.short) throw new MeasureError('Give the long condition, the short one, or both.');
  const symbolSpec = session.get().symbols[spec.symbol];
  const cost = spec.costPips * pipSize(symbolSpec?.digits ?? 5);
  const request = (side: 'long' | 'short', when: string): MeasureRequest => ({
    when,
    then: null,
    side,
    stop: side === 'short' ? spec.shortStop ?? spec.stop : spec.stop,
    target: side === 'short' ? spec.shortTarget ?? spec.target : spec.target,
    cost,
    holdDays: spec.holdDays,
  });
  const scopes = { known, outcome: known };
  const longs = spec.long ? prepare(tape, request('long', spec.long), scopes, window) : null;
  const shorts = spec.short ? prepare(tape, request('short', spec.short), scopes, window) : null;
  const sample = (longs ?? shorts)!.sample;
  // The first condition to hold on a day takes it.
  const longDays = new Map<TradingDay, number>();
  const shortDays = new Map<TradingDay, number>();
  for (const day of sample) {
    const long = longs?.eventOf.get(day);
    const short = shorts?.eventOf.get(day);
    if (long !== undefined && (short === undefined || long <= short)) longDays.set(day, long);
    else if (short !== undefined) shortDays.set(day, short);
  }
  const ran = [
    ...(spec.long ? [simulate(tape, longDays, request('long', spec.long), known)] : []),
    ...(spec.short ? [simulate(tape, shortDays, request('short', spec.short), known)] : []),
  ];
  const trades = ran.flatMap((result) => result.trades.map((trade): RuleTrade => ({ day: result.dayOf(trade), time: trade.openTime, side: trade.side, r: trade.r })));
  return {
    trades: trades.sort((first, second) => first.time - second.time),
    lastDay: sample[sample.length - 1].day,
    skipped: ran.reduce((sum, result) => sum + result.skipped, 0),
    firstDay: sample[0].day,
  };
}

// The trading day a chart time falls on, read from the tape so the AI's trades and the rules' agree.
export function tradingDayAt(tape: Tape, time: number): number | null {
  let low = 0;
  let high = tape.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (tape.time[middle] * 1000 <= time) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found < 0 ? null : tape.days[tape.day[found]]?.day ?? null;
}
