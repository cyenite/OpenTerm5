import type { ExamPortfolio, ExamSetupResult, ExamSide, ExamVerdict } from '../../../shared/study';
import type { Measurement, MeasureRequest } from './measure';
import { seeded } from './shapes';

// The exam of a book: each setup measured again on the months the study never read, judged by whether
// its effect kept the direction it had in the study, and the trade setups traded together as written.

// Fewer exam events than this and a setup is not judged.
export const MIN_EXAM_EVENTS = 10;
// One-sided: the exam asks whether the effect is still there, not whether it changed.
const ALPHA = 0.1;
const RESAMPLES = 2000;

export interface ExamTrade {
  readonly day: number;
  readonly time: number;
  readonly r: number;
}

export function examMetric(request: MeasureRequest, measurement: Measurement): ExamSetupResult['metric'] | null {
  if (request.side) return 'R';
  if (measurement.thenType === 'boolean') return 'rate';
  return measurement.thenType === 'number' ? 'mean' : null;
}

function sideOf(measurement: Measurement, metric: ExamSetupResult['metric']): ExamSide {
  if (metric === 'rate') {
    const rate = measurement.thenRate;
    return { days: measurement.days, events: rate?.n ?? 0, value: rate?.rate ?? null, low: rate?.low ?? null, high: rate?.high ?? null, reference: measurement.baseline, p: measurement.thenP };
  }
  if (metric === 'mean') {
    const mean = measurement.thenMean;
    return { days: measurement.days, events: measurement.thenSpread?.n ?? 0, value: measurement.thenSpread?.mean ?? null, low: mean?.low ?? null, high: mean?.high ?? null, reference: 0, p: mean?.p ?? null };
  }
  const trades = measurement.trades;
  return { days: measurement.days, events: trades?.count ?? 0, value: trades?.averageR ?? null, low: trades?.test?.low ?? null, high: trades?.test?.high ?? null, reference: 0, p: trades?.test?.p ?? null };
}

// The exam confirms what the study found, so a setup the study found no edge in has nothing to hold,
// whatever the exam shows. A trade setup's edge is only ever above 0R; a rate or a mean keeps
// whichever side of its reference the study found it on.
export function examVerdict(metric: ExamSetupResult['metric'], study: ExamSide, exam: ExamSide): ExamVerdict {
  const direction = metric === 'R' ? ((study.value ?? 0) > 0 ? 1 : 0) : Math.sign((study.value ?? Number.NaN) - (study.reference ?? Number.NaN));
  if (!direction) return 'noEdge';
  if (exam.events < MIN_EXAM_EVENTS || exam.value === null || exam.reference === null) return 'thin';
  if (Math.sign(exam.value - exam.reference) !== direction) return 'failed';
  return exam.p !== null && exam.p / 2 < ALPHA ? 'held' : 'unclear';
}

export function examSetup(name: string, request: MeasureRequest, study: Measurement, exam: Measurement): ExamSetupResult | null {
  const metric = examMetric(request, study);
  if (!metric) return null;
  const studySide = sideOf(study, metric);
  const examSide = sideOf(exam, metric);
  return { name, metric, study: studySide, exam: examSide, verdict: examVerdict(metric, studySide, examSide) };
}

// The trades in the order they were opened: the R they made together, the deepest fall from a high,
// and a bootstrap interval on the average (seeded, so the same trades always give the same interval).
export function examPortfolio(trades: readonly ExamTrade[], setups: number): ExamPortfolio | null {
  if (!setups) return null;
  const ordered = [...trades].sort((left, right) => left.time - right.time);
  let equity = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  for (const trade of ordered) {
    equity += trade.r;
    peak = Math.max(peak, equity);
    maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
  }
  const count = ordered.length;
  if (!count) return { setups, trades: 0, totalR: 0, averageR: null, low: null, high: null, winRate: null, maxDrawdownR: 0 };
  const random = seeded(11);
  const means = Array.from({ length: RESAMPLES }, () => {
    let sum = 0;
    for (let draw = 0; draw < count; draw++) sum += ordered[Math.floor(random() * count)].r;
    return sum / count;
  }).sort((left, right) => left - right);
  return {
    setups,
    trades: count,
    totalR: equity,
    averageR: equity / count,
    low: means[Math.floor(RESAMPLES * 0.025)],
    high: means[Math.floor(RESAMPLES * 0.975)],
    winRate: ordered.filter((trade) => trade.r > 0).length / count,
    maxDrawdownR,
  };
}
