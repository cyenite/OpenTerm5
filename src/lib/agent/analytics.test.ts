import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bar } from '@meridian/charts';
import { findLevels, findSwings, sessionRanges } from './analytics';

const hour = 3_600_000;
const day = 24 * hour;
const start = Date.UTC(2026, 10, 23);
const wave = [100, 102, 104, 106, 108, 106, 104, 102];

const rangeBars = (highs: number[], lows: number[]): Bar[] => highs.map((high, index) => ({ time: index * hour, open: lows[index], high, low: lows[index], close: high }));

const zigzag = (count: number): Bar[] =>
  Array.from({ length: count }, (_, index) => {
    const close = wave[index % wave.length];
    return { time: start + index * hour, open: close, high: close + 0.5, low: close - 0.5, close };
  });

const hourly = (from: number, count: number): Bar[] =>
  Array.from({ length: count }, (_, index) => {
    const close = 100 + index;
    return { time: from + index * hour, open: close, high: close + 0.5, low: close - 0.5, close };
  });

const only = (ranges: ReturnType<typeof sessionRanges>, session: string) => ranges.filter((range) => range.session === session);
const identity = (time: number) => time;

test('swings are the bars that clear their neighbours, in index order', () => {
  const bars = rangeBars([1, 2, 3, 5, 3, 2, 1, 2, 3], [0, 1, 2, 4, 2, 1, 0, 1, 2]);
  assert.deepEqual(
    findSwings(bars, 2).map(({ index, kind, price }) => [index, kind, price]),
    [[3, 'high', 5], [6, 'low', 0]],
  );
});

test('a flat top is one swing at its first bar, and a flat bottom the same', () => {
  const tops = findSwings(rangeBars([1, 2, 5, 5, 2, 1, 1], [-9, -8, -5, -5, -8, -9, -9]), 2);
  assert.deepEqual(tops.map((swing) => [swing.index, swing.kind]), [[2, 'high']]);
  const bottoms = findSwings(rangeBars([15, 14, 11, 11, 14, 15, 15], [5, 4, 1, 1, 4, 5, 5]), 2);
  assert.deepEqual(bottoms.map((swing) => [swing.index, swing.kind]), [[2, 'low']]);
});

test('bars within strength of either end are never swings', () => {
  const peak = rangeBars([1, 2, 3, 4, 3, 2, 1], [0, 1, 2, 3, 2, 1, 0]);
  assert.deepEqual(findSwings(peak, 3).map((swing) => [swing.index, swing.kind]), [[3, 'high']]);
  assert.deepEqual(findSwings(peak, 4), []);
  assert.deepEqual(findSwings(rangeBars([9, 8, 7, 6, 5, 4, 3], [8, 7, 6, 5, 4, 3, 2]), 2), []);
});

test('an outside bar is both a high and a low, high first', () => {
  const bars = rangeBars([1, 2, 3, 9, 3, 2, 1], [5, 4, 3, -5, 3, 4, 5]);
  assert.deepEqual(
    findSwings(bars, 2).map(({ index, kind, price, time }) => [index, kind, price, time]),
    [[3, 'high', 9, 3 * hour], [3, 'low', -5, 3 * hour]],
  );
});

test('swings carry the bar time', () => {
  const [swing] = findSwings(zigzag(32));
  assert.equal(swing.time, start + 4 * hour);
});

test('levels need two touches, and the most touched comes first', () => {
  const levels = findLevels(zigzag(32));
  assert.deepEqual(levels.map((level) => [level.kind, level.price, level.touches]), [['resistance', 108.5, 4], ['support', 99.5, 3]]);
  assert.equal(levels[0].firstTime, start + 4 * hour);
  assert.equal(levels[0].lastTime, start + 28 * hour);
});

test('nearby swings merge into one level, and a lone swing is dropped', () => {
  const bars = zigzag(32);
  bars[4] = { ...bars[4], high: 120 };
  bars[12] = { ...bars[12], high: 108.1 };
  const levels = findLevels(bars);
  assert.equal(levels.length, 2);
  assert.deepEqual(levels[0], { price: 108.4, low: 108.1, high: 108.5, touches: 3, firstTime: start + 12 * hour, lastTime: start + 28 * hour, kind: 'resistance' });
  assert.deepEqual(levels[1], { price: 99.5, low: 99.5, high: 99.5, touches: 3, firstTime: start + 8 * hour, lastTime: start + 24 * hour, kind: 'support' });
});

