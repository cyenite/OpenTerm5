import type { Bar } from '@meridian/charts';
import { researchStats, systemQuality } from '../agent/backtest-research';
import { simulateSignals, type SignalTrade } from '../agent/signal-backtest';
import { compileExpression, ExpressionError, type CompiledExpression, type ExpressionScope, type Reader } from './expression';
import { frameOf, frameTimeframes, levelsOf, type TapeLevels } from './levels';
import { tapePhases, type Tape, type TapeOutcomes, type TradingDay } from './model';
import { exitWords, MAX_HOLD_DAYS, type SetupEvidence } from '../../../shared/study';
import { binomialTwoSided, oneSampleT, type TTest } from './statistics';

const Z = 1.96;
const FOLDS = 3;
const DAY_MS = 86_400_000;
const DAY_START = 17 * 60;
export const R_TARGET = /^\s*(\d+(?:\.\d+)?)\s*R\s*$/i;

export const weekdayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

// Names whose values are only known after the bar; `when`, `stop` and `target` may not use them.
export const outcomeNames = ['up30', 'down30', 'up60', 'down60', 'up120', 'down120', 'upToClose', 'downToClose', 'closeChange', 'final.high', 'final.low', 'final.close', 'newYork.high', 'newYork.low'] as const;

const seriesNames = ['open', 'high', 'low', 'close', 'volume', 'range', 'body', 'atr'] as const;
// Saty ATR levels as fractions of the ATR from the last close: the trigger, the golden gate and the full ATR.
const satyLevels = [
  { key: 'trigger', ratio: 0.236 },
  { key: 'golden', ratio: 0.618 },
  { key: 'full', ratio: 1 },
] as const;
const satyNames = ['saty.close', 'saty.atr', 'saty.week.close', 'saty.week.atr', ...satyLevels.flatMap((level) => [`saty.${level.key}Up`, `saty.${level.key}Down`])];
// Names that hold one value for the whole day, so `then` can also be read on every day as a baseline.
const dayLevelNames = new Set(['weekday', 'dayAtr', 'day.open', 'asia.high', 'asia.low', 'london.high', 'london.low', 'prev.high', 'prev.low', 'prev.close', 'prevWeek.high', 'prevWeek.low', 'final.high', 'final.low', 'final.close', 'newYork.high', 'newYork.low', ...satyNames]);

export class MeasureError extends Error {}

export interface MeasureRequest {
  readonly when: string;
  readonly then: string | null;
  readonly side: 'long' | 'short' | null;
  readonly stop: string | null;
  readonly target: string | null;
  // Spread and commission in price, charged once per trade.
  readonly cost: number;
  // Trading days a trade may be held after the day it enters: 0 is a day trade, out by that day's last bar.
  readonly holdDays: number;
}

export interface Rate {
  readonly n: number;
  readonly hits: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
}

export interface Spread {
  readonly n: number;
  readonly mean: number;
  readonly p25: number;
  readonly p50: number;
  readonly p75: number;
}

export interface Fold {
  readonly lastDay: number;
  readonly firstDay: number;
  readonly days: number;
  readonly events: number;
  readonly value: number;
  readonly count: number;
}

export interface TradeSummary {
  readonly sqn: number | null;
  readonly count: number;
  readonly skipped: number;
  // Events that came while a trade held over days was still open.
  readonly overlapping: number;
  readonly winRate: number | null;
  readonly medianR: number | null;
  readonly averageR: number | null;
  readonly profitFactor: number | null;
  readonly reasons: Readonly<Record<string, number>>;
  readonly folds: readonly Fold[];
  // Is the average R different from zero, with a 95% interval on it?
  readonly test: TTest | null;
}

// Where a measurement stands among every test tried on the same market: q-values from
// Benjamini-Hochberg over all of them, so a result found among many tries is judged as one.
export interface Standing {
  readonly tests: number;
  readonly thenQ: number | null;
  readonly tradeQ: number | null;
  readonly conditions: number;
}

