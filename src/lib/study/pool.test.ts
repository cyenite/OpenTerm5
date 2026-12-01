import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Measurement } from './measure';
import { describePool, poolMeasurements } from './pool';

// Just the fields pooling reads.
function rateMeasurement(hits: number, n: number): Measurement {
  return { thenRate: { n, hits, rate: hits / n, low: 0, high: 1 }, thenType: 'boolean' } as unknown as Measurement;
}

function meanMeasurement(mean: number, error: number, n: number): Measurement {
  return { thenMean: { t: mean / error, p: 0.5, df: n - 1, low: mean - 2 * error, high: mean + 2 * error, error, difference: mean }, thenSpread: { n, mean, p25: 0, p50: 0, p75: 0 }, thenType: 'number' } as unknown as Measurement;
}

test('markets that agree are pooled and a thin one leans hard on the family', () => {
  const study = poolMeasurements([
    { symbol: 'EURUSD', measurement: rateMeasurement(60, 100) },
    { symbol: 'GBPUSD', measurement: rateMeasurement(58, 100) },
    { symbol: 'AUDUSD', measurement: rateMeasurement(9, 10) },
  ], 'rate')!;
  assert.ok(Math.abs(study.pooled - 127 / 210) < 1e-12);
  assert.equal(study.df, 2);
  assert.ok(study.p > 0.05, `p ${study.p}`);
  const thin = study.members.find((member) => member.symbol === 'AUDUSD')!;
  assert.equal(thin.value, 0.9);
  assert.ok(thin.shrunk < 0.7, `a nine of ten on one market is mostly luck: ${thin.shrunk}`);
  assert.match(describePool(study, 'X'), /no clear sign .* the shrunk values/);
});

test('markets that differ beyond chance are left to stand on their own', () => {
  const study = poolMeasurements([
    { symbol: 'EURUSD', measurement: rateMeasurement(80, 100) },
    { symbol: 'USDJPY', measurement: rateMeasurement(20, 100) },
  ], 'rate')!;
  assert.ok(study.p < 0.001);
  assert.ok(Math.abs(study.members[0].shrunk - 0.8) < 0.02, 'with real differences the pull is slight');
  assert.match(describePool(study, 'X'), /they behave differently/);
});

test('means are pooled by inverse variance with Cochran\'s Q and pulled by the spread between markets', () => {
  const alike = poolMeasurements([
    { symbol: 'A', measurement: meanMeasurement(0.2, 0.1, 100) },
    { symbol: 'B', measurement: meanMeasurement(0.25, 0.1, 100) },
    { symbol: 'C', measurement: meanMeasurement(0.9, 0.6, 10) },
  ], 'mean')!;
  assert.ok(alike.p > 0.05);
  assert.ok(alike.members.every((member) => Math.abs(member.shrunk - alike.pooled) < 1e-12), 'no spread between markets beyond noise means full pooling');
  const apart = poolMeasurements([
    { symbol: 'A', measurement: meanMeasurement(0.5, 0.05, 100) },
    { symbol: 'B', measurement: meanMeasurement(-0.5, 0.05, 100) },
  ], 'mean')!;
  assert.ok(apart.p < 0.001);
  assert.ok(apart.members[0].shrunk > 0.45);
  assert.equal(poolMeasurements([{ symbol: 'A', measurement: meanMeasurement(0.2, 0.1, 100) }], 'mean'), null);
});
