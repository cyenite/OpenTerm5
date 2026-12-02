import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareWithRules, honestyOf, monthBlockInterval, periodsOf, type RuleTrade } from './honesty-model';

const DAY = Date.UTC(2024, 0, 1) / 86_400_000;

// One trade every `every` days over `days` days, with R taken from `rs` in turn.
function trades(days: number, every: number, rs: readonly number[]): RuleTrade[] {
  return Array.from({ length: Math.floor(days / every) }, (_, index) => ({ day: DAY + index * every, time: (DAY + index * every) * 86_400_000, side: index % 2 ? 'sell' : 'buy', r: rs[index % rs.length] }));
}

test('the history splits into thirds by calendar day, each with its own trades and average', () => {
  const sample = trades(300, 1, [1, -1, 2]);
  const periods = periodsOf(sample, DAY, DAY + 299);
  assert.deepEqual(periods.map((period) => period.trades), [100, 100, 100]);
  assert.deepEqual(periods.map((period) => [period.from, period.to]), [[DAY, DAY + 99], [DAY + 100, DAY + 199], [DAY + 200, DAY + 299]]);
  assert.ok(Math.abs(periods[0].averageR! - (34 * 1 + 33 * -1 + 33 * 2) / 100) < 1e-9);
});

test('the interval comes from whole months and is the same every time', () => {
  const sample = trades(720, 2, [2, -1, -1, 2, -1]);
  const first = monthBlockInterval(sample);
  assert.deepEqual(first, monthBlockInterval(sample), 'seeded, so repeatable');
  assert.ok(first!.low < 0.2 && first!.high > 0.2, 'it brackets the average of +0.2R');
  assert.equal(monthBlockInterval(trades(20, 1, [1])), null, 'a single month gives no interval');
});

test('the verdict: holds, positive but unproven, or no edge', () => {
  const steady = trades(720, 2, [2, -1, 2, -1]);
  assert.equal(honestyOf(steady, DAY, DAY + 719).verdict, 'holds', '+0.5R a trade in every third');
  const shaky = steady.map((trade) => (trade.day >= DAY + 480 ? { ...trade, r: -0.5 } : trade));
  assert.equal(honestyOf(shaky, DAY, DAY + 719).verdict, 'unproven', 'up overall, but the last third lost');
  assert.equal(honestyOf(trades(720, 2, [1, -1.2]), DAY, DAY + 719).verdict, 'noEdge');
  const few = honestyOf(trades(40, 2, [2, -1]), DAY, DAY + 39);
  assert.equal(few.verdict, 'noEdge', 'too few trades to say');
  assert.equal(honestyOf([], DAY, DAY + 99).averageR, null);
});

test('the AI\'s trades are set against the rules\' by day and side', () => {
  const rules: RuleTrade[] = [{ day: 1, time: 1, side: 'buy', r: 2 }, { day: 2, time: 2, side: 'sell', r: -1 }, { day: 3, time: 3, side: 'buy', r: 2 }];
  const ai: RuleTrade[] = [{ day: 1, time: 1, side: 'buy', r: 1.5 }, { day: 2, time: 2, side: 'buy', r: -1 }, { day: 4, time: 4, side: 'sell', r: 2 }];
  assert.deepEqual(compareWithRules(ai, rules), { shared: 1, sharedR: 1.5, added: 2, addedR: 1, skipped: 2, skippedR: 1, aiR: 2.5, rulesR: 3 });
});