export interface Measurement {
  readonly days: number;
  readonly lastDay: number;
  readonly firstDay: number;
  readonly events: Rate;
  readonly eventTime: number;
  readonly eventPhases: readonly number[];
  readonly thenType: 'number' | 'boolean' | null;
  readonly thenRate: Rate | null;
  readonly thenSpread: Spread | null;
  readonly baseline: number | null;
  readonly thenFolds: readonly Fold[];
  readonly trades: TradeSummary | null;
  // A rate against the all-days rate (exact binomial), a number's mean against zero (t test).
  readonly thenP: number | null;
  readonly thenMean: TTest | null;
}

const at = (column: ArrayLike<number>): Reader => (index) => (index >= 0 && index < column.length ? column[index] : Number.NaN);

function dayReader(tape: Tape, field: (day: TradingDay) => number): Reader {
  return (index) => {
    const day = tape.days[tape.day[index]];
    return day ? field(day) : Number.NaN;
  };
}

// Columns of the tape's levels, worked out the first time a condition reads one.
function levelReader(tape: Tape, pick: (levels: TapeLevels) => Float64Array): Reader {
  let column: Float64Array | null = null;
  return (index) => {
    column ??= pick(levelsOf(tape));
    return index >= 0 && index < column.length ? column[index] : Number.NaN;
  };
}

// What a trader knows at the bar.
export function knownScope(tape: Tape): ExpressionScope {
  const level = (pick: (levels: TapeLevels) => Float64Array) => levelReader(tape, pick);
  const satyClose = level((levels) => levels.satyClose);
  const satyAtr = level((levels) => levels.satyAtr);
  const low = at(tape.low);
  const open = at(tape.open);
  const high = at(tape.high);
  const close = at(tape.close);
  const minute = at(tape.minute);
  const values: Record<string, Reader> = {
    open,
    high,
    low,
    close,
    volume: at(tape.volume),
    range: (index) => high(index) - low(index),
    body: (index) => Math.abs(close(index) - open(index)),
    atr: at(tape.atr),
    nyTime: (index) => (minute(index) + DAY_START) % 1440,
    minute,
    phase: at(tape.phase),
    weekday: dayReader(tape, (day) => day.weekday),
    dayAtr: dayReader(tape, (day) => day.atr),
    'day.open': at(tape.dayOpen),
    'day.high': at(tape.dayHigh),
    'day.low': at(tape.dayLow),
    'asia.high': at(tape.asiaHigh),
    'asia.low': at(tape.asiaLow),
    'london.high': at(tape.londonHigh),
    'london.low': at(tape.londonLow),
    'prev.high': dayReader(tape, (day) => day.previousHigh),
    'prev.low': dayReader(tape, (day) => day.previousLow),
    'prev.close': dayReader(tape, (day) => day.previousClose),
    'prevWeek.high': dayReader(tape, (day) => day.previousWeekHigh),
    'prevWeek.low': dayReader(tape, (day) => day.previousWeekLow),
    vwap: level((levels) => levels.vwap),
    'vwap.sd': level((levels) => levels.vwapSd),
    'vwap.week': level((levels) => levels.vwapWeek),
    'vwap.london': level((levels) => levels.vwapLondon),
    'vwap.newYork': level((levels) => levels.vwapNewYork),
    'saty.close': satyClose,
    'saty.atr': satyAtr,
    'saty.week.close': level((levels) => levels.satyWeekClose),
    'saty.week.atr': level((levels) => levels.satyWeekAtr),
  };
  for (const { key, ratio } of satyLevels) {
    values[`saty.${key}Up`] = (index) => satyClose(index) + ratio * satyAtr(index);
    values[`saty.${key}Down`] = (index) => satyClose(index) - ratio * satyAtr(index);
  }
  const constants = Object.fromEntries([...tapePhases.map((phase, index) => [phase.key, index]), ...weekdayNames.map((name, index) => [name, index])]);
  const frames = Object.fromEntries(frameTimeframes.map((timeframe) => [timeframe.key, () => frameOf(tape, timeframe.key)]));
  return { values, series: new Set(seriesNames), constants, frames };
}

