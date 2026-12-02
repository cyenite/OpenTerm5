import { formatChartTime, parseChartTime } from './chart-tools-model';

// A forecast the agent makes on a chart: a bias, scenarios each with a path, a target and an
// invalidation, over a horizon. It is drawn on the chart, kept in a journal, and graded from the bars
// once its time is up, so forecasting skill is measured rather than claimed.

// Declaration order is the order the record lists them in.
export const forecastHorizons = [
  { key: 'day', label: 'Day', hours: 24 },
  { key: 'week', label: 'Week', hours: 24 * 7 },
  { key: 'month', label: 'Month', hours: 24 * 30 },
  { key: 'event', label: 'News event', hours: 4 },
] as const;

export const forecastBiases = [
  { key: 'up', label: 'Up' },
  { key: 'down', label: 'Down' },
  { key: 'range', label: 'Range' },
] as const;

// What happened to the main scenario: its target was reached first, its invalidation was, or
// neither before the forecast's end.
export const forecastResults = [
  { key: 'target', label: 'Target reached' },
  { key: 'invalidated', label: 'Invalidated' },
  { key: 'neither', label: 'Neither' },
] as const;

export type ForecastHorizon = (typeof forecastHorizons)[number]['key'];
export type ForecastBias = (typeof forecastBiases)[number]['key'];
export type ForecastResult = (typeof forecastResults)[number]['key'];

export class ForecastError extends Error {}

export interface ForecastPoint {
  readonly time: number;
  readonly price: number;
}

export interface ForecastScenario {
  readonly name: string;
  readonly path: readonly ForecastPoint[];
  readonly target: number;
  readonly probability: number;
  readonly invalidation: number;
}

export interface ForecastGrade {
  // When the target or invalidation was touched; null for neither.
  readonly at: number | null;
  readonly close: number;
  readonly result: ForecastResult;
  readonly isBiasRight: boolean;
}

export interface Forecast {
  readonly id: string;
  readonly bias: ForecastBias;
  // Chart times in ms: when it was made (the last closed bar) and when it is graded.
  readonly made: number;
  readonly ends: number;
  readonly grade: ForecastGrade | null;
  readonly price: number;
  readonly symbol: string;
  readonly summary: string;
  readonly horizon: ForecastHorizon;
  // The backtest it was made in, graded only once that backtest's clock has passed its end; null live.
  readonly sessionId: string | null;
  readonly scenarios: readonly ForecastScenario[];
  readonly timeframe: string;
}

export interface ForecastContext {
  readonly id: string;
  readonly now: number;
  readonly price: number;
  readonly symbol: string;
  readonly sessionId: string | null;
  readonly timeframe: string;
}

const HOUR_MS = 3_600_000;
const MAX_SCENARIOS = 3;
const MAX_POINTS = 8;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const fail = (message: string): never => { throw new ForecastError(message); };

export const horizonOf = (key: ForecastHorizon) => forecastHorizons.find((horizon) => horizon.key === key)!;
export const biasOf = (key: ForecastBias) => forecastBiases.find((bias) => bias.key === key)!;
export const resultOf = (key: ForecastResult) => forecastResults.find((result) => result.key === key)!;

// The scenario the forecast is graded on: the likeliest, the first of equals.
export const mainScenario = (forecast: Forecast) => forecast.scenarios.reduce((best, scenario) => (scenario.probability > best.probability ? scenario : best));

// A path point as "YYYY-MM-DD HH:MM 1.1760", the price last, or as { time, price }.
function pointOf(point: unknown): { time: unknown; price: unknown } {
  if (typeof point === 'string') {
    const parts = point.trim().split(/\s+/);
    return { time: parts.slice(0, -1).join(' '), price: Number(parts[parts.length - 1]) };
  }
  const raw = (point ?? {}) as Record<string, unknown>;
  return { time: raw.time, price: raw.price };
}

