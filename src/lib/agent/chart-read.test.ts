import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bar } from '@meridian/charts';
import { keyLevels, readCandle, readConsolidation, readVolatility, readVolume, roundNumbers } from './chart-read';

const HOUR = 3_600_000;
const bar = (time: number, open: number, high: number, low: number, close: number, volume?: number): Bar => ({ time, open, high, low, close, ...(volume === undefined ? {} : { volume }) });

test('candles are read for their shape and the patterns traders name', () => {
  assert.deepEqual(readCandle(bar(0, 1.0, 1.0018, 0.99, 1.0015), null, 0.01).patterns, ['bullish pin']);
  assert.deepEqual(readCandle(bar(0, 1.0, 1.0101, 0.9999, 1.01), null, 0.01).patterns, ['marubozu']);
  assert.equal(readCandle(bar(0, 1.0, 1.01, 0.99, 1.0005), null, 0.01).shape, 'doji');
  const previous = bar(0, 1.005, 1.006, 0.999, 1.0);
  assert.ok(readCandle(bar(1, 0.999, 1.009, 0.998, 1.008), previous, 0.01).patterns.includes('bullish engulfing'));
  assert.ok(readCandle(bar(1, 1.001, 1.004, 1.0, 1.003), previous, 0.01).patterns.includes('inside bar'));
  assert.ok(readCandle(bar(1, 1.0, 1.03, 0.995, 1.02), previous, 0.01).patterns.includes('wide range'));
});

test('round numbers come in whole and half steps sized to the market', () => {
  assert.deepEqual(roundNumbers(1.0852, 0.0015), { above: 1.09, below: 1.085 });
  assert.deepEqual(roundNumbers(2633, 15), { above: 2650, below: 2600 });
  assert.deepEqual(roundNumbers(1.085, 0.0015), { above: 1.09, below: 1.08 });
});

test('a sideways run of bars is a consolidation; a trend is not', () => {
  const flat = Array.from({ length: 20 }, (_, index) => bar(index, 1.0, 1.002 + (index % 2) * 0.001, 0.998, 1.001));
  assert.equal(readConsolidation(flat, 0.002)?.bars, 20);
  const rising = Array.from({ length: 20 }, (_, index) => bar(index, 1 + index * 0.002, 1.003 + index * 0.002, 0.999 + index * 0.002, 1.002 + index * 0.002));
  assert.equal(readConsolidation(rising, 0.002), null);
});

test('volatility ranks the current ATR among the bars read', () => {
  const bars = Array.from({ length: 30 }, (_, index) => bar(index, 1, 1.01, 0.99, 1));
  assert.equal(readVolatility(bars, Array.from({ length: 30 }, (_, index) => 0.001 * (30 - index))).state, 'compressed');
  assert.equal(readVolatility(bars, Array.from({ length: 30 }, (_, index) => 0.001 * (index + 1))).state, 'expanding');
});

test('key levels include the previous day and week, round numbers and clusters, top to bottom', () => {
  const start = Date.UTC(2026, 10, 23);
  const bars: Bar[] = [];
  for (let hour = 0; hour < 24 * 4; hour++) {
    const price = 1.08 + 0.004 * Math.sin(hour / 3);
    bars.push(bar(start + hour * HOUR, price, price + 0.0006, price - 0.0006, price + 0.0001));
  }
  const levels = keyLevels(bars, 0.001, HOUR);
  const kinds = levels.map((level) => level.kind);
  assert.ok(kinds.includes('previous day high') && kinds.includes('previous day low') && kinds.includes('round number'));
  assert.ok(!kinds.includes('previous week high'));
  const prices = levels.map((level) => level.price);
  assert.deepEqual(prices, [...prices].sort((first, second) => second - first));
  const day = bars.filter((candidate) => candidate.time >= start + 2 * 24 * HOUR && candidate.time < start + 3 * 24 * HOUR);
  assert.equal(levels.find((level) => level.kind === 'previous day high')?.price, Math.max(...day.map((candidate) => candidate.high)));
});

test('volume is read only when the bars carry it', () => {
  const quiet = Array.from({ length: 50 }, (_, index) => bar(index, 1, 1.01, 0.99, index % 2 ? 1.005 : 0.995, index >= 45 ? 300 : 100));
  const read = readVolume(quiet);
  assert.equal(read?.relative.toFixed(2), (300 / 120).toFixed(2));
  assert.equal(readVolume(quiet.map(({ volume, ...rest }) => rest)), null);
});
