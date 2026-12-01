import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignAsOf, correlation, currencyReturns, leadLag, logReturns, pick, rollingCorrelation, type PairReturns } from './cross-market';

const floats = (...values: number[]) => Float64Array.from(values);
const ints = (...values: number[]) => Int32Array.from(values);

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return (((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

function closeTo(actual: ArrayLike<number>, expected: ArrayLike<number>, tolerance: number) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) {
    if (Number.isNaN(expected[i])) assert.ok(Number.isNaN(actual[i]), `index ${i} should be NaN, got ${actual[i]}`);
    else assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance, `index ${i}: ${actual[i]} is not within ${tolerance} of ${expected[i]}`);
  }
}

function pairsOf(currencies: readonly string[], planted: readonly Float64Array[]): PairReturns[] {
  const pairs: PairReturns[] = [];
  for (let b = 0; b < currencies.length; b++) {
    for (let q = b + 1; q < currencies.length; q++) {
      pairs.push({ base: currencies[b], quote: currencies[q], returns: planted[b].map((value, t) => value - planted[q][t]) });
    }
  }
  return pairs;
}

function plantedReturns(count: number, length: number, next: () => number): Float64Array[] {
  const planted = Array.from({ length: count }, () => new Float64Array(length));
  for (let t = 0; t < length; t++) {
    let sum = 0;
    for (let c = 0; c < count - 1; c++) {
      planted[c][t] = next() * 0.01;
      sum += planted[c][t];
    }
    planted[count - 1][t] = -sum;
  }
  return planted;
}

test('alignAsOf maps bars with the same time to themselves', () => {
  const times = floats(10, 20, 30, 40);
  assert.deepEqual(alignAsOf(times, times, 0), ints(0, 1, 2, 3));
});

test('alignAsOf takes the previous peer bar when one is missing and it is within maxAge', () => {
  assert.deepEqual(alignAsOf(floats(10, 20, 30), floats(10, 30), 10), ints(0, 0, 1));
});

test('alignAsOf gives -1 when the latest peer bar is older than maxAge', () => {
  assert.deepEqual(alignAsOf(floats(10, 20, 30), floats(10, 30), 5), ints(0, -1, 1));
  assert.deepEqual(alignAsOf(floats(10, 20, 30, 40), floats(10), 15), ints(0, 0, -1, -1));
});

test('alignAsOf gives -1 until the peer starts and never looks ahead', () => {
  assert.deepEqual(alignAsOf(floats(10, 20, 30, 40), floats(25, 35), 100), ints(-1, -1, 0, 1));
  assert.deepEqual(alignAsOf(floats(10, 20), floats(25), 100), ints(-1, -1));
});

test('alignAsOf gives -1 everywhere when the peer has no bars, and nothing when the base has none', () => {
  assert.deepEqual(alignAsOf(floats(10, 20), floats(), 100), ints(-1, -1));
  assert.equal(alignAsOf(floats(), floats(10), 100).length, 0);
});

test('alignAsOf lets a peer with more bars than the base skip the ones in between', () => {
  assert.deepEqual(alignAsOf(floats(10, 40), floats(10, 15, 20, 25, 30, 35, 40), 0), ints(0, 6));
});

test('pick reads values through the mapping and gives NaN where it is -1', () => {
  closeTo(pick(floats(5, 6, 7), ints(2, -1, 0, 0)), floats(7, NaN, 5, 5), 0);
  assert.equal(pick(floats(5, 6, 7), ints()).length, 0);
});

test('logReturns is NaN at the first bar and ln of the close ratio after it', () => {
  const returns = logReturns(floats(1, 2, 1, 1));
  assert.ok(Number.isNaN(returns[0]));
  closeTo(returns.subarray(1), floats(Math.log(2), Math.log(0.5), 0), 1e-15);
});

test('logReturns is NaN where either close is NaN, zero or negative', () => {
  const returns = logReturns(floats(1, NaN, 2, 0, 3, -1, 4, Infinity, 5));
  assert.ok(returns.every((value) => Number.isNaN(value)));
  closeTo(logReturns(floats(1, 2, NaN, 4, 8)), floats(NaN, Math.log(2), NaN, NaN, Math.log(2)), 1e-15);
  assert.equal(logReturns(floats()).length, 0);
});

