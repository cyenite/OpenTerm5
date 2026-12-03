import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forecastDrawings, ForecastError, forecastRecord, gradeForecast, mainScenario, parseForecast, type Forecast } from './forecast-model';

const NOW = Date.UTC(2025, 11, 16, 8);
const context = { id: 'F3', now: NOW, price: 1.1750, symbol: 'EURUSD', sessionId: null, timeframe: 'M15' };
const args = {
  horizon: 'day',
  bias: 'up',
  summary: 'London breaks the Asian high; the H4 trend is up.',
  scenarios: [
    { name: 'Break higher', probability: 60, path: [{ time: '2025-12-16 12:00', price: 1.1775 }, { time: '2025-12-16 10:00', price: 1.1760 }], target: 1.1790, invalidation: 1.1730 },
    { name: 'Fade', probability: 40, path: ['2025-12-16 14:00 1.1720'], target: 1.1710, invalidation: 1.1770 },
  ],
};

// M15 rows from the forecast on: [time s, open, high, low, close, volume].
function rows(bars: readonly [number, number, number][]): Float64Array {
  const out = new Float64Array(bars.length * 6);
  bars.forEach(([high, low, close], index) => out.set([NOW / 1000 + index * 900, close, high, low, close, 1], index * 6));
  return out;
}

test('a forecast is read with its scenarios in time order and ends a horizon on', () => {
  const forecast = parseForecast(args, context);
  assert.equal(forecast.ends, NOW + 24 * 3_600_000);
  assert.deepEqual(forecast.scenarios[0].path.map((point) => point.price), [1.1760, 1.1775]);
  assert.equal(mainScenario(forecast).name, 'Break higher');
});

test('a forecast that cannot be judged is refused with what to fix', () => {
  assert.throws(() => parseForecast({ ...args, horizon: 'year' }, context), /horizon must be day, week, month, event/);
  assert.throws(() => parseForecast({ ...args, scenarios: [{ ...args.scenarios[0], probability: 30 }] }, context), /add up to 30/);
  assert.throws(() => parseForecast({ ...args, scenarios: [{ ...args.scenarios[0], probability: 100, invalidation: 1.1780 }] }, context), /opposite sides/);
  assert.throws(() => parseForecast({ ...args, scenarios: [{ ...args.scenarios[0], probability: 100, path: [{ time: '2025-12-16 07:00', price: 1.17 }] }] }, context), /from the last bar/);
  assert.throws(() => parseForecast({ ...args, scenarios: [{ ...args.scenarios[0], probability: 100, path: ['2025-12-16 08:00 1.1750'] }] }, context), /needs a point after the last bar/);
  const startsNow = parseForecast({ ...args, scenarios: [{ ...args.scenarios[0], path: ['2025-12-16 08:00 1.1750', '2025-12-16 12:00 1.1775'] }, args.scenarios[1]] }, context);
  assert.deepEqual(startsNow.scenarios[0].path.map((point) => point.price), [1.1775], 'a point at the last bar is where the path starts anyway');
  const sideRange = parseForecast({ ...args, scenarios: [args.scenarios[0], { ...args.scenarios[1], name: 'Range', target: 1.1745, invalidation: 1.1740 }] }, context);
  assert.equal(sideRange.scenarios[1].name, 'Range', 'only the graded main scenario needs its target and invalidation either side of price');
  assert.throws(() => parseForecast({ ...args, horizon: 'event' }, context), ForecastError);
});

test('the main scenario is graded by whichever of its target and invalidation is touched first', () => {
  const forecast = parseForecast(args, context);
  assert.equal(gradeForecast(forecast, rows([[1.1760, 1.1745, 1.1755], [1.1795, 1.1750, 1.1790]]), 900)?.result, 'target');
  assert.equal(gradeForecast(forecast, rows([[1.1760, 1.1725, 1.1740]]), 900)?.result, 'invalidated');
  assert.equal(gradeForecast(forecast, rows([[1.1795, 1.1725, 1.1740]]), 900)?.result, 'invalidated', 'a bar touching both counts against it');
  assert.equal(gradeForecast(forecast, rows([[1.1760, 1.1745, 1.1755]]), 900), null, 'still open: the bars do not reach its end');
  const quiet = rows(Array.from({ length: 96 }, () => [1.1760, 1.1745, 1.1755] as [number, number, number]));
  const grade = gradeForecast(forecast, quiet, 900);
  assert.equal(grade?.result, 'neither');
  assert.equal(grade?.isBiasRight, true, 'it closed above where it was made');
});

test('the chart shows each scenario as a zigzag arrow, the plan as a position, and the name', () => {
  const drawings = forecastDrawings(parseForecast(args, context));
  assert.deepEqual(drawings.map((drawing) => drawing.type), ['path', 'path', 'long-position', 'anchored-text']);
  assert.deepEqual(drawings[0].points.map((point) => point.price), [1.1750, 1.1760, 1.1775], 'the main path from the price now');
  assert.deepEqual(drawings[1].points.map((point) => point.price), [1.1750, 1.1720], 'the other scenario from the price now too');
  assert.notEqual(drawings[0].color, drawings[1].color, 'the main path stands out');
  assert.equal(forecastDrawings(parseForecast(args, context), true)[0].type, 'ghost-feed', 'candles only when asked for');
  assert.deepEqual(drawings[2].points, [{ time: '2025-12-16 08:00', price: 1.1750 }, { time: '2025-12-17 08:00', price: 1.1790 }, { time: '2025-12-17 08:00', price: 1.1730 }], 'entry now, target and stop at the end');
  assert.equal(drawings[3].text, 'F3 Break higher 60%');
  const down = parseForecast({ ...args, bias: 'down', scenarios: [{ ...args.scenarios[1], probability: 100 }] }, context);
  assert.equal(forecastDrawings(down)[0].type, 'path');
  assert.equal(forecastDrawings(down)[1].type, 'short-position');
  const range = parseForecast({ ...args, bias: 'range', scenarios: [{ ...args.scenarios[0], probability: 100 }] }, context);
  assert.equal(forecastDrawings(range)[1].type, 'date-price-range');
});

test('the record counts forecasts, graded ones, targets and right biases by horizon', () => {
  const forecast = parseForecast(args, context);
  const graded: Forecast = { ...forecast, grade: { at: null, close: 1.176, result: 'neither', isBiasRight: true } };
  const week: Forecast = { ...forecast, horizon: 'week', grade: { at: 1, close: 1.18, result: 'target', isBiasRight: true } };
  assert.deepEqual(forecastRecord([week, graded, forecast]), [
    { made: 2, graded: 1, targets: 0, biasRight: 1, horizon: 'day' },
    { made: 1, graded: 1, targets: 1, biasRight: 1, horizon: 'week' },
  ]);
});