// Adds what is known only afterwards, for `then`.
export function outcomeScope(tape: Tape, outcomes: TapeOutcomes): ExpressionScope {
  const known = knownScope(tape);
  const newYork = tapePhases.findIndex((phase) => phase.key === 'newYork');
  const values: Record<(typeof outcomeNames)[number], Reader> = {
    up30: at(outcomes.up30),
    down30: at(outcomes.down30),
    up60: at(outcomes.up60),
    down60: at(outcomes.down60),
    up120: at(outcomes.up120),
    down120: at(outcomes.down120),
    upToClose: at(outcomes.upToClose),
    downToClose: at(outcomes.downToClose),
    closeChange: at(outcomes.closeChange),
    'final.high': dayReader(tape, (day) => day.high),
    'final.low': dayReader(tape, (day) => day.low),
    'final.close': dayReader(tape, (day) => day.close),
    'newYork.high': dayReader(tape, (day) => day.phases[newYork]?.high ?? Number.NaN),
    'newYork.low': dayReader(tape, (day) => day.phases[newYork]?.low ?? Number.NaN),
  };
  return { ...known, values: { ...known.values, ...values } };
}

export function compileKnown(label: string, source: string, scope: ExpressionScope): CompiledExpression {
  try {
    return compileExpression(source, scope);
  } catch (error) {
    if (!(error instanceof ExpressionError)) throw error;
    // An outcome name may also come under another market's symbol, as in "GBPUSD.up60".
    const used = outcomeNames.find((name) => new RegExp(`(^|[^\\w.])([A-Za-z][A-Za-z0-9_]*\\.)?${name.replace('.', '\\.')}($|[^\\w.])`).test(source));
    throw new MeasureError(used ? `${label} cannot use "${used}": it is only known after the bar. Outcomes belong in then.` : `${label}: ${error.message}`);
  }
}

function compileThen(source: string, scope: ExpressionScope): CompiledExpression {
  try {
    return compileExpression(source, scope);
  } catch (error) {
    if (error instanceof ExpressionError) throw new MeasureError(`then: ${error.message}`);
    throw error;
  }
}

