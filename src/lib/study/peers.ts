import { alignAsOf, currencyReturns, logReturns, pick, rollingCorrelation } from './cross-market';
import type { ExpressionScope, Reader } from './expression';
import { knownScope, outcomeScope } from './measure';
import type { Tape, TapeOutcomes } from './model';

export const CORRELATION_BARS = 100;
// A peer's latest bar older than this many of the base's periods means its market was shut then.
export const STALE_PERIODS = 3;

export interface Peer {
  readonly symbol: string;
  readonly tape: Tape;
  readonly outcomes: TapeOutcomes;
}

export interface PairCloses {
  readonly base: string;
  readonly quote: string;
  readonly times: Float64Array;
  readonly closes: Float64Array;
}

// Symbols that can be named in a condition: letters, digits and underscores.
export const isNameable = (symbol: string) => /^[A-Za-z][A-Za-z0-9_]*$/.test(symbol);

// The symbols a condition names as "SYMBOL.something", among the candidates.
export function namedSymbols(sources: readonly (string | null)[], candidates: readonly string[]): string[] {
  const named = new Set<string>();
  for (const source of sources) {
    for (const match of (source ?? '').matchAll(/(?:^|[^\w.])([A-Za-z][A-Za-z0-9_]*)\./g)) named.add(match[1]);
  }
  return candidates.filter((symbol) => named.has(symbol));
}

const readerAt = (values: Float64Array): Reader => (index) => (index >= 0 && index < values.length ? values[index] : Number.NaN);

// Each peer's names under its symbol ("GBPUSD.asia.low"), read from the peer's latest bar at or before
// each base bar, and "GBPUSD.corr": the correlation of the two markets' bar returns over the last 100 bars.
// `extend` adds names to each peer's own scope first (its structure, say).
export function withPeers(base: Tape, scope: ExpressionScope, peers: readonly Peer[], isOutcome: boolean, extend: (tape: Tape, own: ExpressionScope) => ExpressionScope = (_, own) => own): ExpressionScope {
  const values: Record<string, Reader> = { ...scope.values };
  const series = new Set(scope.series);
  for (const peer of peers) {
    const mapping = alignAsOf(base.time, peer.tape.time, STALE_PERIODS * base.period);
    const own = extend(peer.tape, isOutcome ? outcomeScope(peer.tape, peer.outcomes) : knownScope(peer.tape));
    for (const [name, read] of Object.entries(own.values)) {
      values[`${peer.symbol}.${name}`] = (index) => {
        const at = index >= 0 && index < mapping.length ? mapping[index] : -1;
        return at < 0 ? Number.NaN : read(at);
      };
    }
    for (const name of own.series) series.add(`${peer.symbol}.${name}`);
    values[`${peer.symbol}.corr`] = readerAt(rollingCorrelation(logReturns(base.close), logReturns(pick(peer.tape.close, mapping)), CORRELATION_BARS));
  }
  return { ...scope, values, series };
}

// How far each currency has moved against the basket since the trading day began, in percent, at
// each base bar: per-bar currency returns solved from every pair given, summed from the day's first bar.
export function strengthSeries(base: Tape, currencies: readonly string[], pairs: readonly PairCloses[]): Float64Array[] {
  const returns = currencyReturns(currencies, pairs.map((pair) => ({
    base: pair.base,
    quote: pair.quote,
    returns: logReturns(pick(pair.closes, alignAsOf(base.time, pair.times, STALE_PERIODS * base.period))),
  })));
  return returns.map((currency) => {
    const moved = new Float64Array(base.length).fill(Number.NaN);
    for (const day of base.days) {
      let total = 0;
      for (let index = day.first; index <= day.last; index++) {
        if (Number.isFinite(currency[index])) total += currency[index];
        moved[index] = total * 100;
      }
    }
    return moved;
  });
}

export function withStrength(scope: ExpressionScope, currencies: readonly string[], strengths: readonly Float64Array[]): ExpressionScope {
  const values: Record<string, Reader> = { ...scope.values };
  currencies.forEach((currency, index) => { values[`strength.${currency}`] = readerAt(strengths[index]); });
  return { ...scope, values };
}