test('correlation of a series with a scaled copy of itself is 1', () => {
  const a = floats(1, 4, 2, 8, 5, 7);
  assert.ok(Math.abs(correlation(a, a.map((value) => 2 * value + 1)) - 1) < 1e-12);
});

test('correlation of a series with its negation is -1', () => {
  const a = floats(1, 4, 2, 8, 5, 7);
  assert.ok(Math.abs(correlation(a, a.map((value) => 3 - value)) + 1) < 1e-12);
});

test('correlation skips the indices where either series is not finite', () => {
  const a = floats(1, 4, NaN, 2, 8, 5, 7, 100);
  const b = floats(2, 8, 50, 4, 16, NaN, 14, Infinity);
  assert.ok(Math.abs(correlation(a, b) - 1) < 1e-12);
  const clean = correlation(floats(1, 4, 2, 8, 7), floats(2, 8, 4, 16, 14));
  assert.ok(Math.abs(correlation(a, b) - clean) < 1e-12);
});

test('correlation is NaN with fewer than 3 finite pairs', () => {
  assert.ok(Number.isNaN(correlation(floats(1, 2), floats(1, 2))));
  assert.ok(Number.isNaN(correlation(floats(1, 2, NaN, 4), floats(1, NaN, 3, 4))));
  assert.ok(Number.isNaN(correlation(floats(), floats())));
  assert.ok(!Number.isNaN(correlation(floats(1, 2, 4), floats(1, 3, 2))));
});

test('correlation is NaN when either series has no variance', () => {
  assert.ok(Number.isNaN(correlation(floats(1, 1, 1, 1), floats(1, 2, 3, 4))));
  assert.ok(Number.isNaN(correlation(floats(1, 2, 3, 4), floats(0.1, 0.1, 0.1, 0.1))));
  assert.ok(Number.isNaN(correlation(floats(0, 0, 0), floats(0, 0, 0))));
});

test('rollingCorrelation matches correlation recomputed on every window, NaNs included', () => {
  const next = seeded(7);
  const length = 3500;
  const window = 40;
  const a = new Float64Array(length);
  const b = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    a[i] = next();
    b[i] = 0.6 * a[i] + 0.8 * next();
    if (next() > 0.8) a[i] = NaN;
    if (next() > 0.85) b[i] = NaN;
  }
  for (let i = 1500; i < 1520; i++) a[i] = NaN;
  const rolling = rollingCorrelation(a, b, window);
  assert.equal(rolling.length, length);
  let compared = 0;
  for (let i = 0; i < length; i++) {
    if (i < window - 1) {
      assert.ok(Number.isNaN(rolling[i]), `index ${i} is before the window is full`);
      continue;
    }
    const left = a.subarray(i - window + 1, i + 1);
    const right = b.subarray(i - window + 1, i + 1);
    let finite = 0;
    for (let j = 0; j < window; j++) if (Number.isFinite(left[j]) && Number.isFinite(right[j])) finite++;
    const expected = finite * 2 < window ? NaN : correlation(left, right);
    if (Number.isNaN(expected)) assert.ok(Number.isNaN(rolling[i]), `index ${i} should be NaN`);
    else {
      assert.ok(Math.abs(rolling[i] - expected) < 1e-9, `index ${i}: ${rolling[i]} vs ${expected}`);
      compared++;
    }
  }
  assert.ok(compared > 2000);
});

test('rollingCorrelation is NaN until the window is full and when fewer than half its pairs are finite', () => {
  const a = floats(1, 3, 2, 5, 4, 6, 9, 7);
  const b = floats(2, 5, 3, 9, 7, 11, 16, 12);
  const full = rollingCorrelation(a, b, 4);
  assert.ok([0, 1, 2].every((i) => Number.isNaN(full[i])));
  assert.ok([3, 4, 5, 6, 7].every((i) => !Number.isNaN(full[i])));
  const gappy = rollingCorrelation(floats(1, 3, 2, NaN, NaN, 6, 9, 7), b, 4);
  assert.ok(Number.isNaN(gappy[4]));
  assert.ok(!Number.isNaN(gappy[3]));
  assert.ok(Number.isNaN(rollingCorrelation(a, b, 2)[5]));
});