export function parseForecast(args: Readonly<Record<string, unknown>>, context: ForecastContext): Forecast {
  const horizon = forecastHorizons.find((candidate) => candidate.key === args.horizon)?.key ?? fail(`horizon must be ${forecastHorizons.map((candidate) => candidate.key).join(', ')}.`);
  const bias = forecastBiases.find((candidate) => candidate.key === args.bias)?.key ?? fail('bias must be up, down or range.');
  const summary = text(args.summary) || fail('summary is the view in a sentence or two, with its main reason.');
  if (horizon === 'event' && args.ends === undefined) fail('An event forecast says when to grade it: ends, a few hours after the release (named in summary).');
  const ends = args.ends === undefined ? context.now + horizonOf(horizon).hours * HOUR_MS : parseChartTime(args.ends) ?? fail('ends must be a chart time, "YYYY-MM-DD HH:MM".');
  if (ends <= context.now) fail('ends must be after the last closed bar.');
  const items = Array.isArray(args.scenarios) ? args.scenarios : [];
  if (!items.length || items.length > MAX_SCENARIOS) fail(`scenarios lists 1 to ${MAX_SCENARIOS} outcomes.`);
  const scenarios = items.map((item, index): ForecastScenario => {
    const fields = (item ?? {}) as Record<string, unknown>;
    const where = `scenarios[${index}]`;
    const name = text(fields.name) || fail(`${where}.name is a short name, such as "Break higher".`);
    const probability = finite(fields.probability) && fields.probability > 0 && fields.probability <= 100 ? fields.probability : fail(`${where}.probability is a percentage above 0 and up to 100.`);
    const target = finite(fields.target) ? fields.target : fail(`${where}.target is a price.`);
    const invalidation = finite(fields.invalidation) ? fields.invalidation : fail(`${where}.invalidation is a price.`);
    const points = Array.isArray(fields.path) ? fields.path : [];
    if (!points.length || points.length > MAX_POINTS) fail(`${where}.path lists 1 to ${MAX_POINTS} points of time and price.`);
    const path = points.map((point, at): ForecastPoint => {
      const { time: when, price } = pointOf(point);
      const time = parseChartTime(when) ?? fail(`${where}.path[${at}] needs a chart time and a price, such as "2025-12-16 12:00 1.1760".`);
      if (time < context.now || time > ends) fail(`${where}.path[${at}] must lie from the last bar (${formatChartTime(context.now)}) to the end (${formatChartTime(ends)}).`);
      return { time, price: finite(price) ? price : fail(`${where}.path[${at}] needs a price after its time, such as "2025-12-16 12:00 1.1760".`) };
    });
    // A point at the last bar itself is where every path starts anyway.
    const ahead = path.filter((point) => point.time > context.now).sort((first, second) => first.time - second.time);
    if (!ahead.length) fail(`${where}.path needs a point after the last bar (${formatChartTime(context.now)}).`);
    return { name, path: ahead, target, probability, invalidation };
  });
  const total = scenarios.reduce((sum, scenario) => sum + scenario.probability, 0);
  if (total < 90 || total > 110) fail(`The scenarios' probabilities add up to ${total}; they should add up to 100.`);
  // Only the main scenario is graded, by which of its target and invalidation price reaches first.
  const main = scenarios.reduce((best, scenario) => (scenario.probability > best.probability ? scenario : best));
  if ((main.target - context.price) * (main.invalidation - context.price) >= 0) fail(`The main scenario "${main.name}" needs its target and invalidation on opposite sides of the price now (${context.price}).`);
  return { id: context.id, bias, made: context.now, ends, grade: null, price: context.price, symbol: context.symbol, summary, horizon, sessionId: context.sessionId, scenarios, timeframe: context.timeframe };
}

