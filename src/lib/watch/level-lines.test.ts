import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownScope } from '../conditions/measure';
import { buildTape } from '../conditions/tape';
import { levelLinesAt, levelSegments } from './level-lines';

const M15 = 900;
// Tuesday's trading day opens at 17:00 New York, 22:00 UTC on Monday 2025-12-01; two days of M15.
const START = Date.UTC(2025, 11, 1, 22) / 1000;
const DAY_BARS = 96;

function tape() {
  const rows = new Float64Array(2 * DAY_BARS * 6);
  for (let index = 0; index < 2 * DAY_BARS; index++) {
    const price = 1.17 + (index % 7) * 0.0001 + (index >= DAY_BARS ? 0.002 : 0);
    rows.set([START + index * M15, price, price + 0.0002, price - 0.0002, price, 10], index * 6);
  }
  const built = buildTape(rows, M15, (time) => time);
  return { tape: built, scope: knownScope(built) };
}

const endOf = (bar: number) => (START + (bar + 1) * M15) * 1000;

test('a day level makes one segment a day, from the bar it is known until the day ends', () => {
  const { tape: bars, scope } = tape();
  const asia = levelSegments(bars, 'asia.high', scope.values['asia.high']);
  const londonOpen = 10 * 4;
  assert.deepEqual(asia.map(({ first, last }) => [first, last]), [[londonOpen, DAY_BARS - 1], [DAY_BARS + londonOpen, 2 * DAY_BARS - 1]], 'Asia runs from 22:00 to 08:00 UTC, so its high is known from the London open on');
  assert.equal(asia[0].price, scope.values['asia.high'](londonOpen));
  const previous = levelSegments(bars, 'prev.high', scope.values['prev.high']);
  assert.deepEqual(previous.map(({ first, last }) => [first, last]), [[DAY_BARS, 2 * DAY_BARS - 1]], 'the first day has no previous day');
});

test('lines stop at the last bar the clock has closed and show nothing before a level is known', () => {
  const { tape: bars, scope } = tape();
  const asia = levelSegments(bars, 'asia.high', scope.values['asia.high']);
  assert.deepEqual(levelLinesAt(bars, asia, endOf(39)), [], 'the London open bar has not closed');
  const lines = levelLinesAt(bars, asia, endOf(50) + 60_000);
  assert.equal(lines.length, 1, 'the next day is still in the future');
  assert.equal(lines[0].from, (START + 40 * M15) * 1000);
  assert.equal(lines[0].to, endOf(50), 'cut at the end of the last closed bar, not the clock');
  assert.equal(levelLinesAt(bars, asia, endOf(2 * DAY_BARS - 1)).length, 2);
});
