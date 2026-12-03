import { getStudy, indicatorCatalogue, timeframeMs, toolGroups, type DrawingPoint, type SerializedDrawing } from '@meridian/charts';
import { styleFor, toolDefinitions } from '@meridian/charts/drawings/tools';
import type { AgentApi, AgentToolCall, AgentToolName } from '../../../shared/agent';
import { chartInstance } from '../chart-instances';
import { entryLabel, indicatorEntries } from '../indicator-catalog';
import { toChartTimeframe } from '../mt5-timeframes';
import { pineScripts, importPineScript, removePineScripts, pineStudyType } from '../pine/pine-scripts';
import { inspectPine, runPine } from '../pine/pine-runtime';
import { pineSourceProblem, pineTimeframeOf } from '../pine/pine-script';
import { pineOverrides } from '../pine/pine-inputs';
import { priceAlerts, updateAlerts } from '../price-alerts';
import type { PriceAlert } from '../price-alerts-model';
import { session } from '../session';
import { chartSymbols, feedSymbols, loadFeedSymbols } from '../feed-symbols';
import { searchSymbols } from '../symbol-search';
import { isReplayingChart, replay } from '../replay-session';
import { isBrokerSymbol } from '../../../shared/feeds';
import { activeChart, addIndicator, setChartSymbol, setChartTimeframe, tabOfChart, updateChart, workspace, type ChartConfig } from '../workspace';
import {
  agentDrawing, agentDrawingPrefix, averageTrueRange, barInterval, barRows, barSummary, describeDrawing, formatChartTime, isAgentDrawing, isHexColor, parseChartTime, pointsProblem, snapToBar,
} from './chart-tools-model';
import { findLevels, findSwings, sessionRanges } from './analytics';
import { withActivity } from './activity';
import { readChartTool } from './chart-read-tool';
import { findZonesTool } from './zone-tools';
import { historyTool } from './history-tool';
import { layoutSetTool } from './layout-tool';
import { watchSetTool } from './watch-tool';
import { askUserTool, runNoteTool, runStartTool } from './run-tools';
import { runSetupTool, strategySaveTool } from './strategy-tools';
import { forecastSaveTool, forecastsTool, newsCalendarTool } from './analyst-tools';
import { rulesTestTool, runReportTool } from './honesty-tools';
import { demoCloseTool, demoModifyTool, demoOrderTool, demoStateTool } from './demo';
import { barsOn, withStudyChart } from './study-chart';
import { backtest } from '../backtest/runtime';
import { backtestExecutors } from './backtest-tools';
import { chartClock, chartFor, chartSummary, engineFor, fail, integerArg, LOAD_TIMEOUT_MS, loadedEngine, numberArg, timeframeArg, wait, withTimeout, type Args } from './tool-support';

declare global {
  interface Window {
    agent?: AgentApi;
  }
}

const DAY_MS = 86_400_000;
const RELOAD_START_MS = 2_000;
const MAX_DRAWINGS_LISTED = 100;
const MAX_SYMBOLS_FOUND = 15;
const SCREENSHOT_BARS = 150;
const SCREENSHOT_WIDTH = 1000;
const SETTLE_MS = 100;

async function chartState(args: Args) {
  const state = workspace.get();
  const chart = chartFor(args);
  const engine = chartInstance(chart.id);
  const active = activeChart(state);
  const ids = tabOfChart(state, chart.id)?.chartIds ?? [chart.id];
  const layout = state.charts.filter((candidate) => ids.includes(candidate.id) && chartInstance(candidate.id)).map((candidate) => ({ ...chartSummary(candidate), isActive: candidate.id === active?.id }));
  const bars = engine?.bars() ?? [];
  const range = engine?.visibleRange();
  const drawings = engine?.drawings() ?? chart.drawings;
  return {
    chart: { ...chartSummary(chart), chartType: chart.type, isOnScreen: !!engine, isReplaying: isReplayingChart(replay.get().session, chart.id) },
    layout,
    visibleRange: range ? { from: formatChartTime(range.from), to: formatChartTime(range.to) } : null,
    lastBar: bars.length ? barRows(bars.slice(-1))[0] : null,
    loadedBars: bars.length,
    indicators: chart.indicators.map((indicator) => ({ id: indicator.id, type: indicator.kind, title: getStudy(indicator.kind)?.title ?? indicator.kind, inputs: indicator.params })),
    drawings: drawings.slice(-MAX_DRAWINGS_LISTED).map(describeDrawing),
    ...(drawings.length > MAX_DRAWINGS_LISTED ? { drawingsLeftOut: drawings.length - MAX_DRAWINGS_LISTED } : {}),
  };
}

