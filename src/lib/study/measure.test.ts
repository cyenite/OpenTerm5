import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeMeasurement, measure, MeasureError, wilson, type MeasureRequest } from './measure';
import { buildTape, tapeOutcomes } from './tape';

const HOUR = 3600;
const DAY = 86400;

// Thirty January weekdays of H1 bars (17:00 to 17:00 New York, which is 22:00 to 22:00 UTC in
// winter) flat at 1.0. Every even day London dips to 0.990 at 09:00 UTC; every fourth day also ends
// below the Asian low from 15:00 UTC. The first 14 days only build the 14-day average range.
function plantedTape() {
  const rows: number[] = [];
  let dayIndex = 0;
  for (let start = Date.UTC(2026, 0, 4, 22) / 1000; dayIndex < 30; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (let hour = 0; hour < 24; hour++) {
      const time = start + hour * HOUR;
      const utcHour = new Date(time * 1000).getUTCHours();
      const isDip = dayIndex % 2 === 0 && utcHour === 9;
      const isLate = dayIndex % 4 === 0 && utcHour >= 15 && utcHour < 22;
      const price = isLate ? 0.995 : 1;
      rows.push(time, price, price + 0.001, isDip ? 0.99 : price - 0.001, price, 10);
    }
    dayIndex++;
  }
  const tape = buildTape(Float64Array.from(rows), HOUR, (time) => time);
  return { tape, outcomes: tapeOutcomes(tape) };
}

const ask = (patch: Partial<MeasureRequest>): MeasureRequest => ({ when: 'phase == london and low < asia.low', then: null, side: null, stop: null, target: null, cost: 0, holdDays: 0, ...patch });

test('events are the first bar of each complete day where the condition holds', () => {
  const { tape, outcomes } = plantedTape();
  const result = measure(tape, outcomes, ask({}));
  assert.equal(result.days, 16);
  assert.equal(result.events.hits, 8);
  assert.equal(result.events.n, 16);
  assert.equal(result.eventTime, 4 * 60, '09:00 UTC is 04:00 New York in January');
  assert.deepEqual(result.eventPhases, [0, 1, 0]);
});

test('a true-or-false then gives a rate with an interval, a baseline over every day and three periods', () => {
  const { tape, outcomes } = plantedTape();
  const result = measure(tape, outcomes, ask({ then: 'final.close < asia.low' }));
  assert.equal(result.thenType, 'boolean');
  assert.equal(result.thenRate?.hits, 4);
  assert.equal(result.thenRate?.n, 8);
  assert.equal(result.baseline, 0.25);
  assert.equal(result.thenFolds.length, 3);
  assert.equal(result.thenFolds.reduce((sum, fold) => sum + fold.count, 0), 8);
});

test('a numeric then gives its spread, and a then about the bar gets no baseline', () => {
  const { tape, outcomes } = plantedTape();
  const result = measure(tape, outcomes, ask({ then: 'closeChange' }));
  assert.equal(result.thenSpread?.n, 8);
  assert.ok(Math.abs((result.thenSpread?.mean ?? 0) + 0.0025) < 1e-12);
  assert.ok(Math.abs((result.thenSpread?.p50 ?? 0) + 0.0025) < 1e-12);
  assert.equal(measure(tape, outcomes, ask({ then: 'close > asia.low' })).baseline, null);
});

test('when, stop and target cannot see what happens after the bar', () => {
  const { tape, outcomes } = plantedTape();
  assert.throws(() => measure(tape, outcomes, ask({ when: 'up60 > 0' })), (error: Error) => error instanceof MeasureError && /only known after the bar/.test(error.message));
  assert.throws(() => measure(tape, outcomes, ask({ side: 'long', stop: 'final.low' })), /only known after the bar/);
  assert.throws(() => measure(tape, outcomes, ask({ when: 'close - open' })), /true or false/);
  assert.throws(() => measure(tape, outcomes, ask({ when: 'close >' })), (error: Error) => error instanceof MeasureError && error.message.startsWith('when:'));
});

test('a day trade enters at the next open, takes stop and target from the event and leaves by the last bar', () => {
  const { tape, outcomes } = plantedTape();
  const result = measure(tape, outcomes, ask({ side: 'long', stop: 'low - 0.001', target: '2R' }));
  const trades = result.trades!;
  assert.equal(trades.count, 8);
  assert.equal(trades.skipped, 0);
  assert.deepEqual(trades.reasons, { exit: 8 });
  assert.ok(Math.abs((trades.averageR ?? 0) - -0.227) < 0.001, 'half the days give back 0.005 on an 0.011 stop, the rest end flat');
  assert.equal(trades.winRate, 0);
  assert.equal(trades.folds.reduce((sum, fold) => sum + fold.count, 0), 8);
});

