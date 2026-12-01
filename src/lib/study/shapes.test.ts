import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forecastSkill, latestForecast } from './forecast';
import { knownScope, outcomeScope } from './measure';
import { dayShapes, withShapes } from './shapes';
import { buildTape } from './tape';

const HOUR = 3600;
const DAY = 86400;
const UNIT = 0.002;

type Kind = 'trend' | 'reversal' | 'range';

// Ninety weekdays of H1 bars from November 2025 (New York winter time throughout). A day after a rally in
// Asia is a London reversal; otherwise Monday, Wednesday and Friday trend up and Tuesday and Thursday range.
function plantedDays(kindOf?: (dayIndex: number, weekday: number) => Kind, random?: () => number) {
  const rows: number[] = [];
  const kinds: Kind[] = [];
  let price = 1;
  let dayIndex = 0;
  for (let start = Date.UTC(2025, 10, 2, 22) / 1000; dayIndex < 90; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const kind = kindOf?.(dayIndex, weekday) ?? (dayIndex % 3 === 0 ? 'reversal' : weekday % 2 === 1 ? 'trend' : 'range');
    kinds.push(kind);
    const open = price;
    for (let hour = 0; hour < 24; hour++) {
      const step = random ? (random() - 0.5) * 2 * UNIT : kind === 'trend' ? (3 * UNIT) / 24 : kind === 'reversal' ? (hour < 10 ? (1.5 * UNIT) / 10 : (-4 * UNIT) / 14) : (hour % 2 ? 0.3 : -0.3) * UNIT;
      const before = price;
      price = kind === 'range' && !random ? open + (hour % 2 ? 0.3 : 0) * UNIT : price + step;
      rows.push(start + hour * HOUR, before, Math.max(before, price) + UNIT / 20, Math.min(before, price) - UNIT / 20, price, 10);
    }
    dayIndex++;
  }
  return { tape: buildTape(Float64Array.from(rows), HOUR, (time) => time), kinds };
}

test('planted kinds of day come back as shapes, each holding one kind', () => {
  const { tape, kinds } = plantedDays();
  const shapes = dayShapes(tape)!;
  const kindOfDay = new Map(tape.days.map((day, index) => [day.day, kinds[index]] as const));
  assert.equal(shapes.count, 3);
  for (let shape = 0; shape < shapes.count; shape++) {
    const found = new Set(shapes.days.filter((_, index) => shapes.assignment[index] === shape).map((day) => kindOfDay.get(day.day)));
    assert.equal(found.size, 1, `shape ${shape + 1} mixes ${[...found].join(' and ')}`);
  }
  const sizes = Array.from({ length: shapes.count }, (_, shape) => shapes.assignment.filter((value) => value === shape).length);
  assert.deepEqual([...sizes].sort((left, right) => right - left), sizes, 'numbered from the most common');
  assert.ok(shapes.silhouette > 0.5);
});

test('the forecaster calls planted kinds from what is known at the open, walk forward', () => {
  const { tape } = plantedDays();
  const shapes = dayShapes(tape)!;
  const london = forecastSkill(tape, shapes, 'londonOpen')!;
  assert.ok(london.accuracy > 0.9, `right ${london.accuracy}`);
  assert.ok(london.accuracy > london.baseAccuracy + 0.3);
  assert.ok(london.logLoss < london.baseLogLoss);
  const forecast = latestForecast(tape, shapes)!;
  assert.equal(forecast.time, 'newYorkOpen');
  assert.ok(Math.abs(forecast.probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
});

test('on a random walk the forecaster adds nothing to the path so far', () => {
  let seed = 23;
  const { tape } = plantedDays(undefined, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const shapes = dayShapes(tape)!;
  for (const time of ['londonOpen', 'newYorkOpen'] as const) {
    const skill = forecastSkill(tape, shapes, time)!;
    assert.ok(skill.accuracy <= skill.pathAccuracy + 0.1, `${time} right ${skill.accuracy} against ${skill.pathAccuracy} from the path so far`);
  }
});

test('prev.shape is known at the bar and final.shape only afterwards', () => {
  const { tape } = plantedDays();
  const shapes = dayShapes(tape)!;
  const known = withShapes(tape, knownScope(tape), false);
  assert.equal(known.values['final.shape'], undefined);
  const after = withShapes(tape, outcomeScope(tape, { up30: new Float64Array(), up60: new Float64Array(), up120: new Float64Array(), down30: new Float64Array(), down60: new Float64Array(), down120: new Float64Array(), upToClose: new Float64Array(), downToClose: new Float64Array(), closeChange: new Float64Array() }), true);
  const position = 20;
  const day = shapes.days[position];
  const previous = shapes.days[position - 1];
  assert.equal(after.values['final.shape'](day.first + 5), shapes.assignment[position] + 1);
  assert.equal(known.values['prev.shape'](day.first + 5), previous.day === day.day - 1 || previous.day === day.day - 3 ? shapes.assignment[position - 1] + 1 : Number.NaN);
  assert.ok(Number.isNaN(known.values['prev.shape'](tape.days[0].first)));
});
