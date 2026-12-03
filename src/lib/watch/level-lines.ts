import type { Reader } from '../conditions/expression';
import type { Tape } from '../conditions/model';
import { lastClosed } from './watch-engine';

// The day levels a watch reads (asia.high, prev.low) as lines on the chart, one for each stretch of a
// trading day over which the level holds one value. Segments are built once over a tape's bars and
// cut at the replay clock when shown, so a line never starts before the bar that made it known.

export interface LevelSegment {
  readonly name: string;
  readonly price: number;
  readonly last: number;
  readonly first: number;
}

export interface LevelLine {
  readonly key: string;
  readonly name: string;
  readonly price: number;
  // Chart times in ms: the first bar's start and the end of the last bar closed by the clock.
  readonly to: number;
  readonly from: number;
}

export function levelSegments(tape: Tape, name: string, read: Reader): LevelSegment[] {
  const segments: LevelSegment[] = [];
  let first = -1;
  let price = Number.NaN;
  for (let index = 0; index <= tape.length; index++) {
    const value = index < tape.length ? read(index) : Number.NaN;
    if (first >= 0 && value === price && tape.day[index] === tape.day[first]) continue;
    if (first >= 0) segments.push({ name, price, last: index - 1, first });
    first = Number.isFinite(value) ? index : -1;
    price = value;
  }
  return segments;
}

export function levelLinesAt(tape: Tape, segments: readonly LevelSegment[], clock: number): LevelLine[] {
  const closed = lastClosed(tape, clock);
  return segments
    .filter((segment) => segment.first <= closed)
    .map((segment) => ({
      key: `${segment.name}:${tape.time[segment.first]}`,
      name: segment.name,
      price: segment.price,
      to: (tape.time[Math.min(segment.last, closed)] + tape.period) * 1000,
      from: tape.time[segment.first] * 1000,
    }));
}