async function getBars(args: Args) {
  const chart = chartFor(args);
  const timeframe = timeframeArg(args.timeframe) ?? chart.timeframe;
  const count = integerArg(args.count, 200, 1, 2000);
  // Fifteen more than asked, so a request for a few bars still gets a 14-bar ATR.
  const loaded = await barsOn(chart, timeframe, { count: count + 15 });
  const bars = loaded.slice(-count);
  const summary = barSummary(bars);
  return { ...chartSummary(chart), timeframe, columns: ['time', 'open', 'high', 'low', 'close', 'volume'], rows: barRows(bars), summary: summary && { ...summary, atr14: averageTrueRange(loaded) } };
}


async function levels(args: Args) {
  const chart = chartFor(args);
  const bars = (await loadedEngine(chart)).bars();
  const found = findLevels(bars, { strength: integerArg(args.strength, 3, 1, 20), tolerance: numberArg(args.tolerance, 0.25, 0.05, 2), limit: integerArg(args.limit, 8, 1, 30) });
  const last = bars[bars.length - 1];
  return {
    ...chartSummary(chart),
    lastClose: last?.close ?? null,
    levels: found.map((level) => ({ ...level, firstTime: formatChartTime(level.firstTime), lastTime: formatChartTime(level.lastTime) })),
    ...(found.length ? {} : { note: 'No price was touched by two or more swings; try a lower strength or a higher tolerance.' }),
  };
}

async function swings(args: Args) {
  const chart = chartFor(args);
  const bars = (await loadedEngine(chart)).bars();
  const found = findSwings(bars, integerArg(args.strength, 3, 1, 20)).slice(-integerArg(args.count, 20, 1, 200));
  return { ...chartSummary(chart), swings: found.map((swing) => ({ time: formatChartTime(swing.time), price: swing.price, kind: swing.kind, barsAgo: bars.length - 1 - swing.index })) };
}

async function sessions(args: Args) {
  const chart = chartFor(args);
  const days = integerArg(args.days, 3, 1, 10);
  const bars = (await loadedEngine(chart)).bars();
  const last = bars[bars.length - 1];
  // Weekends and holidays stretch trading days, so a few extra calendar days are kept.
  const recent = last ? bars.filter((bar) => bar.time >= last.time - (days + 4) * DAY_MS) : [];
  const ranges = sessionRanges(recent, await chartClock(chart.symbol), days);
  if (!ranges.length && recent.length) fail(`Session ranges need an intraday chart; ${chart.symbol} is on ${chart.timeframe}. Switch to H1 or lower first.`);
  return { ...chartSummary(chart), sessions: ranges.map((range) => ({ ...range, open: formatChartTime(range.open), close: formatChartTime(range.close) })) };
}

function studyInputs(type: string) {
  return (getStudy(type)?.inputs ?? []).map((input) => ({
    key: input.key,
    title: input.title,
    type: input.type,
    default: input.default,
    ...(input.options ? { options: input.options } : {}),
    ...(input.min === undefined ? {} : { min: input.min }),
    ...(input.max === undefined ? {} : { max: input.max }),
  }));
}