test('a tighter tolerance keeps nearby swings apart', () => {
  const bars = zigzag(32);
  bars[12] = { ...bars[12], high: 108.1 };
  const levels = findLevels(bars, { tolerance: 0.01 });
  assert.deepEqual(levels.map((level) => [level.price, level.touches]), [[108.5, 3], [99.5, 3]]);
});

test('levels below the last close are support and above are resistance', () => {
  const bars = [...zigzag(32), { time: start + 32 * hour, open: 115, high: 115.5, low: 114.5, close: 115 }];
  assert.deepEqual(findLevels(bars).map((level) => level.kind), ['support', 'support']);
});

test('levels are cut to the limit', () => {
  const levels = findLevels(zigzag(32), { limit: 1 });
  assert.deepEqual(levels.map((level) => level.price), [108.5]);
});

test('too few bars for the average range give no levels', () => {
  assert.deepEqual(findLevels(zigzag(14)), []);
  assert.deepEqual(findLevels([]), []);
});

test('London and New York sessions group by their own local day, high and low across their bars', () => {
  const bars = hourly(start, 107);
  const ranges = sessionRanges(bars, identity);
  const london = only(ranges, 'london');
  const newYork = only(ranges, 'newYork');
  assert.deepEqual(london.map((range) => range.day), ['2026-11-25', '2026-11-26', '2026-11-27']);
  assert.deepEqual(newYork.map((range) => range.day), ['2026-11-24', '2026-11-25', '2026-11-26']);
  assert.deepEqual(london[2], { session: 'london', label: 'London', day: '2026-11-27', open: start + 104 * hour, close: start + 106 * hour, high: 206.5, low: 203.5, isOpen: true });
  assert.deepEqual(newYork[2], { session: 'newYork', label: 'New York', day: '2026-11-26', open: start + 85 * hour, close: start + 93 * hour, high: 193.5, low: 184.5, isOpen: false });
  assert.equal(london[1].isOpen, false);
});

test('session ranges come out by open time', () => {
  const ranges = sessionRanges(hourly(start, 107), identity, 2);
  const opens = ranges.map((range) => range.open);
  assert.deepEqual(opens, [...opens].sort((first, second) => first - second));
  const western = ranges.filter((range) => range.session === 'london' || range.session === 'newYork');
  assert.deepEqual(western.map((range) => `${range.session}:${range.day}`), ['newYork:2026-11-25', 'london:2026-11-26', 'newYork:2026-11-26', 'london:2026-11-27']);
});

test('only the last days with bars are kept for each session', () => {
  const bars = hourly(start, 107);
  assert.deepEqual(only(sessionRanges(bars, identity, 1), 'london').map((range) => range.day), ['2026-11-27']);
  assert.equal(only(sessionRanges(bars, identity, 10), 'london').length, 5);
  assert.deepEqual(sessionRanges(bars, identity, 0), []);
});

test('a session in a far zone takes the local day it began on', () => {
  const [sydney] = only(sessionRanges(hourly(start, 107), identity, 1), 'sydney');
  assert.deepEqual(sydney, { session: 'sydney', label: 'Sydney', day: '2026-11-27', open: start + 92 * hour, close: start + 100 * hour, high: 200.5, low: 191.5, isOpen: false });
});

test('weekend bars belong to no session', () => {
  const bars = hourly(Date.UTC(2026, 10, 27), 72);
  const ranges = sessionRanges(bars, identity);
  assert.deepEqual(only(ranges, 'london').map((range) => range.day), ['2026-11-27']);
  assert.deepEqual(only(ranges, 'newYork').map((range) => range.day), ['2026-11-27']);
});

test('the converter maps broker time onto real time', () => {
  const brokerBars = hourly(start + 2 * hour, 107);
  const london = only(sessionRanges(brokerBars, (time) => time - 2 * hour), 'london');
  assert.equal(london[2].open, start + 106 * hour);
  assert.equal(london[2].day, '2026-11-27');
});

test('daily bars have no sessions', () => {
  const bars: Bar[] = Array.from({ length: 10 }, (_, index) => ({ time: start + index * day, open: 1, high: 2, low: 0, close: 1 }));
  assert.deepEqual(sessionRanges(bars, identity), []);
  assert.deepEqual(sessionRanges([], identity), []);
});
