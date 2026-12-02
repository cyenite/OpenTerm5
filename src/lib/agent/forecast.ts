import { activeBacktest, backtest } from '../backtest/runtime';
import { replay } from '../replay-session';
import { terminal } from '../session';
import { Store } from '../store';
import { gradeForecast, type Forecast } from './forecast-model';

// The forecast journal: every forecast the agent has made, newest first, kept in this browser across
// conversations, and graded from the bars once its end has passed.

export interface ForecastState {
  readonly forecasts: readonly Forecast[];
}

const STORAGE_KEY = 'openterm.agentForecasts.v1';
const KEPT = 300;
const M5 = 300;
const HOUR_MS = 3_600_000;
const GRADE_EVERY_MS = 5 * 60_000;
// Chart clocks run up to a few hours ahead of UTC; a forecast is tried once its end could have passed.
const CLOCK_LEAD_MS = 4 * HOUR_MS;

function load(): Forecast[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as Forecast[];
    return Array.isArray(saved) ? saved.filter((forecast) => typeof forecast?.id === 'string' && Array.isArray(forecast.scenarios) && forecast.scenarios.length > 0) : [];
  } catch {
    return [];
  }
}

export const forecastStore = new Store<ForecastState>({ forecasts: typeof localStorage === 'undefined' ? [] : load() });

forecastStore.subscribe(() => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(forecastStore.get().forecasts));
  } catch {
    // The journal is a convenience; a forecast still shows in its conversation.
  }
});

export function nextForecastId(): string {
  const numbers = forecastStore.get().forecasts.map((forecast) => Number(forecast.id.slice(1))).filter(Number.isFinite);
  return `F${Math.max(0, ...numbers) + 1}`;
}

export function saveForecast(forecast: Forecast): void {
  forecastStore.set((state) => ({ forecasts: [forecast, ...state.forecasts].slice(0, KEPT) }));
}

export const forecastById = (id: string) => forecastStore.get().forecasts.find((forecast) => forecast.id === id) ?? null;

async function rowsFor(symbol: string, sessionId: string | null, clock: number | null): Promise<Float64Array | null> {
  if (sessionId === null) return (await terminal.request('archive.live', { symbol, timeframe: 'M5' })).rows;
  // A backtest's forecast sees only bars its replay has closed.
  const { rows } = await terminal.request('archive.rows', { symbol, timeframe: 'M5' });
  let end = rows.length;
  while (end >= 6 && (rows[end - 6] + M5) * 1000 > (clock ?? 0)) end -= 6;
  return rows.subarray(0, end);
}

// Grades each open forecast whose end has passed: a live one from the broker's bars, one made in a
// backtest only while that backtest is open and its clock is past the forecast's end.
export async function gradeForecasts(): Promise<number> {
  const clock = replay.get().session?.time ?? null;
  const sessionId = activeBacktest(backtest.get())?.id ?? null;
  const due = forecastStore.get().forecasts.filter((forecast) => !forecast.grade && (forecast.sessionId === null
    ? forecast.ends <= Date.now() + CLOCK_LEAD_MS
    : forecast.sessionId === sessionId && clock !== null && clock >= forecast.ends));
  const grades = new Map<string, Forecast['grade']>();
  for (const key of new Set(due.map((forecast) => `${forecast.symbol}|${forecast.sessionId ?? ''}`))) {
    const [symbol, session] = key.split('|');
    let rows: Float64Array | null;
    try {
      rows = await rowsFor(symbol, session || null, clock);
    } catch {
      continue;
    }
    if (!rows?.length) continue;
    for (const forecast of due.filter((candidate) => candidate.symbol === symbol && (candidate.sessionId ?? '') === session)) {
      const grade = gradeForecast(forecast, rows, M5);
      if (grade) grades.set(forecast.id, grade);
    }
  }
  if (grades.size) forecastStore.set((state) => ({ forecasts: state.forecasts.map((forecast) => (grades.has(forecast.id) ? { ...forecast, grade: grades.get(forecast.id)! } : forecast)) }));
  return grades.size;
}

if (typeof window !== 'undefined') {
  window.setTimeout(() => void gradeForecasts(), 10_000);
  window.setInterval(() => void gradeForecasts(), GRADE_EVERY_MS);
}