// What the indicators on a chart show on its newest bars: during a backtest, only bars up to the
// replay clock. Host-computed studies (Pine) are given a moment to catch up with new bars.
async function indicatorValues(args: Args) {
  const chart = chartFor(args);
  const engine = await loadedEngine(chart);
  const count = integerArg(args.count, 5, 1, 50);
  const live = engine.indicators().filter((indicator) => args.id === undefined || indicator.id === args.id);
  if (!live.length) fail(args.id === undefined ? 'The chart has no indicators; add one with add_indicator or write_pine_indicator.' : `Chart ${chart.id} has no indicator ${String(args.id)}; chart_state lists them.`);
  const started = Date.now();
  const isCurrent = () => live.every((indicator) => (engine.indicatorOutput(indicator.id)?.bars ?? 0) >= engine.bars().length);
  while (!isCurrent() && Date.now() - started < LOAD_TIMEOUT_MS / 5) await wait(50);
  const bars = engine.bars();
  return {
    ...chartSummary(chart),
    lastBar: bars.length ? formatChartTime(bars[bars.length - 1].time) : null,
    indicators: live.map((indicator) => {
      const output = engine.indicatorOutput(indicator.id);
      const from = Math.max(0, (output?.bars ?? 0) - count);
      return {
        id: indicator.id,
        title: indicator.title,
        inputs: indicator.inputs,
        ...(output && output.bars < bars.length ? { note: `Computed up to ${formatChartTime(bars[output.bars - 1]?.time ?? 0)}; the newest bars are still being calculated.` } : {}),
        plots: (output?.plots ?? []).map((plot) => ({ title: plot.title, values: plot.values.slice(from, output!.bars).map((value, offset) => [formatChartTime(bars[from + offset].time), value === null || !Number.isFinite(value) ? null : Number(value.toFixed(8))]) })),
      };
    }),
  };
}

function listIndicators(args: Args) {
  const entries = indicatorEntries(indicatorCatalogue(), pineScripts.get().scripts);
  const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
  const describe = (entry: (typeof entries)[number]) => ({ type: entry.type, title: entryLabel(entry), overlay: entry.overlay });
  if (!query) return { indicators: entries.map(describe) };
  const matches = entries.filter((entry) => entry.title.toLowerCase().includes(query) || entry.type.toLowerCase().includes(query)).slice(0, 30);
  return { indicators: matches.map((entry) => ({ ...describe(entry), inputs: studyInputs(entry.type) })) };
}

function listDrawingTools() {
  return {
    tools: toolGroups.flatMap((group) => group.sections.flatMap((section) => section.tools.flatMap((tool) => {
      const definition = toolDefinitions.get(tool.type);
      if (!definition) return [];
      return [{
        type: tool.type,
        label: tool.label,
        group: section.title,
        points: definition.anchors,
        ...(definition.anchorNames ? { pointNames: definition.anchorNames } : {}),
        ...(definition.hasText ? { hasText: true } : {}),
      }];
    }))),
  };
}

// Applies a change of symbol or timeframe and waits for the chart to load the new bars.
// A replaying chart may change timeframe (it reloads at the replay's clock) but not symbol, which a
// backtest trades.
async function changeMarket(chart: ChartConfig, next: ChartConfig, apply: () => void) {
  if (chart.symbol !== next.symbol && isReplayingChart(replay.get().session, chart.id)) fail('The chart is in bar replay; its symbol cannot change until the replay ends.');
  const engine = engineFor(chart);
  const before = engine.ready();
  apply();
  if (chart.symbol !== next.symbol || chart.timeframe !== next.timeframe) {
    const started = Date.now();
    while (engine.ready() === before && Date.now() - started < RELOAD_START_MS) await wait(25);
  }
  const bars = (await loadedEngine(next)).bars();
  return { ...chartSummary(next), loadedBars: bars.length, lastBar: bars.length ? barRows(bars.slice(-1))[0] : null };
}

function setTimeframe(args: Args) {
  const chart = chartFor(args);
  const timeframe = timeframeArg(args.timeframe) ?? fail('timeframe is required.');
  return changeMarket(chart, { ...chart, timeframe }, () => setChartTimeframe(chart.id, timeframe));
}