// Grades the main scenario from bars as rows of [time s, open, high, low, close, volume] on the
// chart's clock: which of its target and invalidation price touched first after the forecast was
// made, or neither by its end. A bar touching both counts as invalidated, as a stop would be hit
// first in doubt. Null until the bars reach the end.
export function gradeForecast(forecast: Forecast, rows: Float64Array, period: number): ForecastGrade | null {
  const scenario = mainScenario(forecast);
  const isUp = scenario.target > forecast.price;
  let close = Number.NaN;
  let lastEnd = -Infinity;
  for (let at = 0; at + 5 < rows.length; at += 6) {
    const start = rows[at] * 1000;
    const end = start + period * 1000;
    if (end <= forecast.made) continue;
    if (start >= forecast.ends) break;
    const [high, low] = [rows[at + 2], rows[at + 3]];
    const isTarget = isUp ? high >= scenario.target : low <= scenario.target;
    const isInvalid = isUp ? low <= scenario.invalidation : high >= scenario.invalidation;
    close = rows[at + 4];
    lastEnd = end;
    if (isInvalid) return { at: start, close, result: 'invalidated', isBiasRight: isBiasRight(forecast, scenario, close) };
    if (isTarget) return { at: start, close, result: 'target', isBiasRight: isBiasRight(forecast, scenario, close) };
  }
  if (lastEnd < forecast.ends || !Number.isFinite(close)) return null;
  return { at: null, close, result: 'neither', isBiasRight: isBiasRight(forecast, scenario, close) };
}

// Up or down was right if price moved that way from where the forecast was made; a range was right
// if price stayed between the main scenario's target and invalidation.
function isBiasRight(forecast: Forecast, scenario: ForecastScenario, close: number): boolean {
  if (forecast.bias === 'up') return close > forecast.price;
  if (forecast.bias === 'down') return close < forecast.price;
  return close > Math.min(scenario.target, scenario.invalidation) && close < Math.max(scenario.target, scenario.invalidation);
}

export interface ForecastDrawing {
  readonly type: 'path' | 'ghost-feed' | 'long-position' | 'short-position' | 'date-price-range' | 'anchored-text';
  readonly text?: string;
  readonly color: string;
  readonly points: readonly { readonly time: string; readonly price: number }[];
}

const MAIN_COLOR = '#2962ff';
const OTHER_COLOR = '#787b86';

// The forecast on the chart: each scenario's path from the price now as a zigzag line ending in an
// arrow (the main one in blue), or the main path as projected candles when the user asks for them;
// the main target and invalidation as a long or short position from now to the end (so its reward
// to risk shows), or a date and price range for a range; and the forecast's name where its path ends.
export function forecastDrawings(forecast: Forecast, isCandles = false): ForecastDrawing[] {
  const main = mainScenario(forecast);
  const at = (time: number, price: number) => ({ time: formatChartTime(time), price });
  const start = at(forecast.made, forecast.price);
  const last = main.path[main.path.length - 1];
  const pathOf = (scenario: ForecastScenario) => [start, ...scenario.path.map((point) => at(point.time, point.price))];
  const others = forecast.scenarios.filter((scenario) => scenario !== main).map((scenario): ForecastDrawing => ({ type: 'path', color: OTHER_COLOR, points: pathOf(scenario) }));
  const isUp = main.target > forecast.price;
  const plan: ForecastDrawing = forecast.bias === 'range'
    ? { type: 'date-price-range', color: MAIN_COLOR, points: [at(forecast.made, main.invalidation), at(forecast.ends, main.target)] }
    : { type: isUp ? 'long-position' : 'short-position', color: MAIN_COLOR, points: [start, at(forecast.ends, main.target), at(forecast.ends, main.invalidation)] };
  return [
    { type: isCandles ? 'ghost-feed' : 'path', color: MAIN_COLOR, points: pathOf(main) },
    ...others,
    plan,
    { type: 'anchored-text', text: `${forecast.id} ${main.name} ${main.probability}%`, color: MAIN_COLOR, points: [at(last.time, last.price)] },
  ];
}

export interface HorizonRecord {
  readonly made: number;
  readonly graded: number;
  readonly targets: number;
  readonly biasRight: number;
  readonly horizon: ForecastHorizon;
}

// The journal's record for each horizon that has forecasts, in the horizons' order.
export function forecastRecord(forecasts: readonly Forecast[]): HorizonRecord[] {
  return forecastHorizons.flatMap(({ key }) => {
    const mine = forecasts.filter((forecast) => forecast.horizon === key);
    const graded = mine.flatMap((forecast) => (forecast.grade ? [forecast.grade] : []));
    return mine.length ? [{ made: mine.length, graded: graded.length, targets: graded.filter((grade) => grade.result === 'target').length, biasRight: graded.filter((grade) => grade.isBiasRight).length, horizon: key }] : [];
  });
}
