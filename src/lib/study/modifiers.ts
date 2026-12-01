import { compileKnown, foldsOf, MeasureError, prepare, simulate, type MeasureRequest, type MeasureScopes } from './measure';
import type { TradingDay } from './model';
import { fisherTwoSided, welchT } from './statistics';

export const MAX_MODIFIERS = 30;

export type ModifierMetric = 'rate' | 'mean' | 'R';

export interface ModifierEffect {
  readonly modifier: string;
  readonly withCount: number;
  readonly withoutCount: number;
  readonly withValue: number;
  readonly withoutValue: number;
  readonly difference: number;
  // The 95% interval on the difference, for means and R; null for rates.
  readonly low: number | null;
  readonly high: number | null;
  readonly p: number | null;
  readonly periods: number;
  readonly periodsAgreeing: number;
}

export interface ModifierStudy {
  readonly metric: ModifierMetric;
  readonly days: number;
  readonly events: number;
  readonly setupValue: number;
  readonly effects: readonly ModifierEffect[];
}

const mean = (values: readonly number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : Number.NaN);

function metricOf(request: MeasureRequest, thenType: 'number' | 'boolean' | null): ModifierMetric {
  if (request.side) return 'R';
  if (thenType === 'boolean') return 'rate';
  if (thenType === 'number') return 'mean';
  throw new MeasureError('Give then, or a trade (side and stop), to compare the setup with and without each modifier.');
}

// One setup against many filters: each filter is read at the setup's own event bar, so every event day
// is either with it or without it, and the two groups are compared on the setup's outcome (then's rate
// or mean, or a day trade's R).
export function measureModifiers(tape: Parameters<typeof prepare>[0], request: MeasureRequest, modifiers: readonly string[], scopes: MeasureScopes, limit = MAX_MODIFIERS): ModifierStudy {
  if (!modifiers.length || modifiers.length > limit) throw new MeasureError(`Give between 1 and ${limit} modifiers.`);
  const prepared = prepare(tape, request, scopes);
  const metric = metricOf(request, prepared.then?.type ?? null);
  // The outcome per event day for a set of events: then's value, or each trade's R.
  const outcomesOf = (events: ReadonlyMap<TradingDay, number>): Map<TradingDay, number> => {
    if (metric !== 'R') return new Map([...events.keys()].map((day) => [day, prepared.thenAt(day, events)] as const).filter(([, value]) => !Number.isNaN(value)));
    const { trades, dayOf } = simulate(tape, events, request, prepared.known);
    const byDay = new Map(prepared.sample.map((day) => [day.day, day] as const));
    return new Map(trades.map((trade) => [byDay.get(dayOf(trade))!, trade.r] as const).filter(([day]) => !!day));
  };
  const all = outcomesOf(prepared.eventOf);
  const folds = foldsOf(prepared.sample);
  const effects = modifiers.map((modifier): ModifierEffect => {
    const compiled = compileKnown(`modifier "${modifier}"`, modifier, prepared.known);
    if (compiled.type !== 'boolean') throw new MeasureError(`modifier "${modifier}" must be true or false.`);
    const withDays = new Map<TradingDay, number>();
    const withoutDays = new Map<TradingDay, number>();
    for (const [day, index] of prepared.eventOf) (compiled.evaluate(index) === 1 ? withDays : withoutDays).set(day, index);
    // Trades depend on which events are taken, so each group is simulated on its own.
    const withOutcomes = metric === 'R' ? outcomesOf(withDays) : new Map([...all].filter(([day]) => withDays.has(day)));
    const withoutOutcomes = metric === 'R' ? outcomesOf(withoutDays) : new Map([...all].filter(([day]) => withoutDays.has(day)));
    const withValues = [...withOutcomes.values()];
    const withoutValues = [...withoutOutcomes.values()];
    const withValue = mean(withValues);
    const withoutValue = mean(withoutValues);
    const difference = withValue - withoutValue;
    const hits = (values: readonly number[]) => values.filter((value) => value === 1).length;
    const test = metric === 'rate' ? null : welchT(withValues, withoutValues);
    const p = metric === 'rate' ? (withValues.length && withoutValues.length ? fisherTwoSided(hits(withValues), withValues.length - hits(withValues), hits(withoutValues), withoutValues.length - hits(withoutValues)) : null) : test?.p ?? null;
    const periodDifferences = folds.map((days) => {
      const inFold = (outcomes: Map<TradingDay, number>) => mean(days.filter((day) => outcomes.has(day)).map((day) => outcomes.get(day)!));
      return inFold(withOutcomes) - inFold(withoutOutcomes);
    });
    const periodsAgreeing = Number.isNaN(difference) || difference === 0 ? 0 : periodDifferences.filter((value) => (difference > 0 ? value > 0 : value < 0)).length;
    return { modifier, withCount: withValues.length, withoutCount: withoutValues.length, withValue, withoutValue, difference, low: test?.low ?? null, high: test?.high ?? null, p, periods: folds.length, periodsAgreeing };
  });
  return { metric, days: prepared.sample.length, events: prepared.eventOf.size, setupValue: mean([...all.values()]), effects };
}