async function chartableSymbols() {
  await loadFeedSymbols();
  return chartSymbols(session.get().symbols, feedSymbols.get().symbols);
}

async function findSymbols(args: Args) {
  const query = typeof args.query === 'string' && args.query.trim() ? args.query : fail('query is required, such as "NAS100" or "US500".');
  const symbols = await chartableSymbols();
  if (!Object.keys(session.get().symbols).length && session.get().profileId) fail('The account\'s symbols are still loading (it may be signing in); try again in a few seconds.');
  const found = searchSymbols(symbols, query, { limit: MAX_SYMBOLS_FOUND });
  return {
    symbols: found.map((spec) => ({ symbol: spec.name, description: spec.description, group: spec.path, source: isBrokerSymbol(spec.name) ? 'broker' : 'data feed' })),
    ...(found.length ? {} : { note: 'Nothing matches. Search by a common symbol name, such as "NAS100", "US500", "US30", "GER40" or "XAUUSD"; the broker\'s own names for the same market are matched.' }),
  };
}

async function setSymbol(args: Args) {
  const chart = chartFor(args);
  const symbol = typeof args.symbol === 'string' && args.symbol.trim() ? args.symbol.trim() : fail('symbol is required; find_symbols finds it.');
  if (!(await chartableSymbols())[symbol]) fail(`The terminal has no symbol "${symbol}"; find_symbols finds what it is called here.`);
  const timeframe = timeframeArg(args.timeframe) ?? chart.timeframe;
  return changeMarket(chart, { ...chart, symbol, timeframe }, () => {
    setChartSymbol(chart.id, symbol);
    if (timeframe !== chart.timeframe) setChartTimeframe(chart.id, timeframe);
  });
}

function addChartIndicator(args: Args) {
  const chart = chartFor(args);
  const type = typeof args.type === 'string' ? args.type : fail('type is required.');
  const study = getStudy(type) ?? fail(`There is no indicator "${type}"; list_indicators finds types.`);
  const inputs = (args.inputs ?? {}) as Record<string, unknown>;
  if (typeof inputs !== 'object' || inputs === null || Array.isArray(inputs)) fail('inputs must be an object.');
  const keys = new Set((study.inputs ?? []).map((input) => input.key));
  const unknown = Object.keys(inputs).filter((key) => !keys.has(key));
  if (unknown.length) fail(`${study.title} has no input ${unknown.join(', ')}; its inputs are ${[...keys].join(', ') || 'none'}.`);
  const values = Object.fromEntries(Object.entries(inputs).filter((entry): entry is [string, number | string | boolean] => ['number', 'string', 'boolean'].includes(typeof entry[1])));
  addIndicator(chart.id, type, values);
  return { added: { type, title: study.title, inputs: values }, chart: chartSummary(chart) };
}

function removeChartIndicator(args: Args) {
  const chart = chartFor(args);
  const indicator = chart.indicators.find((candidate) => candidate.id === args.id) ?? fail(`Chart ${chart.id} has no indicator ${String(args.id)}; chart_state lists them.`);
  updateChart(chart.id, (current) => ({ indicators: current.indicators.filter((candidate) => candidate.id !== indicator.id) }));
  return { removed: { id: indicator.id, type: indicator.kind } };
}

let drawingSeq = 0;

