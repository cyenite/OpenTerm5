import assert from 'node:assert/strict';
import { test } from 'node:test';
import { benjaminiHochberg, binomialTwoSided, chiSquareSurvival, fisherTwoSided, logGamma, oneSampleT, regularizedBeta, regularizedGammaUpper, studentCritical, studentTwoSided, welchT } from './statistics';

const near = (actual: number, expected: number, tolerance: number, label = '') => assert.ok(Math.abs(actual - expected) <= tolerance, `${label} ${actual} against ${expected}`);

test('log gamma matches factorials and the half-integer value', () => {
  near(logGamma(1), 0, 1e-12);
  near(logGamma(6), Math.log(120), 1e-12);
  near(logGamma(0.5), Math.log(Math.sqrt(Math.PI)), 1e-12);
  near(logGamma(101), [...Array(100)].reduce((sum, _, index) => sum + Math.log(index + 1), 0), 1e-9);
});

test('the regularized incomplete beta function meets its known values', () => {
  near(regularizedBeta(0.5, 2, 2), 0.5, 1e-12, 'symmetric');
  near(regularizedBeta(0.3, 1, 1), 0.3, 1e-12, 'uniform');
  near(regularizedBeta(0.2, 2, 1), 0.04, 1e-12, 'x squared');
  near(regularizedBeta(0.2, 1, 3), 1 - 0.8 ** 3, 1e-12);
});

test('two-sided t probabilities meet the textbook critical values', () => {
  const critical: [number, number][] = [[1, 12.706], [2, 4.303], [5, 2.571], [10, 2.228], [20, 2.086], [30, 2.042], [120, 1.98]];
  for (const [df, t] of critical) near(studentTwoSided(t, df), 0.05, 3e-4, `df ${df}`);
  near(studentTwoSided(1.96, 1e7), 0.05, 2e-4, 'normal limit');
  near(studentTwoSided(0, 7), 1, 1e-12);
  near(studentTwoSided(-2.228, 10), studentTwoSided(2.228, 10), 1e-15, 'symmetric');
  near(studentCritical(0.05, 10), 2.228, 1e-3);
});

test('the exact binomial test sums every outcome no likelier than the one seen', () => {
  near(binomialTwoSided(9, 10, 0.5), 22 / 1024, 1e-12, 'nine of ten');
  near(binomialTwoSided(7, 10, 0.5), 0.34375, 1e-12, 'seven of ten');
  near(binomialTwoSided(0, 5, 0.4), 0.6 ** 5 + 5 * 0.4 ** 4 * 0.6 + 0.4 ** 5, 1e-12, 'skewed null');
  near(binomialTwoSided(5, 10, 0.5), 1, 1e-12);
  assert.ok(Number.isNaN(binomialTwoSided(3, 0, 0.5)));
});

test('the exact Fisher test meets the published dieting example and brute force', () => {
  near(fisherTwoSided(1, 9, 11, 3), 0.002759, 2e-6, 'dieting');
  near(fisherTwoSided(3, 1, 1, 3), 0.4857, 1e-4, 'tea');
  near(fisherTwoSided(5, 5, 5, 5), 1, 1e-12);
});

test('one-sample and Welch t tests give their statistic, degrees of freedom and interval', () => {
  const values = [1, 2, 3, 4, 5];
  const one = oneSampleT(values, 0)!;
  near(one.t, 3 / Math.sqrt(2.5 / 5), 1e-12);
  assert.equal(one.df, 4);
  near(one.p, studentTwoSided(one.t, 4), 1e-15);
  near(one.high - one.difference, 2.776 * Math.sqrt(2.5 / 5), 2e-3, 'interval uses t at 4 degrees of freedom');
  const welch = welchT([1, 2, 3, 4, 5], [2, 4, 6, 8])!;
  near(welch.difference, 3 - 5, 1e-12);
  const first = 2.5 / 5;
  const second = (20 / 3) / 4;
  near(welch.df, (first + second) ** 2 / (first ** 2 / 4 + second ** 2 / 3), 1e-9);
  assert.equal(oneSampleT([1], 0), null);
  assert.equal(welchT([1, 1, 1], [1, 1]), null, 'no spread, no test');
});

test('Benjamini-Hochberg q-values keep order, are monotone in p and skip unknowns', () => {
  const q = benjaminiHochberg([0.01, 0.04, 0.03, 0.005, Number.NaN]);
  near(q[3], 0.02, 1e-12);
  near(q[0], 0.02, 1e-12);
  near(q[2], 0.04, 1e-12);
  near(q[1], 0.04, 1e-12);
  assert.ok(Number.isNaN(q[4]));
  assert.deepEqual(benjaminiHochberg([]), []);
  near(benjaminiHochberg([0.5])[0], 0.5, 1e-12);
});

test('chi-square tail probabilities meet the textbook critical values', () => {
  const critical: [number, number][] = [[1, 3.841], [2, 5.991], [5, 11.07], [10, 18.307], [30, 43.773]];
  for (const [df, value] of critical) near(chiSquareSurvival(value, df), 0.05, 2e-4, `df ${df}`);
  near(chiSquareSurvival(2, 2), Math.exp(-1), 1e-12, 'two degrees of freedom are exponential');
  near(regularizedGammaUpper(1, 3), Math.exp(-3), 1e-12);
  near(chiSquareSurvival(0, 4), 1, 1e-12);
});