export function wilson(hits: number, n: number): Rate {
  if (n === 0) return { n, hits, rate: Number.NaN, low: Number.NaN, high: Number.NaN };
  const rate = hits / n;
  const scale = 1 + (Z * Z) / n;
  const centre = (rate + (Z * Z) / (2 * n)) / scale;
  const half = (Z * Math.sqrt((rate * (1 - rate)) / n + (Z * Z) / (4 * n * n))) / scale;
  return { n, hits, rate, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

function percentile(sorted: readonly number[], fraction: number): number {
  if (!sorted.length) return Number.NaN;
  const position = fraction * (sorted.length - 1);
  const below = Math.floor(position);
  return sorted[below] + (sorted[Math.ceil(position)] - sorted[below]) * (position - below);
}

function spreadOf(values: readonly number[]): Spread {
  const sorted = [...values].sort((left, right) => left - right);
  const mean = sorted.length ? sorted.reduce((sum, value) => sum + value, 0) / sorted.length : Number.NaN;
  return { n: sorted.length, mean, p25: percentile(sorted, 0.25), p50: percentile(sorted, 0.5), p75: percentile(sorted, 0.75) };
}

export function foldsOf(days: readonly TradingDay[]): TradingDay[][] {
  const size = Math.ceil(days.length / FOLDS);
  return Array.from({ length: FOLDS }, (_, fold) => days.slice(fold * size, (fold + 1) * size)).filter((fold) => fold.length);
}

// Events are the first bar of each complete day (with a 14-day average range) where `when` holds.
// `then` is read at that bar; a trade enters at the next bar's open and leaves by the last bar of the
// day, or of the day `holdDays` trading days on.
export interface MeasureScopes {
  readonly known: ExpressionScope;
  readonly outcome: ExpressionScope;
}

export interface Prepared {
  readonly known: ExpressionScope;
  readonly then: CompiledExpression | null;
  readonly sample: readonly TradingDay[];
  readonly eventOf: ReadonlyMap<TradingDay, number>;
  readonly isKnown: (index: number) => boolean;
  readonly thenAt: (day: TradingDay, eventOf?: ReadonlyMap<TradingDay, number>) => number;
}

// Which days count: from a trading day on, and before another (the exam's months, or the study's).
export interface DayWindow {
  readonly from?: number;
  readonly until?: number;
}

// The sample, each day's event bar, and `then` read at an event (NaN when a name it uses is unknown).
export function prepare(tape: Tape, request: MeasureRequest, scopes: MeasureScopes, window: DayWindow = {}): Prepared {
  const { known } = scopes;
  const when = compileKnown('when', request.when, known);
  if (when.type !== 'boolean') throw new MeasureError('when must be true or false, such as "close > asia.high".');
  const then = request.then ? compileThen(request.then, scopes.outcome) : null;
  const sample = tape.days.filter((day) => day.isComplete && Number.isFinite(day.atr) && day.atr > 0 && day.day >= (window.from ?? -Infinity) && day.day < (window.until ?? Infinity));
  if (!sample.length) throw new MeasureError('There are no complete days with a 14-day average range to measure.');
  const eventOf = new Map<TradingDay, number>();
  for (const day of sample) {
    for (let index = day.first; index <= day.last; index++) {
      if (when.evaluate(index) !== 1) continue;
      eventOf.set(day, index);
      break;
    }
  }
  const thenReaders = then ? then.names.map((name) => scopes.outcome.values[name]).filter((reader): reader is Reader => !!reader) : [];
  const isKnown = (index: number) => thenReaders.every((reader) => !Number.isNaN(reader(index)));
  const thenAt = (day: TradingDay, events: ReadonlyMap<TradingDay, number> = eventOf) => {
    const index = events.get(day);
    return then && index !== undefined && isKnown(index) ? then.evaluate(index) : Number.NaN;
  };
  return { known, then, sample, eventOf, isKnown, thenAt };
}

// `scopes` defaults to the tape's own names; callers add other markets' names to them.
export function measure(tape: Tape, outcomes: TapeOutcomes, request: MeasureRequest, scopes: MeasureScopes = { known: knownScope(tape), outcome: outcomeScope(tape, outcomes) }, window: DayWindow = {}): Measurement {
  const { known, then, sample, eventOf, isKnown, thenAt } = prepare(tape, request, scopes, window);
  const events = [...eventOf.values()];
  const eventPhases = tapePhases.map((_, phase) => (events.length ? events.filter((index) => tape.phase[index] === phase).length / events.length : Number.NaN));
  // The median is taken in minutes since the day began, so it does not wrap at midnight.
  const eventMinute = percentile(events.map((index) => tape.minute[index]).sort((left, right) => left - right), 0.5);
  const eventTime = Number.isNaN(eventMinute) ? Number.NaN : (eventMinute + DAY_START) % 1440;
  const isDayLevel = !!then && then.names.every((name) => dayLevelNames.has(name) || name in known.constants);
  const baselineValues = then && then.type === 'boolean' && isDayLevel ? sample.filter((day) => isKnown(day.last)).map((day) => then.evaluate(day.last)) : [];
  const thenValues = sample.map((day) => thenAt(day)).filter((value) => !Number.isNaN(value));
  const thenMean = then?.type === 'number' ? oneSampleT(thenValues, 0) : null;
  const thenFolds = then ? foldsOf(sample).map((days): Fold => {
    const values = days.map((day) => thenAt(day)).filter((value) => !Number.isNaN(value));
    const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : Number.NaN;
    return { lastDay: days[days.length - 1].day, firstDay: days[0].day, days: days.length, events: days.filter((day) => eventOf.has(day)).length, value: mean, count: values.length };
  }) : [];
  return {
    days: sample.length,
    lastDay: sample[sample.length - 1].day,
    firstDay: sample[0].day,
    events: wilson(events.length, sample.length),
    eventTime,
    eventPhases,
    thenType: then?.type ?? null,
    thenRate: then?.type === 'boolean' ? wilson(thenValues.filter((value) => value === 1).length, thenValues.length) : null,
    thenSpread: then?.type === 'number' ? spreadOf(thenValues) : null,
    baseline: baselineValues.length ? baselineValues.filter((value) => value === 1).length / baselineValues.length : null,
    thenFolds,
    trades: request.side ? tradesOf(tape, sample, eventOf, request, known) : null,
    thenP: then?.type === 'boolean' && baselineValues.length && thenValues.length ? binomialTwoSided(thenValues.filter((value) => value === 1).length, thenValues.length, baselineValues.filter((value) => value === 1).length / baselineValues.length) : thenMean?.p ?? null,
    thenMean,
  };
}

const barCache = new WeakMap<Tape, Bar[]>();

// The simulator reads bar objects; building 100,000 of them for every group a miner compares is the
// slow part, so they are built once per tape.
function barsOf(tape: Tape): Bar[] {
  let bars = barCache.get(tape);
  if (!bars) {
    bars = Array.from({ length: tape.length }, (_, index) => ({ time: tape.time[index] * 1000, open: tape.open[index], high: tape.high[index], low: tape.low[index], close: tape.close[index], volume: tape.volume[index] }));
    barCache.set(tape, bars);
  }
  return bars;
}

export interface Simulated {
  readonly trades: readonly SignalTrade[];
  readonly skipped: number;
  readonly overlapping: number;
  readonly dayOf: (trade: SignalTrade) => number;
}

export function simulate(tape: Tape, eventOf: ReadonlyMap<TradingDay, number>, request: MeasureRequest, known: ExpressionScope): Simulated {
  if (!request.stop) throw new MeasureError('A trade needs a stop: a price known at the bar, such as "asia.low - 0.1 * dayAtr".');
  if (!Number.isInteger(request.holdDays) || request.holdDays < 0 || request.holdDays > MAX_HOLD_DAYS) throw new MeasureError(`holdDays is a whole number of trading days from 0 (a day trade) to ${MAX_HOLD_DAYS}.`);
  const stop = compileKnown('stop', request.stop, known);
  const rMultiple = request.target ? R_TARGET.exec(request.target) : null;
  const target = request.target && !rMultiple ? compileKnown('target', request.target, known) : null;
  if (stop.type !== 'number' || target?.type === 'boolean') throw new MeasureError('stop and target are prices, such as "asia.low" or "close + 2 * atr", or a target such as "2R".');
  const bars = barsOf(tape);
  const isLong = request.side === 'long';
  const rules = { stop: null, cost: request.cost, maxBars: null, targetR: rMultiple ? Number(rMultiple[1]) : null, direction: request.side!, isExitOnOpposite: false };
  const trades: SignalTrade[] = [];
  const dayAtOpen = new Map<number, number>();
  let skipped = 0;
  let overlapping = 0;
  // One trade at a time: an event while the last trade is still open is passed over, as a trader holding one would.
  let free = 0;
  for (const [day, index] of [...eventOf].sort((left, right) => left[1] - right[1])) {
    const last = tape.days[tape.day[index] + request.holdDays];
    // The entry bar and the bar the trade leaves on must both come before the last day's final bar.
    if (!last || index > last.last - 2) {
      skipped++;
      continue;
    }
    if (index < free) {
      overlapping++;
      continue;
    }
    const stopPrice = stop.evaluate(index);
    const targetPrice = target ? target.evaluate(index) : Number.NaN;
    const entry = tape.open[index + 1];
    const isWrongSide = isLong ? !(stopPrice < entry) : !(stopPrice > entry);
    if (Number.isNaN(stopPrice) || isWrongSide) {
      skipped++;
      continue;
    }
    const exit = last.last - 1;
    const signal = [true];
    const exits = new Array<boolean>(exit - index + 1).fill(false);
    exits[exit - index] = true;
    const levels = { stops: [stopPrice], targets: [Number.isNaN(targetPrice) ? null : targetPrice], exits };
    const [trade] = simulateSignals(bars.slice(index, exit + 2), isLong ? signal : [], isLong ? [] : signal, rules, levels);
    if (!trade) {
      skipped++;
      continue;
    }
    trades.push(trade);
    dayAtOpen.set(trade.openTime, day.day);
    free = index + trade.barsHeld;
  }
  return { trades, skipped, overlapping, dayOf: (trade) => dayAtOpen.get(trade.openTime) ?? Number.NaN };
}

function tradesOf(tape: Tape, sample: readonly TradingDay[], eventOf: ReadonlyMap<TradingDay, number>, request: MeasureRequest, known: ExpressionScope): TradeSummary {
  const { trades, skipped, overlapping, dayOf } = simulate(tape, eventOf, request, known);
  const stats = researchStats(trades);
  const reasons: Record<string, number> = {};
  for (const trade of trades) reasons[trade.reason] = (reasons[trade.reason] ?? 0) + 1;
  const folds = foldsOf(sample).map((days): Fold => {
    const inFold = trades.filter((trade) => {
      const day = dayOf(trade);
      return day >= days[0].day && day <= days[days.length - 1].day;
    });
    const mean = inFold.length ? inFold.reduce((sum, trade) => sum + trade.r, 0) / inFold.length : Number.NaN;
    return { lastDay: days[days.length - 1].day, firstDay: days[0].day, days: days.length, events: inFold.length, value: mean, count: inFold.length };
  });
  return {
    sqn: systemQuality(trades.map((trade) => trade.r)),
    count: trades.length,
    skipped,
    overlapping,
    winRate: stats.winRate === null ? null : stats.winRate / 100,
    medianR: stats.medianR,
    averageR: stats.averageR,
    profitFactor: stats.profitFactor,
    reasons,
    folds,
    test: oneSampleT(trades.map((trade) => trade.r), 0),
  };
}

const date = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const percent = (value: number) => (Number.isNaN(value) ? 'n/a' : `${Math.round(value * 100)}%`);
const fixed = (value: number | null, digits = 2) => (value === null || Number.isNaN(value) ? 'n/a' : value.toFixed(digits));
const signedR = (value: number | null) => (value === null || Number.isNaN(value) ? 'n/a' : `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`);
const clock = (minutes: number) => (Number.isNaN(minutes) ? 'n/a' : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes % 60)).padStart(2, '0')}`);
const interval = (rate: Rate) => `95% ${percent(rate.low)} to ${percent(rate.high)}`;

// How many periods lean the same way as the whole sample, counted here so no reader has to judge it.
export function agreeingPeriods(values: readonly number[], reference: number, overall: number): number {
  if (Number.isNaN(overall) || overall === reference) return 0;
  return values.filter((value) => (overall > reference ? value > reference : value < reference)).length;
}

function agreement(values: readonly number[], reference: number, overall: number, above: string, below: string): string {
  if (Number.isNaN(overall) || overall === reference) return '';
  return `; ${overall > reference ? above : below} in ${agreeingPeriods(values, reference, overall)} of ${values.length} periods`;
}

// The numbers a book keeps for a measurement: the outcome that matters (a trade's R, then's rate or mean,
// or how often the setup happens at all), its interval, p and q, and how many periods agree.
export function evidenceOf(measurement: Measurement, standing: Standing, text: string, measuredAt: number): SetupEvidence {
  const base = { days: measurement.days, events: measurement.events.hits, tests: standing.tests, measuredAt, text };
  const trades = measurement.trades;
  if (trades) {
    const values = trades.folds.map((fold) => fold.value);
    return { ...base, metric: 'R', value: trades.averageR, low: trades.test?.low ?? null, high: trades.test?.high ?? null, p: trades.test?.p ?? null, q: standing.tradeQ, agreeing: agreeingPeriods(values, 0, trades.averageR ?? Number.NaN), periods: values.length };
  }
  const values = measurement.thenFolds.map((fold) => fold.value);
  if (measurement.thenRate) {
    const rate = measurement.thenRate;
    return { ...base, metric: 'rate', value: rate.rate, low: rate.low, high: rate.high, p: measurement.thenP, q: standing.thenQ, agreeing: measurement.baseline === null ? 0 : agreeingPeriods(values, measurement.baseline, rate.rate), periods: values.length };
  }
  if (measurement.thenSpread) {
    const mean = measurement.thenMean;
    return { ...base, metric: 'mean', value: measurement.thenSpread.mean, low: mean?.low ?? null, high: mean?.high ?? null, p: measurement.thenP, q: standing.thenQ, agreeing: agreeingPeriods(values, 0, measurement.thenSpread.mean), periods: values.length };
  }
  return { ...base, metric: 'events', value: measurement.events.rate, low: measurement.events.low, high: measurement.events.high, p: null, q: null, agreeing: 0, periods: 0 };
}

const pValue = (p: number) => (p < 0.001 ? 'p < 0.001' : `p ${p.toFixed(3)}`);

function significance(p: number | null, q: number | null, against: string): string {
  if (p === null || Number.isNaN(p)) return '';
  const verdict = q === null || Number.isNaN(q) ? '' : `, q ${q.toFixed(3)}: ${q <= 0.1 ? 'a discovery' : 'not a discovery'} at a 10% false discovery rate`;
  return `; ${pValue(p)} against ${against}${verdict}`;
}

export function describeMeasurement(measurement: Measurement, request: MeasureRequest, standing: Standing): string {
  const { events } = measurement;
  const lines = [
    `${measurement.days} complete days, ${date(measurement.firstDay)} to ${date(measurement.lastDay)}`,
    `When "${request.when}": on ${events.hits} of ${events.n} days (${percent(events.rate)}, ${interval(events)}); first bar at median ${clock(measurement.eventTime)} New York; ${tapePhases.map((phase, index) => `${phase.label} ${percent(measurement.eventPhases[index])}`).join(', ')}`,
  ];
  if (measurement.thenRate) {
    const rate = measurement.thenRate;
    const lift = measurement.baseline === null ? '' : `; on all days ${percent(measurement.baseline)}, so ${rate.rate - measurement.baseline >= 0 ? '+' : ''}${Math.round((rate.rate - measurement.baseline) * 100)} points`;
    lines.push(`Then "${request.then}": ${percent(rate.rate)} of ${rate.n} event days (${interval(rate)})${lift}${significance(measurement.thenP, standing.thenQ, 'the all-days rate')}`);
    const consistency = measurement.baseline === null ? '' : agreement(measurement.thenFolds.map((fold) => fold.value), measurement.baseline, rate.rate, 'above the all-days rate', 'below the all-days rate');
    lines.push(`  by period: ${measurement.thenFolds.map((fold) => `${date(fold.firstDay)} to ${date(fold.lastDay)} ${percent(fold.value)} (${fold.count})`).join(', ')}${consistency}`);
  }
  if (measurement.thenSpread) {
    const spread = measurement.thenSpread;
    const mean = measurement.thenMean;
    const meanInterval = mean ? ` (95% ${fixed(mean.low, 4)} to ${fixed(mean.high, 4)})` : '';
    lines.push(`Then "${request.then}" over ${spread.n} event days: mean ${fixed(spread.mean, 4)}${meanInterval}, quartiles ${fixed(spread.p25, 4)} / ${fixed(spread.p50, 4)} / ${fixed(spread.p75, 4)}${significance(measurement.thenP, standing.thenQ, 'zero')}`);
    const consistency = agreement(measurement.thenFolds.map((fold) => fold.value), 0, spread.mean, 'above zero', 'below zero');
    lines.push(`  by period: ${measurement.thenFolds.map((fold) => `${date(fold.firstDay)} to ${date(fold.lastDay)} mean ${fixed(fold.value, 4)} (${fold.count})`).join(', ')}${consistency}`);
  }
  const trades = measurement.trades;
  if (trades) {
    const reasons = Object.entries(trades.reasons).map(([reason, count]) => `${reason} ${count}`).join(', ');
    lines.push(`Trade ${request.side}, entry next bar's open, stop "${request.stop}"${request.target ? `, target "${request.target}"` : ''}, ${exitWords(request.holdDays)}, cost ${request.cost} in price per trade: ${trades.count} trades${trades.skipped ? ` (${trades.skipped} ${trades.skipped === 1 ? 'event' : 'events'} skipped: stop on the wrong side, unknown, or too late in the day${request.holdDays ? ' or the archive' : ''})` : ''}${trades.overlapping ? ` (${trades.overlapping} more came while a trade was still open)` : ''}; win ${percent(trades.winRate ?? Number.NaN)}, average ${signedR(trades.averageR)}${trades.test ? ` (95% ${signedR(trades.test.low)} to ${signedR(trades.test.high)})` : ''}, median ${signedR(trades.medianR)}, profit factor ${fixed(trades.profitFactor)}, SQN ${fixed(trades.sqn)}; exits ${reasons || 'none'}${significance(trades.test?.p ?? null, standing.tradeQ, 'zero')}`);
    const consistency = agreement(trades.folds.map((fold) => fold.value), 0, trades.averageR ?? Number.NaN, 'positive', 'negative');
    lines.push(`  by period: ${trades.folds.map((fold) => `${date(fold.firstDay)} to ${date(fold.lastDay)} ${signedR(fold.value)} (${fold.count})`).join(', ')}${consistency}`);
  }
  lines.push(`Tests on this market so far: ${standing.tests}, over ${standing.conditions} conditions. q judges this result among all of them: the more are tried, the likelier one looks good by chance.`);
  return lines.join('\n');
}
