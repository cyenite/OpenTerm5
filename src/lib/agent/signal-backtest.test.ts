import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bar } from '@meridian/charts';
import { plotSignals, simulateSignals, trueRanges, type SignalRules } from './signal-backtest';

const hour = 3_600_000;
const bar = (index: number, open: number, high: number, low: number, close: number): Bar => ({ time: index * hour, open, high, low, close });
const rules = (patch: Partial<SignalRules> = {}): SignalRules => ({ stop: { kind: 'distance', value: 1 }, cost: 0, maxBars: null, targetR: 2, direction: 'both', isExitOnOpposite: false, ...patch });
const flags = (length: number, at: readonly number[]) => Array.from({ length }, (_, index) => at.includes(index));

test('a long signal fills at the next open and reaches its target', () => {
  const bars = [bar(0, 10, 10.5, 9.5, 10), bar(1, 10.2, 11, 10, 10.8), bar(2, 10.8, 12.5, 10.5, 12)];
  const [trade] = simulateSignals(bars, flags(3, [0]), flags(3, []), rules());
  assert.deepEqual([trade.entry, trade.stop, trade.target, trade.exit, trade.reason, trade.r, trade.side], [10.2, 9.2, 12.2, 12.2, 'target', 2, 'buy']);
  assert.equal(trade.barsHeld, 2);
});

test('when a bar trades through both the stop and the target, the stop counts', () => {
  const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 10, 10, 10), bar(2, 10, 13, 8, 10)];
  const [trade] = simulateSignals(bars, flags(3, [0]), flags(3, []), rules());
  assert.deepEqual([trade.reason, trade.r], ['stop', -1]);
});

test('a bar that opens past the stop fills at its open, losing more than 1R', () => {
  const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 10.1, 9.9, 10), bar(2, 8.5, 8.6, 8, 8.2)];
  const [trade] = simulateSignals(bars, flags(3, [0]), flags(3, []), rules());
  assert.deepEqual([trade.exit, trade.reason, trade.r], [8.5, 'stop', -1.5]);
});

test('shorts mirror longs, and cost comes off every trade in R', () => {
  const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 10.1, 9.9, 10), bar(2, 9.9, 10, 7.5, 8)];
  const [trade] = simulateSignals(bars, flags(3, []), flags(3, [0]), rules({ cost: 0.1 }));
  assert.deepEqual([trade.side, trade.target, trade.exit, trade.reason], ['sell', 8, 8, 'target']);
  assert.equal(Number(trade.r.toFixed(6)), 1.9);
});

test('a time limit closes at the bar close, and the data end closes what is left', () => {
  const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 10.2, 9.8, 10.1), bar(2, 10.1, 10.3, 9.9, 10.3), bar(3, 10.3, 10.4, 10.2, 10.4)];
  const [timed] = simulateSignals(bars, flags(4, [0]), flags(4, []), rules({ maxBars: 2 }));
  assert.deepEqual([timed.reason, timed.exit, Number(timed.r.toFixed(6))], ['time', 10.3, 0.3]);
  const [open] = simulateSignals(bars, flags(4, [0]), flags(4, []), rules({ targetR: null }));
  assert.deepEqual([open.reason, open.exit], ['end', 10.4]);
});

test('an opposite signal exits at the next open and reverses into the new trade', () => {
  const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 10.5, 9.8, 10.2), bar(2, 10.4, 10.5, 10.3, 10.4), bar(3, 10.3, 10.4, 10.2, 10.25), bar(4, 10.2, 10.3, 10.1, 10.2)];
  const trades = simulateSignals(bars, flags(5, [0]), flags(5, [1]), rules({ targetR: null, isExitOnOpposite: true }));
  assert.deepEqual(trades.map((trade) => [trade.side, trade.reason, trade.entry, trade.exit]), [['buy', 'opposite', 10, 10.4], ['sell', 'end', 10.4, 10.2]]);
});

test('one position at a time: signals while in a trade are ignored, and direction filters them', () => {
  const bars = Array.from({ length: 6 }, (_, index) => bar(index, 10, 10.1, 9.95, 10));
  assert.equal(simulateSignals(bars, flags(6, [0, 1, 2]), flags(6, []), rules({ targetR: null })).length, 1);
  assert.equal(simulateSignals(bars, flags(6, []), flags(6, [0]), rules({ direction: 'long' })).length, 0);
  assert.equal(simulateSignals(bars, flags(6, [0]), flags(6, [0]), rules()).length, 0, 'both at once is no signal');
});

test('ATR stops wait for enough bars and size the stop from the signal bar', () => {
  const bars = Array.from({ length: 6 }, (_, index) => bar(index, 10, 11, 9, 10));
  assert.deepEqual(trueRanges(bars, 3).slice(0, 4), [null, null, null, 2]);
  const trades = simulateSignals(bars, flags(6, [1, 3]), flags(6, []), rules({ stop: { kind: 'atr', multiple: 1.5, period: 3 }, targetR: null, maxBars: 1 }));
  assert.equal(trades.length, 1, 'the first signal has no ATR yet');
  assert.equal(trades[0].stop, 7);
});

test('excursions are measured in R and capped at the stop', () => {
  const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 11.5, 9.5, 10), bar(2, 10, 10.2, 8, 9)];
  const [trade] = simulateSignals(bars, flags(3, [0]), flags(3, []), rules());
  assert.deepEqual([trade.mfeR, trade.maeR, trade.reason], [1.5, 1, 'stop']);
});

test('plot values become signals where set and not zero', () => {
  assert.deepEqual(plotSignals([null, 0, 1, -1, Number.NaN]), [false, false, true, true, false]);
});

test('a script\'s Stop and Target levels replace the fixed stop and R target', () => {
  const bars = [bar(0, 10, 10.5, 9.5, 10), bar(1, 10.2, 10.6, 10, 10.5), bar(2, 10.5, 11.1, 10.4, 11)];
  const stops = [9.7, null, null];
  const targets = [11, null, null];
  const [trade] = simulateSignals(bars, flags(3, [0]), flags(3, []), rules({ stop: null, targetR: null }), { stops, targets, exits: null });
  assert.deepEqual([trade.entry, trade.stop, trade.target, trade.exit, trade.reason], [10.2, 9.7, 11, 11, 'target']);
  assert.equal(trade.r.toFixed(2), '1.60');
});

test('a level stop on the wrong side of the entry skips the trade', () => {
  const bars = [bar(0, 10, 10.5, 9.5, 10), bar(1, 9.5, 9.6, 9.2, 9.4), bar(2, 9.4, 9.5, 9, 9.1)];
  assert.deepEqual(simulateSignals(bars, flags(3, [0]), flags(3, []), rules({ stop: null }), { stops: [9.7, null, null], targets: null, exits: null }), []);
});

test('an Exit plot closes the trade at the next open', () => {
  const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 10.3, 9.9, 10.2), bar(2, 10.2, 10.4, 10.1, 10.3), bar(3, 10.35, 10.5, 10.3, 10.4)];
  const [trade] = simulateSignals(bars, flags(4, [0]), flags(4, []), rules({ targetR: null }), { stops: null, targets: null, exits: flags(4, [2]) });
  assert.deepEqual([trade.exit, trade.reason, trade.barsHeld], [10.35, 'exit', 3]);
});
