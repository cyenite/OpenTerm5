import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bar } from '../shared/protocol';
import {
  BAR_BYTES, BAR_FIELDS, barAt, barCount, decodeBars, encodeBars, findGaps, mergeBars, pathPart, rowsOf,
} from './bar-archive-model';

const HOUR = 3600;
const DAY = 86400;

const at = (year: number, month: number, day: number, hour = 0, minute = 0): number => Date.UTC(year, month - 1, day, hour, minute) / 1000;
const bar = (time: number, close = 1): Bar => ({ time, open: close + 0.1, high: close + 0.2, low: close - 0.1, close, volume: 10 });
const rowsAt = (times: number[]): Float64Array => rowsOf(times.map((time) => bar(time)));
const timesOf = (rows: Float64Array): number[] => Array.from({ length: barCount(rows) }, (_, i) => barAt(rows, i).time);

test('constants describe six little-endian doubles per bar', () => {
  assert.equal(BAR_FIELDS, 6);
  assert.equal(BAR_BYTES, 48);
});

test('rowsOf packs bars in time, open, high, low, close, volume order', () => {
  const rows = rowsOf([{ time: 1, open: 2, high: 3, low: 4, close: 5, volume: 6 }, { time: 7, open: 8, high: 9, low: 10, close: 11, volume: 12 }]);
  assert.deepEqual(Array.from(rows), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(barCount(rows), 2);
  assert.deepEqual(barAt(rows, 1), { time: 7, open: 8, high: 9, low: 10, close: 11, volume: 12 });
});

test('barCount is zero for an empty series', () => {
  assert.equal(barCount(new Float64Array(0)), 0);
  assert.equal(rowsOf([]).length, 0);
});

test('encodeBars writes little-endian doubles', () => {
  const bytes = encodeBars(new Float64Array([1, 2, 3, 4, 5, 6]));
  assert.equal(bytes.length, BAR_BYTES);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '000000000000f03f');
  assert.equal(bytes.readDoubleLE(8), 2);
  assert.equal(bytes.readDoubleLE(40), 6);
});

test('encodeBars and decodeBars round trip fractional values exactly', () => {
  const rows = rowsOf([bar(1700000000, 1.08123), bar(1700000060, 1.08456), bar(1700000120, 0.1 + 0.2)]);
  const decoded = decodeBars(encodeBars(rows));
  assert.deepEqual(Array.from(decoded), Array.from(rows));
});

test('decodeBars handles a view that does not start at the start of its buffer', () => {
  const bytes = encodeBars(rowsAt([10, 20, 30]));
  const padded = new Uint8Array(bytes.length + 5);
  padded.set(bytes, 5);
  assert.deepEqual(timesOf(decodeBars(padded.subarray(5))), [10, 20, 30]);
});

test('decodeBars accepts an empty file', () => {
  assert.equal(decodeBars(new Uint8Array(0)).length, 0);
});

test('decodeBars rejects a file that is not a whole number of bars', () => {
  assert.throws(() => decodeBars(new Uint8Array(BAR_BYTES + 8)), { name: 'RangeError', message: 'Bar archive file is not a whole number of bars' });
  assert.throws(() => decodeBars(new Uint8Array(1)), RangeError);
});

test('decodeBars rejects times that repeat or go backwards', () => {
  const message = 'Bar archive times are not increasing';
  assert.throws(() => decodeBars(encodeBars(rowsAt([10, 10]))), { name: 'RangeError', message });
  assert.throws(() => decodeBars(encodeBars(rowsAt([10, 20, 15]))), { name: 'RangeError', message });
});

test('mergeBars prepends older bars without touching the existing ones', () => {
  const existing = rowsAt([300, 400]);
  const merged = mergeBars(existing, [bar(100), bar(200)]);
  assert.deepEqual(timesOf(merged), [100, 200, 300, 400]);
  assert.deepEqual(timesOf(existing), [300, 400]);
});

test('mergeBars appends newer bars', () => {
  assert.deepEqual(timesOf(mergeBars(rowsAt([100, 200]), [bar(300), bar(400)])), [100, 200, 300, 400]);
});

test('mergeBars interleaves bars that fall in the middle', () => {
  assert.deepEqual(timesOf(mergeBars(rowsAt([100, 300, 500]), [bar(400), bar(200), bar(600), bar(50)])), [50, 100, 200, 300, 400, 500, 600]);
});

test('mergeBars lets the incoming bar win when a time exists in both', () => {
  const existing = rowsOf([bar(100, 1), bar(200, 2), bar(300, 3)]);
  const merged = mergeBars(existing, [bar(200, 9)]);
  assert.deepEqual(timesOf(merged), [100, 200, 300]);
  assert.equal(barAt(merged, 1).close, 9);
  assert.equal(barAt(existing, 1).close, 2);
});

test('mergeBars keeps the last occurrence of a duplicated incoming time', () => {
  const merged = mergeBars(rowsAt([100]), [bar(300, 1), bar(200, 2), bar(300, 3), bar(200, 4), bar(300, 5)]);
  assert.deepEqual(timesOf(merged), [100, 200, 300]);
  assert.equal(barAt(merged, 1).close, 4);
  assert.equal(barAt(merged, 2).close, 5);
});

test('mergeBars handles an empty existing series, an empty incoming list and both empty', () => {
  assert.deepEqual(timesOf(mergeBars(new Float64Array(0), [bar(2), bar(1)])), [1, 2]);
  const existing = rowsAt([1, 2]);
  const same = mergeBars(existing, []);
  assert.deepEqual(timesOf(same), [1, 2]);
  assert.notEqual(same, existing);
  assert.equal(mergeBars(new Float64Array(0), []).length, 0);
});

