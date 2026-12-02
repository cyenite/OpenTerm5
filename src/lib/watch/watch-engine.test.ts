import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownScope } from '../conditions/measure';
import { buildTape } from '../conditions/tape';
import { WatchEngine, lastClosed, type WatchTape } from './watch-engine';
import { drawingName, parseExpiry, WatchError } from './watch-model';

const M5 = 300;
// Monday 2025-12-01 10:00 UTC, M5 bars whose close is 100 + the bar's number.
const START = Date.UTC(2025, 11, 1, 10) / 1000;

function tapeOf(count: number): WatchTape {
  const rows = new Float64Array(count * 6);
  for (let index = 0; index < count; index++) rows.set([START + index * M5, 100 + index, 100.5 + index, 99.5 + index, 100 + index, 10], index * 6);
  const tape = buildTape(rows, M5, (time) => time);
  return { tape, scope: knownScope(tape) };
}

const endOf = (bar: number) => (START + (bar + 1) * M5) * 1000;

function engine(live: Record<string, number> = { flat: 1 }) {
  const tape = tapeOf(200);
  return { tape, engine: new WatchEngine(() => tape, () => live, 'M5') };
}

test('a watch fires on the first close after it was set where its condition holds, with the values it read', () => {
  const { engine: watches } = engine();
  const watch = watches.add({ name: 'Breakout', when: 'close > 110', note: 'Look for a retest.' }, endOf(3));
  assert.equal(watch.id, 'W1');
  assert.deepEqual(watches.check(endOf(9)).fired, [], 'close is 109 at bar 9');
  const { fired } = watches.check(endOf(12));
  assert.equal(fired.length, 1);
  assert.equal(fired[0].time, endOf(11), 'it fires at bar 11, the first close above 110, though the clock passed it');
  assert.deepEqual(fired[0].values, { close: 111 });
  assert.deepEqual(watches.list(), [], 'a one-shot watch is gone once it fired');
});

test('a condition already true when the watch is set fires on the next close, not the one before', () => {
  const { engine: watches } = engine();
  watches.add({ name: 'Always', when: 'close > 0', note: 'n' }, endOf(5));
  assert.deepEqual(watches.check(endOf(5)).fired, []);
  assert.equal(watches.check(endOf(6)).fired[0].time, endOf(6));
});

test('watches expire by time, by bars, or when a condition holds, and say so', () => {
  const { engine: watches } = engine();
  watches.add({ name: 'Time', when: 'close > 1000', note: 'n', expires: '30m' }, endOf(0));
  watches.add({ name: 'Bars', when: 'close > 1000', note: 'n', expires: '3 bars' }, endOf(0));
  watches.add({ name: 'Cancel', when: 'close > 1000', note: 'n', expires: 'close > 104' }, endOf(0));
  const { expired } = watches.check(endOf(20));
  assert.deepEqual(expired.map((watch) => watch.name).sort(), ['Bars', 'Cancel', 'Time']);
  assert.deepEqual(watches.list(), []);
});

test('a repeating watch fires again on later closes, one at a time', () => {
  const { engine: watches } = engine();
  watches.add({ name: 'Every', when: 'close > 102', note: 'n', isRepeating: true }, endOf(0));
  assert.equal(watches.check(endOf(10)).fired[0].time, endOf(3));
  assert.equal(watches.check(endOf(10)).fired[0].time, endOf(4), 'the next check carries on from the bar after');
  assert.equal(watches.list().length, 1);
});

test('the AI\'s labelled drawings and the account are names a condition can use', () => {
  const { engine: watches } = engine({ 'Z3.top': 108, 'Z3.bottom': 106, flat: 1, positions: 0 });
  watches.add({ name: 'Zone', when: 'touches(Z3.bottom, Z3.top) and flat == 1', note: 'Judge the reaction.' }, endOf(0));
  const { fired } = watches.check(endOf(30));
  assert.equal(fired[0].time, endOf(6), 'bar 6 is the first whose high reaches 106');
  assert.deepEqual(fired[0].values, { 'Z3.bottom': 106, 'Z3.top': 108, flat: 1 });
});

test('a bad watch is refused with what to fix', () => {
  const { engine: watches } = engine();
  assert.throws(() => watches.add({ name: 'x', when: 'close > Z9.top', note: 'n' }, 0), (error: Error) => error instanceof WatchError && /when:.*Z9\.top/.test(error.message));
  assert.throws(() => watches.add({ name: 'x', when: 'close + 1', note: 'n' }, 0), /must be true or false/);
  assert.throws(() => watches.add({ name: 'x', when: 'close > 1', note: '' }, 0), /note is what to do/);
  assert.throws(() => watches.add({ name: 'x', when: 'close > 1', note: 'n', on: 'H4' }, 0), /on is one of M1, M5, M15, M30, H1/);
  assert.throws(() => watches.add({ name: 'x', when: 'close > 1', note: 'n', expires: '200d' }, 0), /1m to 90d/);
});

test('helpers: expiry text, drawing names and the last closed bar', () => {
  assert.deepEqual(parseExpiry('3d'), { kind: 'time', ms: 3 * 86_400_000 });
  assert.deepEqual(parseExpiry('12 bars'), { kind: 'bars', count: 12 });
  assert.deepEqual(parseExpiry('close < Z1.bottom'), { kind: 'condition', when: 'close < Z1.bottom' });
  assert.equal(parseExpiry(undefined), null);
  assert.equal(drawingName(' Z3 '), 'Z3');
  assert.equal(drawingName('1h demand x2'), null);
  const { tape } = engine();
  assert.equal(lastClosed(tape.tape, endOf(4)), 4);
  assert.equal(lastClosed(tape.tape, endOf(4) - 1), 3);
  assert.equal(lastClosed(tape.tape, 0), -1);
});