const fixed = (value: number, digits: number) => (Number.isNaN(value) ? 'n/a' : value.toFixed(digits));

function valueText(metric: ModifierMetric, value: number): string {
  if (Number.isNaN(value)) return 'n/a';
  if (metric === 'rate') return `${Math.round(value * 100)}%`;
  if (metric === 'R') return `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`;
  return fixed(value, 4);
}

function differenceText(metric: ModifierMetric, value: number): string {
  if (Number.isNaN(value)) return 'n/a';
  if (metric === 'rate') return `${value >= 0 ? '+' : ''}${Math.round(value * 100)} points`;
  return `${value >= 0 ? '+' : ''}${metric === 'R' ? `${value.toFixed(2)}R` : value.toFixed(4)}`;
}

export function modifierLine(metric: ModifierMetric, effect: ModifierEffect, q: number | null): string {
  const interval = effect.low === null || effect.high === null ? '' : ` (95% ${differenceText(metric, effect.low)} to ${differenceText(metric, effect.high)})`;
  const significance = effect.p === null ? 'no test (a group is empty or flat)' : `p ${effect.p < 0.001 ? '< 0.001' : effect.p.toFixed(3)}, q ${q === null ? 'n/a' : q.toFixed(3)}`;
  const verdict = q !== null && q <= 0.1 ? (effect.difference > 0 ? 'raises it' : 'lowers it') : 'no clear effect';
  return `"${effect.modifier}": with ${effect.withCount} days ${valueText(metric, effect.withValue)}, without ${effect.withoutCount} days ${valueText(metric, effect.withoutValue)}, difference ${differenceText(metric, effect.difference)}${interval}; ${significance}; ${effect.periodsAgreeing} of ${effect.periods} periods agree: ${verdict}`;
}

// q-values come from the ledger of every test on this market, in the effects' order; `shown` keeps the
// smallest p-values only.
export function describeModifiers(study: ModifierStudy, request: MeasureRequest, q: readonly (number | null)[], tests: number, shown = Number.POSITIVE_INFINITY): string {
  const subject = study.metric === 'R' ? `a ${request.side} trade's R` : study.metric === 'rate' ? `how often "${request.then}"` : `the mean of "${request.then}"`;
  const lines = [
    `Setup "${request.when}": ${study.events} of ${study.days} days; ${subject} on them: ${valueText(study.metric, study.setupValue)}.`,
    `Each modifier is read at the setup's event bar; with it against without it, ${study.metric === 'rate' ? 'Fisher\'s exact test' : 'Welch\'s t test with a 95% interval on the difference'}, q among all ${tests} tests on this market, and the periods where the difference had the same sign. Smallest p first:`,
  ];
  const order = study.effects.map((effect, index) => ({ effect, q: q[index] ?? null })).sort((left, right) => (left.effect.p ?? 2) - (right.effect.p ?? 2)).slice(0, shown);
  for (const { effect, q: value } of order) lines.push(`  ${modifierLine(study.metric, effect, value)}`);
  return lines.join('\n');
}
