// Significance for measurements: exact or standard tests, written out because the app has no
// statistics library. Every p-value is two-sided.

const EPSILON = 3e-16;
const TINY = 1e-300;
const ITERATIONS = 300;
const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

export function logGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - logGamma(1 - x);
  const shifted = x - 1;
  let sum = 0.99999999999980993;
  LANCZOS.forEach((coefficient, index) => { sum += coefficient / (shifted + index + 1); });
  const base = shifted + LANCZOS.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(base) - base + Math.log(sum);
}

// Lentz's continued fraction for the incomplete beta function.
function betaFraction(x: number, a: number, b: number): number {
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < TINY ? TINY : d);
  let fraction = d;
  for (let step = 1; step <= ITERATIONS; step++) {
    const even = (step * (b - step) * x) / ((a + 2 * step - 1) * (a + 2 * step));
    d = 1 / (Math.abs(1 + even * d) < TINY ? TINY : 1 + even * d);
    c = Math.abs(1 + even / c) < TINY ? TINY : 1 + even / c;
    fraction *= d * c;
    const odd = (-(a + step) * (a + b + step) * x) / ((a + 2 * step) * (a + 2 * step + 1));
    d = 1 / (Math.abs(1 + odd * d) < TINY ? TINY : 1 + odd * d);
    c = Math.abs(1 + odd / c) < TINY ? TINY : 1 + odd / c;
    const change = d * c;
    fraction *= change;
    if (Math.abs(change - 1) < EPSILON) break;
  }
  return fraction;
}

export function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  // The fraction converges fast only on one side of the mean, so the other side uses symmetry.
  return x < (a + 1) / (a + b + 2) ? (front * betaFraction(x, a, b)) / a : 1 - (front * betaFraction(1 - x, b, a)) / b;
}

export function studentTwoSided(t: number, df: number): number {
  if (!Number.isFinite(t) || !(df > 0)) return Number.NaN;
  return regularizedBeta(df / (df + t * t), df / 2, 0.5);
}

// The t value with the given two-sided p, by bisection.
export function studentCritical(p: number, df: number): number {
  let low = 0;
  let high = 1000;
  for (let step = 0; step < 200; step++) {
    const middle = (low + high) / 2;
    if (studentTwoSided(middle, df) > p) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

const logChoose = (n: number, k: number) => logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);

// Exact: the chance of an outcome no likelier than the one seen.
export function binomialTwoSided(hits: number, n: number, p0: number): number {
  if (!(n > 0) || hits < 0 || hits > n || !(p0 >= 0 && p0 <= 1)) return Number.NaN;
  if (p0 === 0 || p0 === 1) return hits === p0 * n ? 1 : 0;
  const logProbability = (k: number) => logChoose(n, k) + k * Math.log(p0) + (n - k) * Math.log(1 - p0);
  const observed = logProbability(hits);
  let total = 0;
  for (let k = 0; k <= n; k++) {
    const log = logProbability(k);
    if (log <= observed + 1e-7) total += Math.exp(log);
  }
  return Math.min(1, total);
}

// Exact for the 2 x 2 table [[a, b], [c, d]], two-sided in the same way.
export function fisherTwoSided(a: number, b: number, c: number, d: number): number {
  const rowOne = a + b;
  const columnOne = a + c;
  const total = a + b + c + d;
  if (!(total > 0)) return Number.NaN;
  const logProbability = (x: number) => logChoose(rowOne, x) + logChoose(total - rowOne, columnOne - x) - logChoose(total, columnOne);
  const observed = logProbability(a);
  let sum = 0;
  for (let x = Math.max(0, columnOne + rowOne - total); x <= Math.min(rowOne, columnOne); x++) {
    const log = logProbability(x);
    if (log <= observed + 1e-7) sum += Math.exp(log);
  }
  return Math.min(1, sum);
}

export interface TTest {
  readonly t: number;
  readonly p: number;
  readonly df: number;
  readonly low: number;
  readonly high: number;
  readonly error: number;
  readonly difference: number;
}

function moments(values: readonly number[]): { n: number; mean: number; variance: number } {
  const n = values.length;
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const variance = n > 1 ? values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1) : Number.NaN;
  return { n, mean, variance };
}

function tTest(difference: number, error: number, df: number): TTest | null {
  if (!(error > 0) || !(df > 0)) return null;
  const t = difference / error;
  const margin = studentCritical(0.05, df) * error;
  return { t, p: studentTwoSided(t, df), df, low: difference - margin, high: difference + margin, error, difference };
}

// Is the mean different from mu? With a 95% interval on the mean minus mu.
export function oneSampleT(values: readonly number[], mu = 0): TTest | null {
  if (values.length < 2) return null;
  const { n, mean, variance } = moments(values);
  return tTest(mean - mu, Math.sqrt(variance / n), n - 1);
}

// Do two groups' means differ, without assuming equal spreads? The difference is first minus second.
export function welchT(first: readonly number[], second: readonly number[]): TTest | null {
  if (first.length < 2 || second.length < 2) return null;
  const one = moments(first);
  const two = moments(second);
  const shareOne = one.variance / one.n;
  const shareTwo = two.variance / two.n;
  const df = (shareOne + shareTwo) ** 2 / (shareOne ** 2 / (one.n - 1) + shareTwo ** 2 / (two.n - 1));
  return tTest(one.mean - two.mean, Math.sqrt(shareOne + shareTwo), df);
}

// q-values in the given order: the smallest false discovery rate at which each test would be called
// a discovery among all of them. NaN entries are left out of the count and stay NaN.
export function benjaminiHochberg(pValues: readonly number[]): number[] {
  const ranked = pValues.map((p, index) => ({ p, index })).filter((entry) => !Number.isNaN(entry.p)).sort((left, right) => left.p - right.p);
  const q = new Array<number>(pValues.length).fill(Number.NaN);
  let running = 1;
  for (let position = ranked.length - 1; position >= 0; position--) {
    running = Math.min(running, (ranked[position].p * ranked.length) / (position + 1));
    q[ranked[position].index] = running;
  }
  return q;
}

// The regularized upper incomplete gamma function Q(a, x): a series below a + 1, Lentz's continued
// fraction above, where each converges quickly.
export function regularizedGammaUpper(a: number, x: number): number {
  if (x <= 0) return 1;
  const front = Math.exp(-x + a * Math.log(x) - logGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let step = 1; step <= ITERATIONS; step++) {
      term *= x / (a + step);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * EPSILON) break;
    }
    return Math.max(0, 1 - front * sum);
  }
  let b = x + 1 - a;
  let c = 1 / TINY;
  let d = 1 / b;
  let fraction = d;
  for (let step = 1; step <= ITERATIONS; step++) {
    const an = -step * (step - a);
    b += 2;
    d = an * d + b;
    d = 1 / (Math.abs(d) < TINY ? TINY : d);
    c = b + an / c;
    if (Math.abs(c) < TINY) c = TINY;
    const change = d * c;
    fraction *= change;
    if (Math.abs(change - 1) < EPSILON) break;
  }
  return Math.min(1, front * fraction);
}

// The chance of a chi-square statistic at least this large with these degrees of freedom.
export function chiSquareSurvival(statistic: number, df: number): number {
  if (!(df > 0) || !Number.isFinite(statistic)) return Number.NaN;
  return regularizedGammaUpper(df / 2, statistic / 2);
}
