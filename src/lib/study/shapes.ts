import type { ExpressionScope } from './expression';
import { foldsOf } from './measure';
import type { Tape, TradingDay } from './model';

// A day's path: (close - the day's open) / its 14-day average range at the end of every half hour
// from 17:00 New York, carried forward over half hours without bars.
export const SLOTS = 48;
export const SLOT_MINUTES = 30;
const SMALLEST = 3;
const LARGEST = 10;
const STARTS = 8;
const ROUNDS = 50;
// A shape is steady when every period has at least half the share it has over all days.
const STEADY = 0.5;

export interface DayShapes {
  readonly days: readonly TradingDay[];
  readonly paths: readonly Float64Array[];
  // Shape number per day in `days`, 0 for the most common shape.
  readonly assignment: Int32Array;
  readonly medoids: readonly number[];
  readonly count: number;
  readonly silhouette: number;
  readonly byPeriod: readonly (readonly number[])[];
}

export function dayPath(tape: Tape, day: TradingDay): Float64Array {
  const path = new Float64Array(SLOTS);
  let last = 0;
  let bar = day.first;
  for (let slot = 0; slot < SLOTS; slot++) {
    const end = (slot + 1) * SLOT_MINUTES;
    while (bar <= day.last && tape.minute[bar] < end) last = (tape.close[bar++] - day.open) / day.atr;
    path[slot] = last;
  }
  return path;
}

function distance(left: Float64Array, right: Float64Array): number {
  let total = 0;
  for (let slot = 0; slot < SLOTS; slot++) total += (left[slot] - right[slot]) ** 2;
  return Math.sqrt(total);
}

