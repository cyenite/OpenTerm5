import assert from 'node:assert/strict';
import { test } from 'node:test';
import { examPortfolio, examVerdict } from './exam';
import { knownScope, measure } from './measure';
import { shapesOf, withShapes } from './shapes';
import { buildTape, tapeOutcomes, tradingDayOf } from './tape';

const HOUR = 3600;
const DAY = 86400;

// Weekdays of H1 bars from November 2025 on a UTC broker clock, as a seeded random walk.
function walkRows(days: number): Float64Array {
  const rows: number[] = [];
  let state = 7;
  let price = 1.08;
  let dayIndex = 0;
  for (let start = Date.UTC(2025, 10, 2, 22) / 1000; dayIndex < days; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (let hour = 0; hour < 24; hour++) {
      const open = price;
      price += ((state = (state * 16807) % 2147483647) / 2147483647 - 0.5) * 0.003;
      rows.push(start + hour * HOUR, open, Math.max(open, price) + 0.0003, Math.min(open, price) - 0.0003, price, 10);
    }
    dayIndex++;
  }
  return Float64Array.from(rows);
}

const side = (value: number | null, reference: number | null, p: number | null, events = 40) => ({ days: 100, events, value, low: null, high: null, reference, p });

test('a setup held when its effect keeps its study direction and is clear on the exam months', () => {
  assert.equal(examVerdict('rate', side(0.6, 0.4, 0.001), side(0.62, 0.41, 0.01)), 'held');
  assert.equal(examVerdict('rate', side(0.6, 0.4, 0.001), side(0.45, 0.41, 0.6)), 'unclear', 'same side, not clear');
  assert.equal(examVerdict('rate', side(0.6, 0.4, 0.001), side(0.35, 0.41, 0.2)), 'failed', 'the other side of the all-days rate');
  assert.equal(examVerdict('rate', side(0.2, 0.4, 0.001), side(0.25, 0.41, 0.03)), 'held', 'a rate below its reference keeps that side');
  assert.equal(examVerdict('R', side(0.3, 0, 0.01), side(-0.1, 0, 0.4)), 'failed', 'a trade only ever holds above 0R');
  assert.equal(examVerdict('R', side(-0.02, 0, 0.6), side(0.27, 0, 0.04)), 'noEdge', 'the study found no edge, so the exam has nothing to confirm');
  assert.equal(examVerdict('R', side(0.3, 0, 0.01), side(0.3, 0, 0.01, 9)), 'thin');
});

test('the mechanical book adds its trades in the order they opened, with drawdown and a bootstrap interval', () => {
  const trades = [{ day: 2, time: 20, r: -1 }, { day: 1, time: 10, r: 2 }, { day: 3, time: 30, r: -1 }, { day: 4, time: 40, r: 3 }];
  const book = examPortfolio(trades, 2)!;
  assert.equal(book.trades, 4);
  assert.equal(book.totalR, 3);
  assert.equal(book.averageR, 0.75);
  assert.equal(book.maxDrawdownR, 2, 'from +2 down to 0');
  assert.equal(book.winRate, 0.5);
  assert.ok(book.low! < 0.75 && book.high! > 0.75 && book.low! >= -1 && book.high! <= 3);
  assert.deepEqual(examPortfolio(trades, 2), book, 'seeded, so the same trades give the same interval');
  assert.equal(examPortfolio([], 1)!.trades, 0);
  assert.equal(examPortfolio([], 0), null, 'no trade setups, no mechanical book');
});

test('the day helper agrees with the tape, and a window splits the days without overlap', () => {
  const tape = buildTape(walkRows(60), HOUR, (time) => time);
  for (const index of [0, 37, 500, 1001, tape.length - 1]) assert.equal(tradingDayOf(tape.utc[index]), tape.days[tape.day[index]].day);
  const outcomes = tapeOutcomes(tape);
  const request = { when: 'phase == london', then: 'final.close > open', side: null, stop: null, target: null, cost: 0, holdDays: 0 };
  const cut = tape.days[30].day;
  const all = measure(tape, outcomes, request);
  const before = measure(tape, outcomes, request, undefined, { until: cut });
  const after = measure(tape, outcomes, request, undefined, { from: cut });
  assert.equal(before.days + after.days, all.days);
  assert.ok(before.lastDay < cut && after.firstDay >= cut);
});

test('shapes fitted before a cutoff are numbered as the study\'s own shorter tape numbered them', () => {
  const rows = walkRows(110);
  const full = buildTape(rows, HOUR, (time) => time);
  const cut = full.days[80].day;
  const bars = rows.length / 6;
  let kept = 0;
  while (kept < bars && tradingDayOf(rows[kept * 6]) < cut) kept++;
  const study = buildTape(rows.subarray(0, kept * 6), HOUR, (time) => time);
  const ownShapes = shapesOf(study)!;
  const cutShapes = shapesOf(full, cut)!;
  assert.deepEqual([...cutShapes.assignment], [...ownShapes.assignment]);
  assert.deepEqual(cutShapes.days.map((day) => day.day), ownShapes.days.map((day) => day.day));
  const scope = withShapes(full, knownScope(full), false, cut);
  const lastDay = full.days.filter((day) => day.isComplete).at(-1)!;
  assert.ok(scope.values['prev.shape'](lastDay.last) >= 1, 'an exam day takes the nearest fitted shape');
});
