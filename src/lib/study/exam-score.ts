import type { ExamDay, ExamLog } from '../../../shared/study';
import { seeded } from './shapes';

// The agent's exam judged against the mechanical book and a control. Discretion earns its place only
// if what the agent passed lost money beyond noise (it beats the book) and passing that many trades
// at random would rarely do as well (it beats the control); with no mechanical book, its own trades
// must make money beyond noise. Forecasts are scored against the study's base rates.

// Fewer finished exam days than this and nothing is judged.
export const MIN_EXAM_DAYS = 20;
const RESAMPLES = 2000;
const ALPHA = 0.05;

// Declaration order is from the strongest result to the weakest.
export const discretionVerdicts = [
  { key: 'discretion', label: 'Discretion earns its place' },
  { key: 'book', label: 'The book alone is the edge' },
  { key: 'neither', label: 'No edge shown' },
  { key: 'waiting', label: 'Not enough exam days yet' },
] as const;

export type DiscretionVerdict = (typeof discretionVerdicts)[number]['key'];

export interface RScores {
  readonly trades: number;
  readonly totalR: number;
  readonly averageR: number | null;
  readonly low: number | null;
  readonly high: number | null;
}

export interface ExamSummary {
  readonly finished: number;
  readonly planned: number;
  readonly brier: number | null;
  readonly baseBrier: number | null;
  readonly skill: number | null;
  readonly mechanical: RScores;
  readonly agent: RScores;
  readonly passRate: number | null;
  // The agent's R minus the mechanical book's, with a bootstrap interval over days.
  readonly difference: { readonly value: number; readonly low: number | null; readonly high: number | null };
  // How often passing as many trades at random did at least as well as the agent.
  readonly controlP: number | null;
  readonly offBook: RScores;
  readonly verdict: DiscretionVerdict;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]) => (values.length ? sum(values) / values.length : null);

function percentiles(draws: number[]): { low: number; high: number } {
  draws.sort((left, right) => left - right);
  return { low: draws[Math.floor(RESAMPLES * 0.025)], high: draws[Math.floor(RESAMPLES * 0.975)] };
}

// Trades are resampled whole, with a fixed seed so a log always scores the same.
function rScores(rs: readonly number[], seed: number): RScores {
  const average = mean(rs);
  if (average === null) return { trades: 0, totalR: 0, averageR: null, low: null, high: null };
  const random = seeded(seed);
  const draws = Array.from({ length: RESAMPLES }, () => mean(rs.map(() => rs[Math.floor(random() * rs.length)]))!);
  return { trades: rs.length, totalR: sum(rs), averageR: average, ...percentiles(draws) };
}

const passedR = (day: ExamDay) => sum(day.bookTrades.filter((trade) => !trade.isTaken).map((trade) => trade.r));

export function summarizeExam(log: ExamLog): ExamSummary {
  const days = log.days.filter((day) => day.endedAt !== null);
  const forecasts = days.flatMap((day) => day.decisions.filter((decision) => decision.brier !== null));
  const brier = mean(forecasts.map((decision) => decision.brier!));
  const baseBrier = mean(forecasts.map((decision) => decision.baseBrier!));
  const book = days.flatMap((day) => day.bookTrades);
  const taken = book.filter((trade) => trade.isTaken);
  const mechanical = rScores(book.map((trade) => trade.r), 3);
  const agent = rScores(taken.map((trade) => trade.r), 5);
  const offBook = rScores(days.flatMap((day) => day.decisions.flatMap((decision) => (decision.tradeR === null ? [] : [decision.tradeR]))), 7);
  // Days are the unit of the bootstrap, since a day's trades share its market.
  const random = seeded(13);
  const daily = days.map((day) => -passedR(day));
  const value = sum(daily);
  const interval = days.length && book.length ? percentiles(Array.from({ length: RESAMPLES }, () => sum(daily.map(() => daily[Math.floor(random() * daily.length)])))) : null;
  const passes = book.length - taken.length;
  const shuffle = seeded(17);
  const controlP = book.length ? Array.from({ length: RESAMPLES }, () => {
    const order = book.map((trade) => ({ trade, key: shuffle() })).sort((left, right) => left.key - right.key);
    return sum(order.slice(passes).map(({ trade }) => trade.r));
  }).filter((draw) => draw >= agent.totalR).length / RESAMPLES : null;
  const summary = {
    finished: days.length,
    planned: log.plan.length,
    brier,
    baseBrier,
    skill: brier !== null && baseBrier ? 1 - brier / baseBrier : null,
    mechanical,
    agent,
    passRate: book.length ? passes / book.length : null,
    difference: { value, low: interval?.low ?? null, high: interval?.high ?? null },
    controlP,
    offBook,
  };
  if (days.length < MIN_EXAM_DAYS) return { ...summary, verdict: 'waiting' };
  const beatsBook = book.length ? (interval?.low ?? 0) > 0 && controlP !== null && controlP < ALPHA : (offBook.low ?? 0) > 0;
  if (beatsBook) return { ...summary, verdict: 'discretion' };
  return { ...summary, verdict: mechanical.trades && (mechanical.low ?? 0) > 0 ? 'book' : 'neither' };
}