export function seeded(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

// k-medoids: seeded like k-means++ (each new medoid drawn in proportion to its squared distance from
// the nearest chosen one), then assign and move each medoid to its group's most central day until
// nothing changes; the cheapest of several seeds wins.
export function kMedoids(matrix: readonly Float64Array[], k: number, seed: number): { medoids: number[]; assignment: Int32Array; cost: number } {
  const n = matrix.length;
  const random = seeded(seed);
  let best: { medoids: number[]; assignment: Int32Array; cost: number } | null = null;
  for (let start = 0; start < STARTS; start++) {
    const medoids = [Math.floor(random() * n)];
    while (medoids.length < k) {
      const weights = matrix.map((row) => Math.min(...medoids.map((medoid) => row[medoid])) ** 2);
      let pick = random() * weights.reduce((sum, weight) => sum + weight, 0);
      let index = 0;
      while (index < n - 1 && pick >= weights[index]) pick -= weights[index++];
      if (!medoids.includes(index)) medoids.push(index);
      else medoids.push(matrix.findIndex((_, candidate) => !medoids.includes(candidate)));
    }
    const assignment = new Int32Array(n);
    for (let round = 0; round < ROUNDS; round++) {
      for (let index = 0; index < n; index++) {
        let nearest = 0;
        for (let group = 1; group < k; group++) if (matrix[index][medoids[group]] < matrix[index][medoids[nearest]]) nearest = group;
        assignment[index] = nearest;
      }
      let isMoved = false;
      for (let group = 0; group < k; group++) {
        const members = [...assignment.keys()].filter((index) => assignment[index] === group);
        if (!members.length) continue;
        let centre = members[0];
        let lowest = Number.POSITIVE_INFINITY;
        for (const candidate of members) {
          let sum = 0;
          for (const member of members) sum += matrix[candidate][member];
          if (sum < lowest) {
            lowest = sum;
            centre = candidate;
          }
        }
        if (centre !== medoids[group]) {
          medoids[group] = centre;
          isMoved = true;
        }
      }
      if (!isMoved) break;
    }
    const cost = assignment.reduce((sum, group, index) => sum + matrix[index][medoids[group]], 0);
    if (!best || cost < best.cost) best = { medoids: [...medoids], assignment: Int32Array.from(assignment), cost };
  }
  return best!;
}

// Mean silhouette: how much nearer each day is to its own group than to the next nearest one.
export function silhouette(matrix: readonly Float64Array[], assignment: Int32Array, k: number): number {
  let total = 0;
  for (let index = 0; index < matrix.length; index++) {
    const sums = new Float64Array(k);
    const counts = new Int32Array(k);
    for (let other = 0; other < matrix.length; other++) {
      if (other === index) continue;
      sums[assignment[other]] += matrix[index][other];
      counts[assignment[other]]++;
    }
    const own = assignment[index];
    if (!counts[own]) continue;
    const inside = sums[own] / counts[own];
    let outside = Number.POSITIVE_INFINITY;
    for (let group = 0; group < k; group++) if (group !== own && counts[group]) outside = Math.min(outside, sums[group] / counts[group]);
    total += Number.isFinite(outside) ? (outside - inside) / Math.max(inside, outside) : 0;
  }
  return total / matrix.length;
}

// The day shapes of a tape's complete days: the number of shapes with the best silhouette from 3 to 10,
// numbered from the most common.
export function dayShapes(tape: Tape, seed = 7, until = Infinity): DayShapes | null {
  const days = tape.days.filter((day) => day.isComplete && Number.isFinite(day.atr) && day.atr > 0 && day.day < until);
  if (days.length < 30) return null;
  const paths = days.map((day) => dayPath(tape, day));
  const matrix = paths.map((left) => Float64Array.from(paths, (right) => distance(left, right)));
  let chosen: { k: number; medoids: number[]; assignment: Int32Array; score: number } | null = null;
  for (let k = SMALLEST; k <= LARGEST; k++) {
    const { medoids, assignment } = kMedoids(matrix, k, seed + k);
    const score = silhouette(matrix, assignment, k);
    if (!chosen || score > chosen.score) chosen = { k, medoids, assignment, score };
  }
  const { k, medoids, assignment, score } = chosen!;
  const sizes = Array.from({ length: k }, (_, group) => assignment.filter((value) => value === group).length);
  const order = sizes.map((_, group) => group).sort((left, right) => sizes[right] - sizes[left] || left - right);
  const renumber = new Int32Array(k);
  order.forEach((group, rank) => { renumber[group] = rank; });
  const numbered = Int32Array.from(assignment, (group) => renumber[group]);
  const byPeriod = foldsOf(days).map((fold) => {
    const indices = fold.map((day) => days.indexOf(day));
    return Array.from({ length: k }, (_, shape) => indices.filter((index) => numbered[index] === shape).length / indices.length);
  });
  return { days, paths, assignment: numbered, medoids: order.map((group) => medoids[group]), count: k, silhouette: score, byPeriod };
}

export function isSteady(shapes: DayShapes, shape: number): boolean {
  const share = shapes.assignment.filter((value) => value === shape).length / shapes.days.length;
  return shapes.byPeriod.every((period) => period[shape] >= STEADY * share);
}

const cache = new WeakMap<Tape, Map<number, DayShapes | null>>();

// Shapes are fitted once per tape (a new archive version is a new tape) and per cutoff: the exam fits
// them on the study's days only, which numbers them exactly as the study's own shorter tape did.
export function shapesOf(tape: Tape, until = Infinity): DayShapes | null {
  let fitted = cache.get(tape);
  if (!fitted) cache.set(tape, fitted = new Map());
  if (!fitted.has(until)) fitted.set(until, dayShapes(tape, 7, until));
  return fitted.get(until)!;
}

// "prev.shape": the shape of the latest complete day before the bar's day, known at the bar; and for
// then only, "final.shape": the day's own shape. Numbered from 1, the most common.
// With a cutoff, a day from it on takes the shape whose medoid path is nearest its own.
export function withShapes(tape: Tape, scope: ExpressionScope, isOutcome: boolean, until = Infinity): ExpressionScope {
  const shapes = shapesOf(tape, until);
  if (!shapes) return scope;
  const shapeOfDay = new Map(shapes.days.map((day, index) => [day.day, shapes.assignment[index] + 1] as const));
  if (Number.isFinite(until)) {
    const medoids = shapes.medoids.map((index) => shapes.paths[index]);
    for (const day of tape.days.filter((candidate) => candidate.day >= until && candidate.isComplete && Number.isFinite(candidate.atr) && candidate.atr > 0)) {
      const path = dayPath(tape, day);
      const distances = medoids.map((medoid) => distance(path, medoid));
      shapeOfDay.set(day.day, distances.indexOf(Math.min(...distances)) + 1);
    }
  }
  const previousOfDay = new Map<number, number>();
  let previous = Number.NaN;
  for (const day of tape.days) {
    previousOfDay.set(day.day, previous);
    previous = shapeOfDay.get(day.day) ?? previous;
  }
  const dayAt = (index: number) => tape.days[tape.day[index]]?.day ?? Number.NaN;
  const values = { ...scope.values, 'prev.shape': (index: number) => previousOfDay.get(dayAt(index)) ?? Number.NaN };
  return { ...scope, values: isOutcome ? { ...values, 'final.shape': (index: number) => shapeOfDay.get(dayAt(index)) ?? Number.NaN } : values };
}
