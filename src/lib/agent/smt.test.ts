import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bar } from '@meridian/charts';
import { changeCorrelation, smtDivergences } from './smt';

const HOUR = 3_600_000;
const WICK = 0.0005;

function walk(points: readonly number[], perLeg = 10): Bar[] {
  const bars: Bar[] = [];
  let price = points[0];
  for (let point = 1; point < points.length; point++) {
    const step = (points[point] - points[point - 1]) / perLeg;
    for (let index = 0; index < perLeg; index++) {
      const open = price;
      const close = price + step;
      bars.push({ time: (bars.length + 1) * HOUR, open, close, high: Math.max(open, close) + WICK, low: Math.min(open, close) - WICK });
      price = close;
    }
  }
  return bars;
}

const mirror = (bars: readonly Bar[], around: number): Bar[] => bars.map((bar) => ({ time: bar.time, open: 2 * around - bar.open, close: 2 * around - bar.close, high: 2 * around - bar.low, low: 2 * around - bar.high }));

test('a lower low the other market does not make is a bullish SMT', () => {
  const base = walk([1.10, 1.05, 1.08, 1.04, 1.07]);
  const other = walk([1.30, 1.25, 1.28, 1.26, 1.29]);
  const reading = smtDivergences(base, other)!;
  assert.ok(reading.correlation > 0.5);
  assert.equal(reading.isInverse, false);
  const [divergence] = reading.divergences;
  assert.equal(divergence.kind, 'bullish');
  assert.equal(divergence.baseMove, 'lower low');
  assert.equal(divergence.otherMove, 'higher low');
  assert.equal(divergence.time, base[29].time);
});

test('markets that move opposite are compared mirrored', () => {
  const base = walk([1.00, 1.05, 1.02, 1.07, 1.04]);
  const confirming = mirror(base, 1.0);
  assert.ok(changeCorrelation(base, confirming) < -0.9);
  const confirmed = smtDivergences(base, confirming)!;
  assert.equal(confirmed.isInverse, true);
  assert.deepEqual(confirmed.divergences, []);
  const failing = mirror(walk([1.00, 1.05, 1.02, 1.04, 1.01]), 1.0);
  const reading = smtDivergences(base, failing)!;
  const bearish = reading.divergences.find((divergence) => divergence.kind === 'bearish');
  assert.ok(bearish);
  assert.equal(bearish.baseMove, 'higher high');
  assert.equal(bearish.otherMove, 'higher low');
});

test('only bars both markets have are compared, and since limits the divergences listed', () => {
  const base = walk([1.10, 1.05, 1.08, 1.04, 1.07]);
  const other = walk([1.30, 1.25, 1.28, 1.26, 1.29]);
  assert.equal(smtDivergences(base, other.slice(0, 20)), null);
  assert.deepEqual(smtDivergences(base, other, base[35].time)?.divergences, []);
});
