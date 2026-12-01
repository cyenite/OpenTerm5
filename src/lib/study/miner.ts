import { compileKnown, type MeasureRequest, type MeasureScopes, prepare } from './measure';
import { measureModifiers, type ModifierStudy } from './modifiers';
import type { Tape } from './model';

// Features a trader reads at the moment of a setup, scaled by the day's average range so they mean the
// same in a quiet month and a wild one. Each becomes candidate filters split at its quartiles at the
// setup's events (or by value when it takes a few values only).
const numericFeatures = [
  '(close - day.open) / dayAtr',
  '(day.high - day.low) / dayAtr',
  '(close - day.low) / max(day.high - day.low, atr)',
  '(asia.high - asia.low) / dayAtr',
  '(close - prev.high) / dayAtr',
  '(close - prev.low) / dayAtr',
  '(prev.high - prev.low) / dayAtr',
  '(prev.close - prev.low) / max(prev.high - prev.low, atr)',
  'atr / dayAtr',
  'nyTime',
  'minor.sinceChoch',
  'h1.minor.sinceBos',
  '(close - vwap) / dayAtr',
  '(close - ema(close, 50, h1)) / dayAtr',
  'rsi(close, 14)',
];

const categoricalFeatures = ['weekday', 'prev.shape', 'minor.trend', 'major.trend', 'h1.minor.trend', 'h1.major.trend', 'h4.major.trend'];

const PAIRED = 8;
const QUANTILES = [0.25, 0.5, 0.75];

export interface MinerInput {
  readonly peers: readonly string[];
  readonly currencies: readonly string[];
}

export function minerFeatures(input: MinerInput): { numeric: string[]; categorical: string[] } {
  return {
    numeric: [
      ...numericFeatures,
      ...input.currencies.map((currency) => `strength.${currency}`),
      ...input.peers.flatMap((peer) => [`(${peer}.close - ${peer}.day.open) / ${peer}.dayAtr`, `(${peer}.close - ${peer}.asia.low) / ${peer}.dayAtr`]),
    ],
    categorical: [...categoricalFeatures, ...input.peers.map((peer) => `${peer}.minor.trend`)],
  };
}

const round = (value: number) => Number(value.toPrecision(3));

// Candidate filters at the setup's events: numeric features split at their quartiles, categorical ones
// by each value they take there.
export function candidates(tape: Tape, request: MeasureRequest, scopes: MeasureScopes, input: MinerInput): string[] {
  const prepared = prepare(tape, request, scopes);
  const events = [...prepared.eventOf.values()];
  const { numeric, categorical } = minerFeatures(input);
  // A feature the scope cannot read (no shapes on a short archive, say) is left out of the search.
  const valuesOf = (feature: string) => {
    try {
      const compiled = compileKnown('feature', feature, prepared.known);
      return events.map((index) => compiled.evaluate(index)).filter(Number.isFinite);
    } catch {
      return [];
    }
  };
  const splits = new Set<string>();
  for (const feature of numeric) {
    const values = valuesOf(feature).sort((left, right) => left - right);
    if (values.length < 10) continue;
    for (const quantile of QUANTILES) splits.add(`${feature} > ${round(values[Math.floor(quantile * (values.length - 1))])}`);
  }
  for (const feature of categorical) {
    const values = new Set(valuesOf(feature));
    if (values.size < 2) continue;
    for (const value of values) splits.add(`${feature} == ${value}`);
  }
  return [...splits];
}

// Every single split, then the strongest few in pairs: the whole search, so each is judged among all of it.
export function mine(tape: Tape, request: MeasureRequest, scopes: MeasureScopes, input: MinerInput): ModifierStudy {
  const singles = candidates(tape, request, scopes, input);
  const first = measureModifiers(tape, request, singles, scopes, Number.POSITIVE_INFINITY);
  const best = [...first.effects].filter((effect) => effect.p !== null).sort((left, right) => left.p! - right.p!).slice(0, PAIRED).map((effect) => effect.modifier);
  const pairs = best.flatMap((left, index) => best.slice(index + 1).map((right) => `${left} and ${right}`));
  if (!pairs.length) return first;
  const second = measureModifiers(tape, request, pairs, scopes, Number.POSITIVE_INFINITY);
  return { ...first, effects: [...first.effects, ...second.effects] };
}