test('mergeBars result has no duplicate times and stays sorted for a large overlapping merge', () => {
  const existing = rowsAt(Array.from({ length: 1000 }, (_, i) => 1000 + i * 60));
  const incoming = Array.from({ length: 1000 }, (_, i) => bar(1000 + 500 * 60 + i * 60));
  const times = timesOf(mergeBars(existing, incoming));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.equal(new Set(times).size, times.length);
  assert.equal(times.length, 1000 + 500);
});

test('findGaps ignores an ordinary weekend closure', () => {
  const rows = rowsAt([at(2025, 1, 10, 23, 58), at(2025, 1, 10, 23, 59), at(2025, 1, 13, 0, 0), at(2025, 1, 13, 0, 1)]);
  assert.deepEqual(findGaps(rows, 60), []);
});

test('findGaps reports a hole inside a trading day on a minute chart', () => {
  const rows = rowsAt([at(2025, 1, 14, 9, 0), at(2025, 1, 14, 9, 1), at(2025, 1, 14, 15, 0), at(2025, 1, 14, 15, 1)]);
  assert.deepEqual(findGaps(rows, 60), [{ from: at(2025, 1, 14, 9, 1), to: at(2025, 1, 14, 15, 0) }]);
});

test('findGaps needs more than the minimum and ten periods', () => {
  const small = rowsAt([at(2025, 1, 14, 9, 0), at(2025, 1, 14, 12, 59)]);
  assert.deepEqual(findGaps(small, 60), []);
  const hourly = rowsAt([at(2025, 1, 14, 0), at(2025, 1, 14, 8)]);
  assert.deepEqual(findGaps(hourly, HOUR), []);
  const longer = rowsAt([at(2025, 1, 14, 0), at(2025, 1, 14, 11)]);
  assert.equal(findGaps(longer, HOUR).length, 1);
  assert.equal(findGaps(small, 60, HOUR).length, 1);
});

test('findGaps reports a hole that starts mid-week and ends on a Monday', () => {
  const rows = rowsAt([at(2025, 1, 9, 12), at(2025, 1, 13, 0)]);
  assert.deepEqual(findGaps(rows, 60), [{ from: at(2025, 1, 9, 12), to: at(2025, 1, 13, 0) }]);
});

test('findGaps reports a multi-day outage that straddles a weekend and a hole of four days or more', () => {
  assert.equal(findGaps(rowsAt([at(2025, 1, 10, 20), at(2025, 1, 14, 9)]), 60).length, 1);
  assert.equal(findGaps(rowsAt([at(2025, 1, 3, 20), at(2025, 1, 13, 0)]), 60).length, 1);
});

test('findGaps accepts a weekend that starts on Saturday', () => {
  assert.deepEqual(findGaps(rowsAt([at(2025, 1, 11, 6), at(2025, 1, 13, 1)]), 60), []);
});

test('findGaps returns gaps oldest first and nothing for short series', () => {
  const rows = rowsAt([at(2025, 1, 14, 0), at(2025, 1, 14, 10), at(2025, 1, 15, 0), at(2025, 1, 15, 10)]);
  assert.deepEqual(findGaps(rows, 60).map((gap) => gap.from), [at(2025, 1, 14, 0), at(2025, 1, 14, 10), at(2025, 1, 15, 0)]);
  assert.deepEqual(findGaps(new Float64Array(0), 60), []);
  assert.deepEqual(findGaps(rowsAt([5]), 60), []);
});

test('pathPart leaves ordinary server and symbol names alone', () => {
  assert.equal(pathPart('EURUSD'), 'EURUSD');
  assert.equal(pathPart('US500.cash'), 'US500.cash');
  assert.equal(pathPart('Pepperstone-Demo'), 'Pepperstone-Demo');
});

test('pathPart percent-encodes characters that are unsafe in file names', () => {
  assert.equal(pathPart('GER40#'), 'GER40%23');
  assert.equal(pathPart('BTC/USD'), 'BTC%2FUSD');
  assert.equal(pathPart('A*B'), 'A%2AB');
  assert.equal(pathPart('a b'), 'a%20b');
  assert.equal(pathPart('a\\b:c?d'), 'a%5Cb%3Ac%3Fd');
});

test('pathPart encodes names made only of dots and a trailing dot Windows would drop', () => {
  assert.equal(pathPart('.'), '%2E');
  assert.equal(pathPart('..'), '%2E%2E');
  assert.equal(pathPart('...'), '..%2E');
  assert.equal(pathPart('EURUSD.'), 'EURUSD%2E');
});

test('pathPart prefixes Windows reserved device names whatever their case or extension', () => {
  assert.equal(pathPart('CON'), '_CON');
  assert.equal(pathPart('nul.x'), '_nul.x');
  assert.equal(pathPart('Com1'), '_Com1');
  assert.equal(pathPart('LPT9.txt.bak'), '_LPT9.txt.bak');
  assert.equal(pathPart('aux'), '_aux');
});

test('pathPart does not prefix names that only contain or resemble a reserved name', () => {
  assert.equal(pathPart('CONSOLE'), 'CONSOLE');
  assert.equal(pathPart('COM0'), 'COM0');
  assert.equal(pathPart('COM10'), 'COM10');
  assert.equal(pathPart('x.CON'), 'x.CON');
});

test('pathPart rejects an empty name', () => {
  assert.throws(() => pathPart(''), { name: 'RangeError', message: 'Empty archive name' });
});

test('findGaps reports a one day hole inside the week', () => {
  const weekday = rowsAt([at(2025, 1, 14, 0), at(2025, 1, 14, 0) + DAY]);
  assert.equal(findGaps(weekday, 60).length, 1);
});