test('events too late in the day to trade, and stops on the wrong side, are skipped', () => {
  const { tape, outcomes } = plantedTape();
  const late = measure(tape, outcomes, ask({ when: 'nyTime == 16:00', side: 'long', stop: 'low - 0.001' }));
  assert.equal(late.events.hits, 16);
  assert.equal(late.trades?.count, 0);
  assert.equal(late.trades?.skipped, 16);
  const wrong = measure(tape, outcomes, ask({ side: 'short', stop: 'low - 0.001' }));
  assert.equal(wrong.trades?.count, 0);
  assert.equal(wrong.trades?.skipped, 8);
  assert.throws(() => measure(tape, outcomes, ask({ side: 'long' })), /needs a stop/);
});

test('the Wilson interval stays inside 0 and 1 and narrows with more days', () => {
  const small = wilson(5, 10);
  const large = wilson(500, 1000);
  assert.equal(small.rate, 0.5);
  assert.ok(small.low > 0.2 && small.high < 0.8);
  assert.ok(large.high - large.low < small.high - small.low);
  assert.ok(wilson(0, 10).low === 0 && wilson(10, 10).high === 1);
  assert.ok(Number.isNaN(wilson(0, 0).rate));
});

test('the description gives the event rate, the then rate with its lift, the trade and the number of tries', () => {
  const { tape, outcomes } = plantedTape();
  const request = ask({ then: 'final.close < asia.low', side: 'long', stop: 'low - 0.001', target: '2R' });
  const text = describeMeasurement(measure(tape, outcomes, request), request, { tests: 5, conditions: 3, thenQ: 0.04, tradeQ: 0.5 });
  assert.match(text, /^16 complete days, 2026-01-23 to 2026-02-13/);
  assert.match(text, /When "phase == london and low < asia.low": on 8 of 16 days \(50%, 95% \d+% to \d+%\); first bar at median 04:00 New York; Asia 0%, London 100%, New York 0%/);
  assert.match(text, /Then "final.close < asia.low": 50% of 8 event days \(95% \d+% to \d+%\); on all days 25%, so \+25 points/);
  assert.match(text, /Trade long, .* 8 trades; win 0%, average -0.23R/);
  assert.match(text, /Tests on this market so far: 5, over 3 conditions\./);
  assert.match(text, /on all days 25%, so \+25 points; p [\d.]+ against the all-days rate, q 0\.040: a discovery at a 10% false discovery rate/);
  assert.match(text, /q 0\.500: not a discovery/);
  assert.match(text, /by period: .*; above the all-days rate in \d of 3 periods/);
  assert.match(text, /by period: .*; negative in \d of 3 periods/);
});

test('a swing trade is held to the last bar of the day holdDays on, one trade at a time', () => {
  const { tape, outcomes } = plantedTape();
  const overnight = measure(tape, outcomes, ask({ side: 'long', stop: 'low - 0.001', holdDays: 1 })).trades!;
  assert.equal(overnight.count, 8);
  assert.equal(overnight.averageR, 0, 'every trade is out on an odd day, which ends flat');
  assert.ok(overnight.reasons.exit === 8);
  const held = measure(tape, outcomes, ask({ side: 'long', stop: 'low - 0.001', holdDays: 2 })).trades!;
  assert.equal(held.count, 4, 'the next event comes while each trade is open');
  assert.equal(held.overlapping, 3);
  assert.equal(held.skipped, 1, 'the last event has no day two days on');
  assert.ok(Math.abs((held.averageR ?? 0) - -0.005 / 0.011) < 0.001, 'each is out on a day that ends below the Asian low');
  const text = describeMeasurement(measure(tape, outcomes, ask({ side: 'long', stop: 'low - 0.001', holdDays: 2 })), ask({ side: 'long', stop: 'low - 0.001', holdDays: 2 }), { tests: 1, thenQ: null, tradeQ: null, conditions: 1 });
  assert.match(text, /held up to 2 trading days after entry, out by that day's last bar/);
  assert.match(text, /3 more came while a trade was still open/);
  assert.throws(() => measure(tape, outcomes, ask({ side: 'long', stop: 'low - 0.001', holdDays: 21 })), /holdDays is a whole number of trading days from 0/);
});