test('rollingCorrelation is NaN where a window has no variance', () => {
  const rolling = rollingCorrelation(floats(1, 1, 1, 1, 1, 2, 3), floats(1, 2, 3, 4, 5, 6, 7), 4);
  assert.ok(Number.isNaN(rolling[3]));
  assert.ok(Number.isNaN(rolling[4]));
  assert.ok(!Number.isNaN(rolling[6]));
});

test('leadLag finds a planted 2-bar lead at lag +2', () => {
  const next = seeded(11);
  const leader = Float64Array.from({ length: 400 }, () => next());
  const follower = Float64Array.from(leader, (_, i) => (i >= 2 ? leader[i - 2] : NaN));
  const lags = leadLag(follower, leader, 5);
  assert.deepEqual(lags.map((entry) => entry.lag), [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]);
  const best = lags.reduce((top, entry) => (entry.correlation > top.correlation ? entry : top));
  assert.equal(best.lag, 2);
  assert.ok(Math.abs(best.correlation - 1) < 1e-12);
  assert.ok(lags.filter((entry) => entry.lag !== 2).every((entry) => Math.abs(entry.correlation) < 0.3));
});

test('leadLag gives the mirrored lag when the arguments are swapped', () => {
  const next = seeded(11);
  const leader = Float64Array.from({ length: 400 }, () => next());
  const follower = Float64Array.from(leader, (_, i) => (i >= 2 ? leader[i - 2] : NaN));
  const lags = leadLag(leader, follower, 5);
  const best = lags.reduce((top, entry) => (entry.correlation > top.correlation ? entry : top));
  assert.equal(best.lag, -2);
  assert.ok(Math.abs(best.correlation - 1) < 1e-12);
});

test('leadLag at lag 0 is the plain correlation, and a lag beyond the data is NaN', () => {
  const a = floats(1, 4, 2, 8, 5, 7);
  const b = floats(3, 1, 4, 1, 5, 9);
  const lags = leadLag(a, b, 7);
  assert.equal(lags.length, 15);
  assert.equal(lags[7].lag, 0);
  assert.equal(lags[7].correlation, correlation(a, b));
  assert.ok(Number.isNaN(lags[0].correlation));
  assert.ok(Number.isNaN(lags[14].correlation));
});

test('leadLag lines a[i] up with b[i - lag] on the shifted pairs', () => {
  const a = floats(0, 0, 1, 5, 2, 7);
  const b = floats(1, 5, 2, 7, 0, 0);
  const lags = leadLag(a, b, 2);
  assert.equal(lags[4].correlation, correlation(a.subarray(2), b.subarray(0, 4)));
  assert.equal(lags[0].correlation, correlation(a.subarray(0, 4), b.subarray(2)));
});

test('currencyReturns recovers planted returns exactly from three consistent pairs', () => {
  const next = seeded(3);
  const currencies = ['EUR', 'USD', 'GBP'];
  const planted = plantedReturns(3, 50, next);
  const pairs: PairReturns[] = [
    { base: 'EUR', quote: 'USD', returns: planted[0].map((value, t) => value - planted[1][t]) },
    { base: 'GBP', quote: 'USD', returns: planted[2].map((value, t) => value - planted[1][t]) },
    { base: 'EUR', quote: 'GBP', returns: planted[0].map((value, t) => value - planted[2][t]) },
  ];
  const solved = currencyReturns(currencies, pairs);
  assert.equal(solved.length, 3);
  solved.forEach((series, c) => closeTo(series, planted[c], 1e-14));
});

