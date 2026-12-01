import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TestLedger } from './ledger';
import { knownScope, outcomeScope, type MeasureRequest } from './measure';
import { describeModifiers, measureModifiers } from './modifiers';
import { buildTape, tapeOutcomes } from './tape';

const HOUR = 3600;
const DAY = 86400;

// Sixty weekdays of H1 bars from November 2025, all in New York winter time so the days stay 22:00 to
// 22:00 UTC. London dips under the Asian low at 09:00 UTC every day; from Monday to Wednesday the day
// then ends below it, from Thursday to Friday it recovers.
function plantedTape(random?: () => number) {
  const rows: number[] = [];
  let dayIndex = 0;
  let price = 1;
  for (let start = Date.UTC(2025, 10, 2, 22) / 1000; dayIndex < 60; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (let hour = 0; hour < 24; hour++) {
      const time = start + hour * HOUR;
      const utcHour = new Date(time * 1000).getUTCHours();
      if (random) {
        const open = price;
        price += (random() - 0.5) * 0.002;
        rows.push(time, open, Math.max(open, price) + 0.0005, Math.min(open, price) - 0.0005, price, 10);
        continue;
      }
      const isLate = weekday <= 3 && utcHour >= 15 && utcHour < 22;
      const level = isLate ? 0.995 : 1;
      rows.push(time, level, level + 0.001, utcHour === 9 ? 0.99 : level - 0.001, level, 10);
    }
    dayIndex++;
  }
  const tape = buildTape(Float64Array.from(rows), HOUR, (time) => time);
  const outcomes = tapeOutcomes(tape);
  return { tape, scopes: { known: knownScope(tape), outcome: outcomeScope(tape, outcomes) } };
}

const ask = (patch: Partial<MeasureRequest>): MeasureRequest => ({ when: 'phase == london and low < asia.low', then: null, side: null, stop: null, target: null, cost: 0, holdDays: 0, ...patch });

test('a modifier that decides the outcome is found, and one that does not is not', () => {
  const { tape, scopes } = plantedTape();
  const study = measureModifiers(tape, ask({ then: 'final.close < asia.low' }), ['weekday <= wed', 'weekday == mon or weekday == thu', 'nyTime >= 00:00'], scopes);
  assert.equal(study.metric, 'rate');
  assert.equal(study.events, study.days);
  const [decisive, mixed, always] = study.effects;
  assert.equal(decisive.withValue, 1);
  assert.equal(decisive.withoutValue, 0);
  assert.equal(decisive.withCount + decisive.withoutCount, study.events);
  assert.ok(decisive.p !== null && decisive.p < 1e-6);
  assert.equal(decisive.periodsAgreeing, 3);
  assert.ok(mixed.p !== null && mixed.p > 0.05, 'Monday ends low and Thursday recovers, so together they say nothing');
  assert.equal(always.withoutCount, 0);
  assert.equal(always.p, null, 'a modifier that always holds leaves nothing to compare');
});

test('a trade is simulated for each group on its own and compared in R', () => {
  const { tape, scopes } = plantedTape();
  const study = measureModifiers(tape, ask({ side: 'short', stop: 'asia.high + 0.001' }), ['weekday <= wed'], scopes);
  const [effect] = study.effects;
  assert.equal(study.metric, 'R');
  assert.ok(effect.withValue > 0 && Math.abs(effect.withoutValue) < 1e-9, 'shorting the dip pays only when the day ends low');
  // Planted trades are identical within each group, so the interval has no width.
  assert.ok(effect.low !== null && effect.high !== null && effect.low <= effect.difference && effect.difference <= effect.high);
  assert.equal(effect.periodsAgreeing, 3);
});

test('modifiers need an outcome and true-or-false conditions, and cannot see the future', () => {
  const { tape, scopes } = plantedTape();
  assert.throws(() => measureModifiers(tape, ask({}), ['weekday <= wed'], scopes), /Give then, or a trade/);
  assert.throws(() => measureModifiers(tape, ask({ then: 'closeChange' }), ['close - open'], scopes), /must be true or false/);
  assert.throws(() => measureModifiers(tape, ask({ then: 'closeChange' }), ['final.close > open'], scopes), /only known after the bar/);
  assert.throws(() => measureModifiers(tape, ask({ then: 'closeChange' }), [], scopes), /between 1 and 30/);
});

test('q grows as more tests are tried on the same market', () => {
  const ledger = new TestLedger();
  ledger.record('A', 'first', { then: 0.01, trade: null });
  const alone = ledger.standing('A', 'first');
  for (let index = 0; index < 19; index++) ledger.record('A', `other ${index}`, { then: 0.5, trade: 0.6 });
  const crowded = ledger.standing('A', 'first');
  assert.equal(alone.tests, 1);
  assert.ok(Math.abs((alone.thenQ ?? 0) - 0.01) < 1e-12);
  assert.equal(crowded.tests, 39);
  assert.equal(crowded.conditions, 20);
  assert.ok(Math.abs((crowded.thenQ ?? 0) - 0.39) < 1e-12);
  assert.equal(ledger.standing('B', 'first').tests, 0, 'each market keeps its own ledger');
});

test('on a random walk thirty plausible filters yield next to no discoveries', () => {
  let seed = 17;
  const { tape, scopes } = plantedTape(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const modifiers = [
    'weekday == mon', 'weekday == tue', 'weekday == wed', 'weekday == thu', 'weekday == fri', 'close > open', 'close < open', 'range > atr',
    'range < 0.5 * atr', 'close > day.open', 'close < day.open', 'high >= day.high', 'low <= day.low', 'close > prev.close', 'close < prev.close', 'day.high - day.low > dayAtr',
    'day.high - day.low < 0.5 * dayAtr', 'close > prev.high', 'close < prev.low', 'nyTime < 04:00', 'nyTime >= 04:00', 'close > asia.high', 'close < asia.low', 'body > 0.5 * range',
    'body < 0.2 * range', 'close > close[3]', 'close < close[3]', 'highest(high, 5) > prev.high', 'lowest(low, 5) < prev.low', 'atr > atr[10]',
  ];
  const study = measureModifiers(tape, ask({ when: 'phase == london', then: 'closeChange' }), modifiers, scopes);
  const ledger = new TestLedger();
  study.effects.forEach((effect) => ledger.record('walk', effect.modifier, { then: effect.p, trade: null }));
  const discoveries = study.effects.filter((effect) => (ledger.standing('walk', effect.modifier).thenQ ?? 1) <= 0.1);
  assert.ok(discoveries.length <= 1, `discoveries on noise: ${discoveries.map((effect) => effect.modifier).join(', ')}`);
  const text = describeModifiers(study, ask({ when: 'phase == london', then: 'closeChange' }), study.effects.map((effect) => ledger.standing('walk', effect.modifier).thenQ), 30);
  assert.match(text, /^Setup "phase == london": \d+ of \d+ days; the mean of "closeChange" on them/);
  assert.match(text, /q among all 30 tests on this market/);
});
