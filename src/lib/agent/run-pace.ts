import { replaySpeeds, type ReplaySpeed } from '../replay-model';

// How fast a run plays between wakes, so a person can follow it. Auto reads the moment and moves the
// backtest's own chart at a steady number of bars a second, whatever the replay's step: brisk while
// waiting for a setup, slower with a trade open, slowest when price nears a level a watch waits on,
// so the approach and the reaction can be seen. A fixed speed overrides it.

export type RunSpeed = 'auto' | ReplaySpeed;

export const runSpeeds: readonly RunSpeed[] = ['auto', ...replaySpeeds.map((speed) => speed.key)];

// Declaration order is the order auto checks them in.
export const runPaces = [
  { key: 'trade', label: 'a trade is open', barsPerSecond: 3 },
  { key: 'near', label: 'near a watched level', barsPerSecond: 1.5 },
  { key: 'clear', label: 'waiting for a setup', barsPerSecond: 6 },
] as const;

export type RunPace = (typeof runPaces)[number];

export const NEAR_ATRS = 1;

export interface PaceInput {
  readonly hasPosition: boolean;
  // How far price is from the nearest watched level, in ATR; null with none.
  readonly proximity: number | null;
}

const paceOf = (key: RunPace['key']) => runPaces.find((pace) => pace.key === key)!;

export function autoPace(input: PaceInput): RunPace {
  if (input.hasPosition) return paceOf('trade');
  if (input.proximity !== null && input.proximity <= NEAR_ATRS) return paceOf('near');
  return paceOf('clear');
}

// The delay between replay steps, in ms. `stepsPerBar` is how many steps make one bar of the
// backtest's chart (an M15 chart stepped at M5 takes three).
export function paceDelay(speed: RunSpeed, pace: RunPace, stepsPerBar = 1): number {
  if (speed !== 'auto') return replaySpeeds.find((candidate) => candidate.key === speed)?.delay ?? 1000;
  return Math.round(1000 / (pace.barsPerSecond * Math.max(1, stepsPerBar)));
}
