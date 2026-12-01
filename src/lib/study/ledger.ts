import type { Standing } from './measure';
import { benjaminiHochberg } from './statistics';

export interface Tested {
  readonly then: number | null;
  readonly trade: number | null;
}

// Every distinct question asked of each market, with its p-values, so each result is judged among all
// of them by Benjamini-Hochberg: one good-looking condition among many is what chance produces.
export class TestLedger {
  private readonly markets = new Map<string, Map<string, Tested>>();

  record(market: string, question: string, tested: Tested): void {
    const ledger = this.markets.get(market) ?? new Map<string, Tested>();
    ledger.set(question, tested);
    this.markets.set(market, ledger);
  }

  // Read after recording everything a call tested, since each new test moves every q.
  standing(market: string, question: string): Standing {
    const ledger = this.markets.get(market) ?? new Map<string, Tested>();
    const flat = [...ledger.entries()].flatMap(([key, entry]) => [
      ...(entry.then === null || Number.isNaN(entry.then) ? [] : [{ key, kind: 'then', p: entry.then }]),
      ...(entry.trade === null || Number.isNaN(entry.trade) ? [] : [{ key, kind: 'trade', p: entry.trade }]),
    ]);
    const q = benjaminiHochberg(flat.map((entry) => entry.p));
    const qOf = (kind: string) => {
      const index = flat.findIndex((entry) => entry.key === question && entry.kind === kind);
      return index < 0 ? null : q[index];
    };
    return { tests: flat.length, conditions: ledger.size, thenQ: qOf('then'), tradeQ: qOf('trade') };
  }
}