test('currencyReturns follows the order of the currencies it is given', () => {
  const next = seeded(4);
  const planted = plantedReturns(3, 20, next);
  const pairs = pairsOf(['EUR', 'USD', 'GBP'], planted);
  const solved = currencyReturns(['GBP', 'EUR', 'USD'], pairs);
  closeTo(solved[0], planted[2], 1e-14);
  closeTo(solved[1], planted[0], 1e-14);
  closeTo(solved[2], planted[1], 1e-14);
});

test('currencyReturns on the complete 8 currency, 28 pair case matches the closed form', () => {
  const next = seeded(5);
  const currencies = ['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD'];
  const length = 200;
  const pairs: PairReturns[] = [];
  for (let b = 0; b < currencies.length; b++) {
    for (let q = b + 1; q < currencies.length; q++) {
      pairs.push({ base: currencies[b], quote: currencies[q], returns: Float64Array.from({ length }, () => next() * 0.01) });
    }
  }
  assert.equal(pairs.length, 28);
  const solved = currencyReturns(currencies, pairs);
  currencies.forEach((currency, c) => {
    const expected = new Float64Array(length);
    for (const pair of pairs) {
      if (pair.base === currency) pair.returns.forEach((value, t) => (expected[t] += value / currencies.length));
      if (pair.quote === currency) pair.returns.forEach((value, t) => (expected[t] -= value / currencies.length));
    }
    closeTo(solved[c], expected, 1e-12);
  });
  for (let t = 0; t < length; t++) assert.ok(Math.abs(solved.reduce((sum, series) => sum + series[t], 0)) < 1e-12);
});

test('currencyReturns still solves a bar from the remaining pairs when one is missing', () => {
  const next = seeded(6);
  const planted = plantedReturns(3, 4, next);
  const pairs = pairsOf(['EUR', 'USD', 'GBP'], planted);
  pairs[2].returns[1] = NaN;
  const solved = currencyReturns(['EUR', 'USD', 'GBP'], pairs);
  solved.forEach((series, c) => closeTo(series, planted[c], 1e-14));
});

test('currencyReturns gives NaN to a currency no finite pair connects, and solves the rest', () => {
  const next = seeded(8);
  const currencies = ['EUR', 'USD', 'GBP', 'JPY'];
  const planted = plantedReturns(4, 3, next);
  const pairs = pairsOf(currencies, planted);
  pairs.forEach((pair) => {
    if (pair.base === 'JPY' || pair.quote === 'JPY') pair.returns[1] = NaN;
  });
  const solved = currencyReturns(currencies, pairs);
  assert.ok(Number.isNaN(solved[3][1]));
  for (const t of [0, 2]) solved.forEach((series, c) => assert.ok(Math.abs(series[t] - planted[c][t]) < 1e-14));
  const mean = (planted[0][1] + planted[1][1] + planted[2][1]) / 3;
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(solved[c][1] - (planted[c][1] - mean)) < 1e-14);
});

test('currencyReturns solves only the largest group and takes the earliest on a tie', () => {
  const currencies = ['EUR', 'USD', 'GBP', 'JPY', 'CHF'];
  const pairs: PairReturns[] = [
    { base: 'GBP', quote: 'JPY', returns: floats(0.02, 0.02, NaN) },
    { base: 'EUR', quote: 'USD', returns: floats(0.01, 0.01, 0.01) },
    { base: 'JPY', quote: 'CHF', returns: floats(0.03, NaN, NaN) },
  ];
  const solved = currencyReturns(currencies, pairs);
  const chfFirst = -0.08 / 3;
  closeTo(solved[0], floats(NaN, 0.005, 0.005), 1e-15);
  closeTo(solved[1], floats(NaN, -0.005, -0.005), 1e-15);
  closeTo(solved[2], floats(0.05 + chfFirst, NaN, NaN), 1e-15);
  closeTo(solved[3], floats(0.03 + chfFirst, NaN, NaN), 1e-15);
  closeTo(solved[4], floats(chfFirst, NaN, NaN), 1e-15);
});