async function draw(args: Args) {
  const chart = chartFor(args);
  const engine = await loadedEngine(chart);
  const specs = Array.isArray(args.drawings) && args.drawings.length ? args.drawings as Args[] : fail('drawings must list at least one drawing.');
  if (specs.length > 50) fail('Draw at most 50 objects at a time.');
  const bars = engine.bars();
  const times = bars.map((bar) => bar.time);
  const interval = barInterval(bars, timeframeMs(toChartTimeframe(chart.timeframe)));
  const all = engine.drawings();
  let zIndex = all.reduce((top, drawing) => Math.max(top, drawing.zIndex), 0);
  const now = Date.now();
  const made = specs.map((spec, index): SerializedDrawing => {
    const where = specs.length > 1 ? `Drawing ${index + 1}: ` : '';
    const type = typeof spec.type === 'string' ? spec.type : fail(`${where}type is required.`);
    const definition = toolDefinitions.get(type) ?? fail(`${where}there is no drawing tool "${type}"; list_drawing_tools lists them.`);
    const points = Array.isArray(spec.points) ? spec.points as Args[] : fail(`${where}points are required.`);
    const problem = pointsProblem(type, definition.anchors, points.length);
    if (problem) fail(where + problem);
    const anchors = points.map((point, pointIndex): DrawingPoint => {
      const time = parseChartTime(point.time) ?? fail(`${where}point ${pointIndex + 1} has no readable time; use "YYYY-MM-DD HH:MM".`);
      const price = typeof point.price === 'number' && Number.isFinite(point.price) ? point.price : fail(`${where}point ${pointIndex + 1} needs a numeric price.`);
      return { time: snapToBar(time, times, interval), price };
    });
    if (spec.color !== undefined && !isHexColor(spec.color)) fail(`${where}color must be #rrggbb.`);
    const style = { ...styleFor(type), ...(isHexColor(spec.color) ? { lineColor: spec.color } : {}) };
    const text = definition.hasText ? (typeof spec.text === 'string' ? spec.text : definition.defaultText ?? '') : undefined;
    return agentDrawing({ id: `${agentDrawingPrefix}${now.toString(36)}-${(++drawingSeq).toString(36)}`, type, style, anchors, zIndex: ++zIndex, createdAt: now, ...(text === undefined ? {} : { text }) });
  });
  updateChart(chart.id, (current) => ({ drawings: [...current.drawings, ...made] }));
  return { drawn: made.map(describeDrawing), chart: chartSummary(chart) };
}

function removeAgentDrawings(args: Args) {
  const chart = chartFor(args);
  const ids = Array.isArray(args.ids) ? new Set(args.ids.map(String)) : null;
  const isRemoved = (drawing: SerializedDrawing) => isAgentDrawing(drawing) && (!ids || ids.has(drawing.id));
  const removed = chart.drawings.filter(isRemoved).map((drawing) => drawing.id);
  if (removed.length) updateChart(chart.id, (current) => ({ drawings: current.drawings.filter((drawing) => !isRemoved(drawing)) }));
  const userIds = ids ? [...ids].filter((id) => !removed.includes(id)) : [];
  return { removed, ...(userIds.length ? { notRemoved: userIds, reason: 'Only drawings the agent made can be removed this way.' } : {}) };
}

function scaledImage(canvas: HTMLCanvasElement, width: number) {
  const scale = Math.min(1, width / canvas.width);
  const output = document.createElement('canvas');
  output.width = Math.round(canvas.width * scale);
  output.height = Math.round(canvas.height * scale);
  output.getContext('2d')?.drawImage(canvas, 0, 0, output.width, output.height);
  const data = output.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
  return { width: output.width, height: output.height, image: { mimeType: 'image/png' as const, data } };
}

// The picture a vision model sees: the chart as the user sees it, or with a timeframe or a number
// of bars, clean candles framed on a chart the user never sees. Image cost grows with its area,
// so it is scaled down to the width asked.
async function screenshot(args: Args) {
  const chart = chartFor(args);
  const width = integerArg(args.width, SCREENSHOT_WIDTH, 480, 1600);
  const asked = timeframeArg(args.timeframe);
  if (!asked && args.bars === undefined) {
    const canvas = engineFor(chart).screenshot() ?? fail('The chart could not be drawn to an image.');
    return { chart: chartSummary(chart), shows: 'the chart as the user sees it', ...scaledImage(canvas, width) };
  }
  const timeframe = asked ?? chart.timeframe;
  const count = integerArg(args.bars, SCREENSHOT_BARS, 20, 1000);
  const canvas = await withStudyChart(chart, timeframe, Math.max(count, 300), async (engine) => {
    const bars = engine.bars();
    if (!bars.length) fail(`No ${chart.symbol} ${timeframe} bars are loaded.`);
    const interval = timeframeMs(toChartTimeframe(timeframe));
    engine.setVisibleRange({ from: bars[Math.max(0, bars.length - count)].time, to: bars[bars.length - 1].time + 3 * interval });
    await wait(SETTLE_MS);
    return engine.screenshot() ?? fail('The chart could not be drawn to an image.');
  });
  return { chart: { ...chartSummary(chart), timeframe }, shows: `the latest ${count} bars, candles only`, ...scaledImage(canvas, width) };
}

