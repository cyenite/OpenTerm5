import type { Measurement } from './measure';
import { chiSquareSurvival } from './statistics';

const Z = 1.96;

export type PoolMetric = 'rate' | 'mean' | 'R';

export interface PoolMember {
  readonly symbol: string;
  readonly n: number;
  readonly value: number;
  readonly shrunk: number;
}

export interface PoolStudy {
  readonly metric: PoolMetric;
  readonly members: readonly PoolMember[];
  readonly pooled: number;
  readonly low: number;
  readonly high: number;
  readonly total: number;
  // Do the markets differ beyond chance? Chi-square for rates, Cochran's Q for means.
  readonly statistic: number;
  readonly df: number;
  readonly p: number;
}

interface Estimate {
  readonly symbol: string;
  readonly n: number;
  readonly value: number;
  readonly hits: number;
  readonly error: number;
}

function estimateOf(symbol: string, measurement: Measurement, metric: PoolMetric): Estimate | null {
  if (metric === 'rate') {
    const rate = measurement.thenRate;
    return rate && rate.n ? { symbol, n: rate.n, value: rate.rate, hits: rate.hits, error: Number.NaN } : null;
  }
  const test = metric === 'R' ? measurement.trades?.test : measurement.thenMean;
  const n = metric === 'R' ? measurement.trades?.count ?? 0 : measurement.thenSpread?.n ?? 0;
  return test ? { symbol, n, value: test.difference, hits: Number.NaN, error: test.error } : null;
}

// Rates: the chi-square test of homogeneity, and each market's rate pulled toward the pooled one by a
// beta prior fitted by the method of moments (no pull when the markets differ no more than chance).
function poolRates(estimates: readonly Estimate[]): Omit<PoolStudy, 'metric'> {
  const total = estimates.reduce((sum, estimate) => sum + estimate.n, 0);
  const pooled = estimates.reduce((sum, estimate) => sum + estimate.hits, 0) / total;
  const statistic = estimates.reduce((sum, estimate) => sum + (estimate.hits - estimate.n * pooled) ** 2 / (estimate.n * pooled * (1 - pooled) || 1), 0);
  const meanSize = total / estimates.length;
  const observed = estimates.reduce((sum, estimate) => sum + estimate.n * (estimate.value - pooled) ** 2, 0) / total;
  const between = observed - (pooled * (1 - pooled)) / meanSize;
  const strength = between > 0 ? Math.max(0, (pooled * (1 - pooled)) / between - 1) : Number.POSITIVE_INFINITY;
  const members = estimates.map((estimate) => ({
    symbol: estimate.symbol,
    n: estimate.n,
    value: estimate.value,
    shrunk: Number.isFinite(strength) ? (estimate.hits + pooled * strength) / (estimate.n + strength) : pooled,
  }));
  const scale = 1 + (Z * Z) / total;
  const centre = (pooled + (Z * Z) / (2 * total)) / scale;
  const half = (Z * Math.sqrt((pooled * (1 - pooled)) / total + (Z * Z) / (4 * total * total))) / scale;
  const df = estimates.length - 1;
  return { members, pooled, low: Math.max(0, centre - half), high: Math.min(1, centre + half), total, statistic, df, p: chiSquareSurvival(statistic, df) };
}

// Means: Cochran's Q, the DerSimonian-Laird spread between markets, and each market's mean pulled
// toward the random-effects mean in proportion to how noisy it is.
function poolMeans(estimates: readonly Estimate[]): Omit<PoolStudy, 'metric'> {
  const usable = estimates.filter((estimate) => estimate.error > 0);
  const weights = usable.map((estimate) => 1 / estimate.error ** 2);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const fixed = usable.reduce((sum, estimate, index) => sum + weights[index] * estimate.value, 0) / weightSum;
  const statistic = usable.reduce((sum, estimate, index) => sum + weights[index] * (estimate.value - fixed) ** 2, 0);
  const df = usable.length - 1;
  const spread = Math.max(0, (statistic - df) / (weightSum - weights.reduce((sum, weight) => sum + weight ** 2, 0) / weightSum));
  const randomWeights = usable.map((estimate) => 1 / (estimate.error ** 2 + spread));
  const randomSum = randomWeights.reduce((sum, weight) => sum + weight, 0);
  const pooled = usable.reduce((sum, estimate, index) => sum + randomWeights[index] * estimate.value, 0) / randomSum;
  const margin = Z * Math.sqrt(1 / randomSum);
  const members = usable.map((estimate) => ({
    symbol: estimate.symbol,
    n: estimate.n,
    value: estimate.value,
    shrunk: spread > 0 ? (spread * estimate.value + estimate.error ** 2 * pooled) / (spread + estimate.error ** 2) : pooled,
  }));
  return { members, pooled, low: pooled - margin, high: pooled + margin, total: usable.reduce((sum, estimate) => sum + estimate.n, 0), statistic, df, p: chiSquareSurvival(statistic, df) };
}

export function poolMeasurements(measurements: readonly { readonly symbol: string; readonly measurement: Measurement }[], metric: PoolMetric): PoolStudy | null {
  const estimates = measurements.map(({ symbol, measurement }) => estimateOf(symbol, measurement, metric)).filter((estimate): estimate is Estimate => !!estimate);
  if (estimates.length < 2) return null;
  return { metric, ...(metric === 'rate' ? poolRates(estimates) : poolMeans(estimates)) };
}

const show = (metric: PoolMetric, value: number) => {
  if (Number.isNaN(value)) return 'n/a';
  if (metric === 'rate') return `${Math.round(value * 100)}%`;
  if (metric === 'R') return `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`;
  return value.toFixed(4);
};

export function describePool(study: PoolStudy, subject: string): string {
  const differ = study.p <= 0.05
    ? `yes (p ${study.p.toFixed(3)}): they behave differently, so judge each on its own`
    : `no clear sign (p ${study.p.toFixed(3)}), so each market's estimate leans on the family's: the shrunk values`;
  return [
    `${subject} on ${study.members.length} markets, each market's own value and its value pulled toward the family's:`,
    ...study.members.map((member) => `  ${member.symbol}: ${show(study.metric, member.value)} over ${member.n}; shrunk ${show(study.metric, member.shrunk)}`),
    `Pooled: ${show(study.metric, study.pooled)} over ${study.total} (95% ${show(study.metric, study.low)} to ${show(study.metric, study.high)}). Do the markets differ beyond chance? ${study.metric === 'rate' ? 'Chi-square' : 'Cochran\'s Q'} ${study.statistic.toFixed(1)} on ${study.df} degrees of freedom: ${differ}.`,
  ].join('\n');
}
