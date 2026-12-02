import { isBrokerSymbol } from '../../../shared/feeds';
import { isAffected, isNewsImpact, meetsImpact, newsImpacts, symbolCurrencies, type NewsImpact } from '../../../shared/news';
import { automation } from '../automation';
import { activeBacktest, backtest } from '../backtest/runtime';
import { utcToChart } from '../market-sessions';
import { replay } from '../replay-session';
import { session } from '../session';
import type { ChartConfig } from '../workspace';
import { formatChartTime } from './chart-tools-model';
import { forecastStore, gradeForecasts, nextForecastId, saveForecast } from './forecast';
import { biasOf, forecastDrawings, ForecastError, forecastRecord, horizonOf, mainScenario, parseForecast, resultOf, type Forecast } from './forecast-model';
import { cachedBrokerClock, fail, numberArg, type Args } from './tool-support';

// The analyst's tools beyond reading and drawing: forecasts kept and graded, and the news calendar.
// Drawing goes through the caller's draw, so these marks are the agent's like any other.

export type DrawOn = (drawings: readonly unknown[]) => Promise<unknown>;
export type Frame = (range: { readonly from: number; readonly to: number; readonly low: number; readonly high: number }) => void;

interface Bar {
  readonly time: number;
  readonly close: number;
}

const NEWS_COLORS: Readonly<Record<NewsImpact, string>> = { high: '#f23645', medium: '#ff9800', low: '#787b86' };
const MAX_MARKS = 40;

function describe(forecast: Forecast) {
  const main = mainScenario(forecast);
  const status = forecast.grade ? `${resultOf(forecast.grade.result).label}${forecast.grade.isBiasRight ? ', bias right' : ', bias wrong'}` : `open until ${formatChartTime(forecast.ends)}`;
  return `${forecast.id} ${forecast.symbol} ${horizonOf(forecast.horizon).label.toLowerCase()} from ${formatChartTime(forecast.made)}: ${biasOf(forecast.bias).label.toLowerCase()}, ${main.name} ${main.probability}% (target ${main.target}, invalid ${main.invalidation}); ${status}`;
}

// Room before a forecast, as a share of its own span, when the chart is framed to show it.
const FRAME_BEFORE = 2;
const FRAME_AFTER = 0.15;

// forecast_save: the forecast is made from the chart's last bar, drawn on it, and the chart scrolled
// so the whole forecast shows with the bars that led to it.
export async function forecastSaveTool(args: Args, chart: ChartConfig, bars: readonly Bar[], drawOn: DrawOn, frame: Frame) {
  const last = bars[bars.length - 1] ?? fail('The chart has no bars yet.');
  const isReplaying = replay.get().session?.chartIds.includes(chart.id) ?? false;
  const sessionId = isReplaying ? activeBacktest(backtest.get())?.id ?? null : null;
  let forecast: Forecast;
  try {
    forecast = parseForecast(args, { id: nextForecastId(), now: last.time, price: last.close, symbol: chart.symbol, sessionId, timeframe: chart.timeframe });
  } catch (error) {
    if (error instanceof ForecastError) fail(error.message);
    throw error;
  }
  saveForecast(forecast);
  await drawOn(forecastDrawings(forecast, args.candles === true));
  const span = forecast.ends - forecast.made;
  const prices = [forecast.price, ...forecast.scenarios.flatMap((scenario) => [scenario.target, scenario.invalidation, ...scenario.path.map((point) => point.price)])];
  frame({ from: forecast.made - FRAME_BEFORE * span, to: forecast.ends + FRAME_AFTER * span, low: Math.min(...prices), high: Math.max(...prices) });
  return {
    forecast: forecast.id,
    ends: formatChartTime(forecast.ends),
    drawn: `Each scenario as a zigzag arrow${args.candles === true ? ' (the main one as projected candles)' : ''}, the target and invalidation as a position, named on the chart.`,
    next: 'The app grades it from the bars when it ends; forecasts shows your record.',
  };
}

// forecasts: the record by horizon and the latest forecasts, graded first where their time is up.
export async function forecastsTool(args: Args) {
  await gradeForecasts();
  const symbol = typeof args.symbol === 'string' && args.symbol.trim() ? args.symbol.trim().toUpperCase() : null;
  const all = forecastStore.get().forecasts.filter((forecast) => !symbol || forecast.symbol.toUpperCase() === symbol);
  const limit = numberArg(args.limit, 10, 1, 50);
  const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '-');
  return {
    record: forecastRecord(all).map((row) => `${horizonOf(row.horizon).label}: ${row.made} made, ${row.graded} graded; target first in ${row.targets} (${percent(row.targets, row.graded)}), bias right in ${row.biasRight} (${percent(row.biasRight, row.graded)})`),
    recent: all.slice(0, limit).map(describe),
    note: all.length < 20 ? 'Fewer than 20 forecasts cannot tell skill from luck.' : undefined,
  };
}

// news_calendar: this week's releases for the chart's currencies (or those given), on the chart's
// clock, and with mark the releases drawn as named lines.
export async function newsCalendarTool(args: Args, chart: ChartConfig, drawOn: DrawOn) {
  const view = await automation.request('news.week', {});
  if (!view.events.length) fail(view.status.error ? `The economic calendar could not be read: ${view.status.error}.` : 'The economic calendar has no events for this week.');
  const given = Array.isArray(args.currencies) ? args.currencies.filter((code): code is string => typeof code === 'string' && !!code.trim()).map((code) => code.trim().toUpperCase()) : [];
  const spec = session.get().symbols[chart.symbol];
  const currencies = given.length ? given : symbolCurrencies(chart.symbol, spec ? { currencyBase: spec.currencyBase, currencyProfit: spec.currencyProfit } : undefined);
  const minimum: NewsImpact = isNewsImpact(args.impact) ? args.impact : 'medium';
  const clock = isBrokerSymbol(chart.symbol) ? await cachedBrokerClock() : null;
  const toChart = (utc: number) => (clock ? utcToChart(clock, utc) : utc);
  const events = view.events.filter((event) => meetsImpact(event.impact, minimum) && isAffected(event, currencies));
  if (args.mark === true && events.length) {
    await drawOn(events.slice(0, MAX_MARKS).map((event, index) => ({ type: 'vertical-line', color: NEWS_COLORS[event.impact], text: `N${index + 1} ${event.currency} ${event.title}`, points: [{ time: formatChartTime(toChart(event.time)), price: 0 }] })));
  }
  return {
    currencies,
    impact: `${newsImpacts.find((impact) => impact.key === minimum)!.label} and above`,
    events: events.map((event, index) => ({ ...(args.mark === true && index < MAX_MARKS ? { mark: `N${index + 1}` } : {}), time: formatChartTime(toChart(event.time)), currency: event.currency, impact: event.impact, title: event.title, ...(event.forecast ? { forecast: event.forecast } : {}), ...(event.previous ? { previous: event.previous } : {}) })),
    note: `Times are the chart's clock. The calendar covers the current week only, so past weeks and backtest periods have no news.${view.status.error ? ` It could not be updated just now (${view.status.error}); this is the last copy.` : ''}`,
  };
}