// Scripts this app run's agents wrote; only these may be replaced through scriptId.
const agentScriptIds = new Set<string>();

function lastValue(values: readonly (number | null)[]): number | null {
  for (let index = values.length - 1; index >= 0; index--) if (values[index] !== null && Number.isFinite(values[index])) return values[index];
  return null;
}

// Checked, compiled and run on the chart's own bars before anything is saved, so a broken attempt
// never reaches the user's scripts and the agent sees exactly why.
async function writePine(args: Args) {
  const chart = chartFor(args);
  const source = typeof args.source === 'string' ? args.source : fail('source is required.');
  const problem = pineSourceProblem(source);
  if (problem) fail(problem);
  const replaced = typeof args.scriptId === 'string' ? args.scriptId : null;
  if (replaced && !agentScriptIds.has(replaced)) fail(`Script ${replaced} was not written by the agent in this session, so it cannot be replaced; leave scriptId out to add a new one.`);
  let declaration: Awaited<ReturnType<typeof inspectPine>>;
  try {
    declaration = await inspectPine(source);
  } catch (error) {
    fail(`The script does not compile: ${(error as Error).message}`);
  }
  const engine = await loadedEngine(chart);
  const bars = engine.bars();
  const spec = session.get().symbols[chart.symbol];
  let output: Awaited<ReturnType<typeof runPine>>;
  try {
    output = await withTimeout(runPine({
      bars: [...bars],
      source,
      symbol: chart.symbol,
      timeframe: pineTimeframeOf(toChartTimeframe(chart.timeframe)),
      intervalMs: timeframeMs(toChartTimeframe(chart.timeframe)),
      info: { tickSize: spec ? spec.tickSize || spec.point || 10 ** -spec.digits : 0, description: spec?.description ?? chart.symbol },
      inputs: pineOverrides(declaration.inputs, {}),
    }), LOAD_TIMEOUT_MS, 'The script ran too long on the chart\'s bars.');
  } catch (error) {
    fail(`The script compiled but failed on ${bars.length} ${chart.symbol} bars: ${(error as Error).message}`);
  }
  if (replaced) {
    removePineScripts([replaced]);
    agentScriptIds.delete(replaced);
  }
  const script = await importPineScript(source, { kind: 'pasted' });
  agentScriptIds.add(script.id);
  addIndicator(chart.id, pineStudyType(script.id));
  return {
    scriptId: script.id,
    name: script.name,
    overlay: script.overlay,
    chart: chartSummary(chart),
    inputs: declaration.inputs.map((input) => input.id),
    plots: output.output.plots.map((plot) => ({ title: plot.title, last: lastValue(plot.values) })),
    ...(output.unsupported.length ? { notDrawnYet: output.unsupported } : {}),
  };
}

