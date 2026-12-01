import type { DecayState } from '../../../shared/study';

// The decay monitor: a CUSUM of the log-likelihood that a setup's live outcomes come from "no edge"
// (the all-days rate, or a mean of 0) rather than from what the study measured. It adds evidence one
// event at a time and forgets it when outcomes favour the study, so it flags a drift soon after it
// starts and rarely flags a setup that is only having an ordinary bad run.

// About 20 to 1 for no edge.
export const DECAY_THRESHOLD = 3;
// Fewer live events than this and nothing is said.
export const MIN_LIVE_EVENTS = 5;
// Rates are kept off 0 and 1, where a single event would decide everything.
const RATE_FLOOR = 0.02;

const clamp = (rate: number) => Math.min(1 - RATE_FLOOR, Math.max(RATE_FLOOR, rate));

function cusum(increments: readonly number[]): number[] {
  let sum = 0;
  return increments.map((increment) => (sum = Math.max(0, sum + increment)));
}

// Each event is a hit (1) or not (0); `expected` is the study's rate, `reference` the all-days rate.
export function rateCusum(hits: readonly number[], expected: number, reference: number): number[] {
  const study = clamp(expected);
  const none = clamp(reference);
  return cusum(hits.map((hit) => (hit ? Math.log(none / study) : Math.log((1 - none) / (1 - study)))));
}

// Each event's value (a mean's outcome, or a trade's R) against the study's mean, drifting to `reference`.
export function meanCusum(values: readonly number[], expected: number, reference: number, spread: number): number[] {
  if (!(spread > 0)) return values.map(() => 0);
  const shift = (reference - expected) / (spread * spread);
  return cusum(values.map((value) => shift * (value - (expected + reference) / 2)));
}

// A trade setup's edge is only ever above 0R; a rate or a mean needs to differ from its reference.
export function decayState(metric: 'rate' | 'mean' | 'R', expected: number | null, reference: number | null, path: readonly number[]): DecayState {
  if (expected === null || reference === null || (metric === 'R' ? expected <= 0 : expected === reference)) return 'noEdge';
  if (path.length < MIN_LIVE_EVENTS) return 'thin';
  return (path.at(-1) ?? 0) >= DECAY_THRESHOLD ? 'drifting' : 'steady';
}