test('currencyReturns is NaN everywhere on a bar with no finite pair and ignores unknown currencies', () => {
  const pairs: PairReturns[] = [
    { base: 'EUR', quote: 'USD', returns: floats(NaN, 0.01) },
    { base: 'EUR', quote: 'XAU', returns: floats(0.5, 0.5) },
    { base: 'EUR', quote: 'EUR', returns: floats(0.7, 0.7) },
  ];
  const solved = currencyReturns(['EUR', 'USD'], pairs);
  closeTo(solved[0], floats(NaN, 0.005), 1e-15);
  closeTo(solved[1], floats(NaN, -0.005), 1e-15);
  assert.deepEqual(currencyReturns(['EUR', 'USD'], []).map((series) => series.length), [0, 0]);
});

test('currencyReturns on noisy pairs is the least squares fit with returns summing to zero', () => {
  const next = seeded(9);
  const currencies = ['EUR', 'USD', 'GBP', 'JPY', 'CHF'];
  const length = 30;
  const planted = plantedReturns(5, length, next);
  const links: readonly [number, number][] = [[0, 1], [2, 1], [0, 2], [3, 1], [3, 4], [4, 0], [2, 4]];
  const pairs: PairReturns[] = links.map(([b, q]) => ({
    base: currencies[b],
    quote: currencies[q],
    returns: planted[b].map((value, t) => value - planted[q][t] + next() * 0.004),
  }));
  const solved = currencyReturns(currencies, pairs);
  for (let t = 0; t < length; t++) {
    const x = solved.map((series) => series[t]);
    assert.ok(Math.abs(x.reduce((sum, value) => sum + value, 0)) < 1e-12);
    const gradient = new Float64Array(currencies.length);
    links.forEach(([b, q], p) => {
      const residual = x[b] - x[q] - pairs[p].returns[t];
      gradient[b] += residual;
      gradient[q] -= residual;
    });
    closeTo(gradient, new Float64Array(currencies.length), 1e-12);
  }
});

test('currencyReturns on noisy pairs with gaps keeps the residual orthogonal within the connected group', () => {
  const next = seeded(10);
  const currencies = ['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'AUD'];
  const links: readonly [number, number][] = [[0, 1], [2, 1], [0, 2], [3, 4], [4, 0], [2, 4], [1, 4]];
  const pairs: PairReturns[] = links.map(([b, q]) => ({
    base: currencies[b],
    quote: currencies[q],
    returns: Float64Array.from({ length: 40 }, () => next() * 0.01),
  }));
  pairs[1].returns[5] = NaN;
  pairs[4].returns[5] = NaN;
  pairs[5].returns[9] = NaN;
  const solved = currencyReturns(currencies, pairs);
  for (let t = 0; t < 40; t++) {
    const gradient = new Float64Array(currencies.length);
    links.forEach(([b, q], p) => {
      if (!Number.isFinite(pairs[p].returns[t])) return;
      const residual = solved[b][t] - solved[q][t] - pairs[p].returns[t];
      gradient[b] += residual;
      gradient[q] -= residual;
    });
    closeTo(gradient, new Float64Array(currencies.length), 1e-12);
    const finite = solved.map((series) => series[t]).filter((value) => Number.isFinite(value));
    assert.ok(Math.abs(finite.reduce((sum, value) => sum + value, 0)) < 1e-12);
    assert.ok(Number.isNaN(solved[5][t]));
  }
});

test('currencyReturns solves 8 currencies, 28 pairs and 100000 bars in a few seconds', (t) => {
  const next = seeded(12);
  const currencies = ['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD'];
  const length = 100000;
  const pairs: PairReturns[] = [];
  for (let b = 0; b < currencies.length; b++) {
    for (let q = b + 1; q < currencies.length; q++) {
      pairs.push({ base: currencies[b], quote: currencies[q], returns: Float64Array.from({ length }, () => next() * 0.01) });
    }
  }
  const started = performance.now();
  const solved = currencyReturns(currencies, pairs);
  const elapsed = performance.now() - started;
  t.diagnostic(`100000 bars solved in ${Math.round(elapsed)} ms`);
  assert.equal(solved.length, 8);
  assert.equal(solved[0].length, length);
  assert.ok(elapsed < 10000, `took ${elapsed} ms`);
});