function createAlert(args: Args) {
  if (backtest.get().activeId) fail('Price alerts watch live prices on the real account, so they are not set during a backtest. Note the level in your report instead.');
  const chart = args.symbol === undefined ? chartFor(args) : null;
  const symbol = typeof args.symbol === 'string' ? args.symbol : chart?.symbol ?? fail('symbol is required.');
  const { profileId, status, symbols, ticks } = session.get();
  if (!isBrokerSymbol(symbol) || !symbols[symbol]) fail(`Alerts watch the broker's own quotes, and ${symbol} is not a symbol of the logged-in account.`);
  if (!profileId || !status?.isConnected) fail('Alerts need a logged-in trading account; the user is not connected.');
  if (args.direction !== 'above' && args.direction !== 'below') fail('direction must be "above" or "below".');
  const price = typeof args.price === 'number' && Number.isFinite(args.price) && args.price > 0 ? args.price : fail('price must be a positive number.');
  const side = args.side === 'ask' ? 'ask' : 'bid';
  const condition = `${side}${args.direction === 'above' ? 'Above' : 'Below'}` as PriceAlert['condition'];
  const alert: PriceAlert = { id: crypto.randomUUID(), profileId, symbol, condition, price, createdAt: Date.now(), triggeredAt: null, isEnabled: true };
  updateAlerts([...priceAlerts.get().alerts, alert]);
  const quote = ticks[symbol]?.[side];
  const isAlreadyThere = typeof quote === 'number' && quote > 0 && (args.direction === 'above' ? quote >= price : quote <= price);
  return {
    alert: { symbol, direction: args.direction, side, price },
    current: typeof quote === 'number' ? quote : null,
    ...(isAlreadyThere ? { note: `The ${side} is already ${args.direction} ${price}, so the alert fires on the next tick.` } : {}),
  };
}

const executors: Record<AgentToolName, (args: Args) => unknown> = {
  chart_state: chartState,
  get_bars: getBars,
  indicator_values: indicatorValues,
  find_levels: levels,
  find_swings: swings,
  read_chart: readChartTool,
  session_ranges: sessions,
  list_indicators: listIndicators,
  list_drawing_tools: listDrawingTools,
  find_symbols: findSymbols,
  set_symbol: setSymbol,
  set_timeframe: setTimeframe,
  layout_set: layoutSetTool,
  add_indicator: addChartIndicator,
  remove_indicator: removeChartIndicator,
  draw,
  chart_screenshot: screenshot,
  write_pine_indicator: writePine,
  create_price_alert: createAlert,
  history: historyTool,
  remove_agent_drawings: removeAgentDrawings,
  ...backtestExecutors,
  watch_set: watchSetTool,
  run_start: runStartTool,
  run_note: runNoteTool,
  ask_user: askUserTool,
  strategy_save: strategySaveTool,
  forecast_save: async (args) => {
    const chart = chartFor(args);
    const engine = await loadedEngine(chart);
    return forecastSaveTool(args, chart, engine.bars(), (drawings) => draw({ chartId: chart.id, drawings }), (range) => {
      engine.setVisibleRange({ from: range.from, to: range.to });
      engine.setPriceFocus({ from: range.from, to: range.to, low: range.low, high: range.high });
    });
  },
  forecasts: forecastsTool,
  rules_test: rulesTestTool,
  demo_state: demoStateTool,
  demo_order: demoOrderTool,
  demo_modify: demoModifyTool,
  demo_close: demoCloseTool,
  run_report: runReportTool,
  news_calendar: (args) => {
    const chart = chartFor(args);
    return newsCalendarTool(args, chart, (drawings) => draw({ chartId: chart.id, drawings }));
  },
  run_setup: runSetupTool,
  // Reading the web needs the main process, which answers it before it reaches the window.
  fetch_source: () => fail('fetch_source runs in the app\'s main process.'),
  find_zones: (args) => findZonesTool(args, draw),
};

export async function runAgentTool(call: AgentToolCall): Promise<unknown> {
  const executor = executors[call.name] ?? fail(`Unknown tool ${String(call.name)}.`);
  const chartId = typeof call.args?.chartId === 'string' ? call.args.chartId : activeChart(workspace.get())?.id ?? null;
  return withActivity(call.name, chartId, async () => executor(call.args ?? {}));
}

export function startAgentTools(): void {
  window.agent?.serve(runAgentTool);
}
