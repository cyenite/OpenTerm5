import { foldsOf } from './measure';
import type { Tape, TradingDay } from './model';
import { SLOT_MINUTES, SLOTS, type DayShapes } from './shapes';
import { binomialTwoSided } from './statistics';

// When during the day a forecast is made: the last bar of Asia (the London open) or of London (the New
// York open). Declaration order is their order through the day.
export const decisionTimes = [
  { key: 'londonOpen', label: 'London open', phase: 0 },
  { key: 'newYorkOpen', label: 'New York open', phase: 1 },
] as const;

export type DecisionTime = (typeof decisionTimes)[number]['key'];

const ROUNDS = 400;
const LEARNING = 0.5;
const PENALTY = 0.01;
const WEEKDAYS = 5;

export interface ForecastSkill {
  readonly time: DecisionTime;
  readonly days: number;
  readonly accuracy: number;
  readonly baseAccuracy: number;
  // A shape describes the whole day, so the path so far already says much of it: the shape whose mean
  // path up to the decision is nearest is the guess a forecast has to beat to be worth anything.
  readonly pathAccuracy: number;
  // McNemar's exact test on the days only one of the two called right: is the forecast really better?
  readonly pathP: number;
  readonly logLoss: number;
  readonly baseLogLoss: number;
}

export interface Forecast {
  readonly day: number;
  readonly time: DecisionTime;
  readonly probabilities: readonly number[];
}

// What is known at the decision bar, all in the day's 14-day average range or as indicators.
function featuresAt(tape: Tape, day: TradingDay, index: number, previousShape: number, shapes: number): number[] {
  const close = tape.close[index];
  const range = tape.dayHigh[index] - tape.dayLow[index];
  const [asia, london] = day.phases;
  const scaled = (value: number) => (Number.isFinite(value) ? value / day.atr : 0);
  return [
    scaled(asia ? asia.high - asia.low : Number.NaN),
    scaled(london && index >= london.last ? london.high - london.low : Number.NaN),
    scaled(close - day.open),
    range > 0 ? (close - tape.dayLow[index]) / range : 0.5,
    scaled(close - day.previousHigh),
    scaled(close - day.previousLow),
    scaled(day.previousClose - day.previousLow) - scaled(day.previousHigh - day.previousClose),
    ...Array.from({ length: shapes }, (_, shape) => (shape === previousShape ? 1 : 0)),
    ...Array.from({ length: WEEKDAYS }, (_, weekday) => (day.weekday === weekday + 1 ? 1 : 0)),
  ];
}

// The decision bar of a day: the last bar of the phase before the decision, if the day has reached it.
export function decisionBar(day: TradingDay, time: DecisionTime): number | null {
  const phase = day.phases[decisionTimes.find((candidate) => candidate.key === time)!.phase];
  return phase ? phase.last : null;
}

interface Model {
  readonly means: readonly number[];
  readonly spreads: readonly number[];
  readonly weights: readonly Float64Array[];
}

function softmax(scores: readonly number[]): number[] {
  const top = Math.max(...scores);
  const exps = scores.map((score) => Math.exp(score - top));
  const total = exps.reduce((sum, value) => sum + value, 0);
  return exps.map((value) => value / total);
}

// Multinomial logistic regression with a small ridge penalty, by full-batch gradient descent on
// standardised features. Interpretable and quick to calibrate, which is why it was chosen.
function train(rows: readonly number[][], labels: readonly number[], classes: number): Model {
  const width = rows[0].length;
  const means = Array.from({ length: width }, (_, column) => rows.reduce((sum, row) => sum + row[column], 0) / rows.length);
  const spreads = Array.from({ length: width }, (_, column) => Math.sqrt(rows.reduce((sum, row) => sum + (row[column] - means[column]) ** 2, 0) / rows.length) || 1);
  const scaled = rows.map((row) => [1, ...row.map((value, column) => (value - means[column]) / spreads[column])]);
  const weights = Array.from({ length: classes }, () => new Float64Array(width + 1));
  for (let round = 0; round < ROUNDS; round++) {
    const gradient = Array.from({ length: classes }, () => new Float64Array(width + 1));
    scaled.forEach((row, index) => {
      const probabilities = softmax(weights.map((weight) => row.reduce((sum, value, column) => sum + value * weight[column], 0)));
      for (let shape = 0; shape < classes; shape++) {
        const error = probabilities[shape] - (labels[index] === shape ? 1 : 0);
        for (let column = 0; column <= width; column++) gradient[shape][column] += (error * row[column]) / scaled.length;
      }
    });
    for (let shape = 0; shape < classes; shape++) {
      for (let column = 0; column <= width; column++) weights[shape][column] -= LEARNING * (gradient[shape][column] + (column ? PENALTY * weights[shape][column] : 0));
    }
  }
  return { means, spreads, weights };
}

