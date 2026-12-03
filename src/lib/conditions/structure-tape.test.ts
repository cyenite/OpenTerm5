import assert from 'node:assert/strict';
import { test } from 'node:test';
import { structureFlags, traceGaps, traceStructure } from '../agent/structure';
import { knownScope, measure, outcomeScope, type MeasureRequest } from './measure';
import { buildTape, tapeOutcomes } from './tape';
import { namedStructure, withStructure } from './structure-tape';

const HOUR = 3600;

// Weekdays of M5 bars wandering with a slow swing, so both degrees see breaks both ways.
function wanderingTape(period = 300, days = 12) {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rows: number[] = [];
  let price = 1.1;
  let index = 0;
  for (let time = Date.UTC(2026, 0, 4, 22) / 1000; index < days * 288 * (300 / period); time += period) {
    const weekday = new Date((time + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const open = price;
    price += (random() - 0.5) * 0.0012 + Math.sin(index / 90) * 0.0003;
    rows.push(time, open, Math.max(open, price) + random() * 0.0003, Math.min(open, price) - random() * 0.0003, price, 10);
    index++;
  }
  const tape = buildTape(Float64Array.from(rows), period, (time) => time);
  return { tape, outcomes: tapeOutcomes(tape) };
}

const barsOf = (tape: ReturnType<typeof wanderingTape>['tape']) => Array.from({ length: tape.length }, (_, index) => ({ time: tape.time[index], open: tape.open[index], high: tape.high[index], low: tape.low[index], close: tape.close[index] }));

test('the timeframes and degrees a condition names are found, with or without a market in front', () => {
  assert.deepEqual(namedStructure(['minor.trend == up and h1.major.choch == down', 'GBPUSD.h4.minor.sinceBos < 3', null]), [
    { timeframe: null, degree: 'minor' },
    { timeframe: 'h1', degree: 'major' },
    { timeframe: 'h4', degree: 'minor' },
  ]);
  assert.deepEqual(namedStructure(['asia.low < prev.low']), []);
});

test('the tape\'s own timeframe reads the trace bar by bar', () => {
  const { tape } = wanderingTape();
  const trace = traceStructure(barsOf(tape), 1);
  const scope = withStructure(tape, knownScope(tape), [{ timeframe: null, degree: 'minor' }]);
  let breaks = 0;
  for (let index = 0; index < tape.length; index++) {
    assert.equal(scope.values['minor.trend'](index), trace.trend[index]);
    const flags = trace.flags[index];
    const choch = flags & structureFlags.chochUp ? 1 : flags & structureFlags.chochDown ? -1 : 0;
    assert.equal(scope.values['minor.choch'](index), choch);
    if (choch) {
      breaks++;
      assert.equal(scope.values['minor.sinceChoch'](index), 0);
      assert.equal(scope.values['minor.lastChoch'](index), choch);
    }
  }
  assert.ok(breaks > 3, 'the wander changes character several times');
  assert.equal(scope.constants.up, 1);
  assert.equal(scope.constants.down, -1);
});

test('a higher timeframe is only known once its bar has closed, and its events show once', () => {
  const { tape } = wanderingTape();
  const scope = withStructure(tape, knownScope(tape), [{ timeframe: 'h1', degree: 'minor' }]);
  const hours = new Map<number, { time: number; open: number; high: number; low: number; close: number }>();
  for (const bar of barsOf(tape)) {
    const time = Math.floor(bar.time / HOUR) * HOUR;
    const kept = hours.get(time);
    hours.set(time, kept ? { ...kept, high: Math.max(kept.high, bar.high), low: Math.min(kept.low, bar.low), close: bar.close } : { ...bar, time });
  }
  const hourly = [...hours.values()];
  const trace = traceStructure(hourly, 1);
  let events = 0;
  for (let index = 0; index < tape.length; index++) {
    // The latest hour whose last minute has passed by the end of this M5 bar.
    const closed = hourly.findLastIndex((hour) => hour.time + HOUR <= tape.time[index] + tape.period);
    assert.equal(scope.values['h1.minor.trend'](index), closed < 0 ? Number.NaN : trace.trend[closed], `h1 trend at ${index}`);
    const isNew = closed >= 0 && (index === 0 || hourly.findLastIndex((hour) => hour.time + HOUR <= tape.time[index - 1] + tape.period) !== closed);
    const flags = closed >= 0 ? trace.flags[closed] : 0;
    const expected = isNew ? (flags & structureFlags.bosUp ? 1 : flags & structureFlags.bosDown ? -1 : 0) : 0;
    assert.equal(scope.values['h1.minor.bos'](index), expected, `h1 break at ${index}`);
    if (expected) events++;
  }
  assert.ok(events > 2);
});

test('a timeframe shorter than the tape\'s is not offered', () => {
  const { tape } = wanderingTape(HOUR);
  const scope = withStructure(tape, knownScope(tape), [{ timeframe: 'm15', degree: 'minor' }, { timeframe: 'h1', degree: 'minor' }]);
  assert.equal(scope.values['m15.minor.trend'], undefined);
  assert.ok(scope.values['h1.minor.trend']);
});

test('conditions can measure on structure like any other name', () => {
  const { tape, outcomes } = wanderingTape(300, 20);
  const keys = namedStructure(['minor.choch == down and h1.minor.trend == up']);
  const scopes = { known: withStructure(tape, knownScope(tape), keys), outcome: withStructure(tape, outcomeScope(tape, outcomes), keys) };
  const request: MeasureRequest = { when: 'minor.choch == down and h1.minor.trend == up', then: 'closeChange < 0', side: null, stop: null, target: null, cost: 0, holdDays: 0 };
  const result = measure(tape, outcomes, request, scopes);
  assert.ok(result.events.n > 0);
  assert.ok(result.events.hits <= result.events.n);
});

test('fair value gaps are named per timeframe like the degrees', () => {
  assert.deepEqual(namedStructure(['h1.fvg.bull == 1 and close < fvg.bullTop and GBPUSD.m15.fvg.bear == 1']), [
    { timeframe: 'h1', degree: null },
    { timeframe: null, degree: null },
    { timeframe: 'm15', degree: null },
  ]);
  const { tape } = wanderingTape();
  const gaps = traceGaps(barsOf(tape));
  const scope = withStructure(tape, knownScope(tape), [{ timeframe: null, degree: null }]);
  let formed = 0;
  for (let index = 0; index < tape.length; index++) {
    assert.equal(scope.values['fvg.bull'](index), gaps.bull[index]);
    assert.ok(Object.is(scope.values['fvg.bearBottom'](index), gaps.bearBottom[index]));
    formed += gaps.bull[index];
  }
  assert.ok(formed > 3, 'the wander leaves gaps');
});

test('Fibonacci levels and the retracement are read off the latest leg', () => {
  const { tape } = wanderingTape();
  const trace = traceStructure(barsOf(tape), 1);
  const scope = withStructure(tape, knownScope(tape), [{ timeframe: null, degree: 'minor' }]);
  let checked = 0;
  for (let index = 0; index < tape.length; index += 37) {
    const direction = trace.legDirection[index];
    if (!direction) continue;
    const high = trace.swingHigh[index];
    const low = trace.swingLow[index];
    const size = high - low;
    const near = (name: string, expected: number) => assert.ok(Math.abs(scope.values[name](index) - expected) < 1e-12, `${name} at ${index}`);
    near('minor.leg', direction);
    near('minor.fib618', direction > 0 ? high - 0.618 * size : low + 0.618 * size);
    near('minor.ext1272', direction > 0 ? low + 1.272 * size : high - 1.272 * size);
    near('minor.retrace', direction > 0 ? (high - tape.close[index]) / size : (tape.close[index] - low) / size);
    checked++;
  }
  assert.ok(checked > 20);
});