function predict(model: Model, row: readonly number[]): number[] {
  const scaled = [1, ...row.map((value, column) => (value - model.means[column]) / model.spreads[column])];
  return softmax(model.weights.map((weight) => scaled.reduce((sum, value, column) => sum + value * weight[column], 0)));
}

interface Example {
  readonly day: TradingDay;
  readonly row: number[];
  readonly label: number;
  // Half hours of the day's path known at the decision bar.
  readonly known: number;
  readonly path: Float64Array;
}

function examples(tape: Tape, shapes: DayShapes, time: DecisionTime): Example[] {
  return shapes.days.flatMap((day, position) => {
    const index = decisionBar(day, time);
    if (index === null) return [];
    const previous = position > 0 && shapes.days[position - 1].day < day.day ? shapes.assignment[position - 1] : -1;
    return [{ day, row: featuresAt(tape, day, index, previous, shapes.count), label: shapes.assignment[position], known: Math.floor(tape.minute[index] / SLOT_MINUTES) + 1, path: shapes.paths[position] }];
  });
}

const frequencies = (labels: readonly number[], classes: number) => Array.from({ length: classes }, (_, shape) => (labels.filter((label) => label === shape).length + 1) / (labels.length + classes));

// Walk forward: train on the first period and forecast the second, then train on the first two and
// forecast the third; scored against guessing each shape's frequency in the training days.
export function forecastSkill(tape: Tape, shapes: DayShapes, time: DecisionTime): ForecastSkill | null {
  const all = examples(tape, shapes, time);
  const periods = foldsOf(shapes.days).map((days) => new Set(days.map((day) => day.day)));
  let accurate = 0;
  let onlyForecast = 0;
  let onlyPath = 0;
  let pathAccurate = 0;
  let baseAccurate = 0;
  let loss = 0;
  let baseLoss = 0;
  let scored = 0;
  for (let period = 1; period < periods.length; period++) {
    const training = all.filter((example) => periods.slice(0, period).some((days) => days.has(example.day.day)));
    const testing = all.filter((example) => periods[period].has(example.day.day));
    if (training.length < 20 || !testing.length) continue;
    const model = train(training.map((example) => example.row), training.map((example) => example.label), shapes.count);
    const base = frequencies(training.map((example) => example.label), shapes.count);
    const majority = base.indexOf(Math.max(...base));
    const means = Array.from({ length: shapes.count }, (_, shape) => {
      const members = training.filter((example) => example.label === shape);
      return Float64Array.from({ length: SLOTS }, (_, slot) => (members.length ? members.reduce((sum, example) => sum + example.path[slot], 0) / members.length : Number.NaN));
    });
    const nearest = (example: Example) => {
      let best = -1;
      let bestDistance = Number.POSITIVE_INFINITY;
      means.forEach((mean, shape) => {
        let total = 0;
        for (let slot = 0; slot < Math.min(example.known, SLOTS); slot++) total += (example.path[slot] - mean[slot]) ** 2;
        if (total < bestDistance) {
          bestDistance = total;
          best = shape;
        }
      });
      return best;
    };
    for (const example of testing) {
      const probabilities = predict(model, example.row);
      const isRight = probabilities.indexOf(Math.max(...probabilities)) === example.label;
      const isPathRight = nearest(example) === example.label;
      if (isRight) accurate++;
      if (isPathRight) pathAccurate++;
      if (isRight && !isPathRight) onlyForecast++;
      if (isPathRight && !isRight) onlyPath++;
      if (majority === example.label) baseAccurate++;
      loss -= Math.log(Math.max(probabilities[example.label], 1e-12));
      baseLoss -= Math.log(base[example.label]);
      scored++;
    }
  }
  if (!scored) return null;
  return { time, days: scored, accuracy: accurate / scored, baseAccuracy: baseAccurate / scored, pathAccuracy: pathAccurate / scored, pathP: onlyForecast + onlyPath ? binomialTwoSided(onlyForecast, onlyForecast + onlyPath, 0.5) : 1, logLoss: loss / scored, baseLogLoss: baseLoss / scored };
}

// The latest day's forecast at its latest decision time, from a model trained on every complete day before it.
export function latestForecast(tape: Tape, shapes: DayShapes): Forecast | null {
  const day = tape.days[tape.days.length - 1];
  if (!day) return null;
  for (const { key } of [...decisionTimes].reverse()) {
    const index = decisionBar(day, key);
    if (index === null) continue;
    const training = examples(tape, shapes, key).filter((example) => example.day.day < day.day);
    if (training.length < 20) return null;
    const model = train(training.map((example) => example.row), training.map((example) => example.label), shapes.count);
    const position = shapes.days.findIndex((candidate) => candidate.day >= day.day);
    const previousIndex = (position < 0 ? shapes.days.length : position) - 1;
    const previous = previousIndex >= 0 ? shapes.assignment[previousIndex] : -1;
    return { day: day.day, time: key, probabilities: predict(model, featuresAt(tape, day, index, previous, shapes.count)) };
  }
  return null;
}
