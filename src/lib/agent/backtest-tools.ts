import { getStudy, timeframeMs, type InputValue, type MeridianChart } from '@meridian/charts';
import type { AgentToolName } from '../../../shared/agent';
import type { RiskOrderRequest } from '../../../shared/automation';
import { accountFigures, floatingProfit } from '../backtest/engine';
import { defaultBacktestSettings, type Book, type ClosedTrade, type SimPosition } from '../backtest/model';
import {
  activeBacktest, backtest, backtestQuote, backtestRiskOrder, backtestSettled, cancelBacktestOrder, closeBacktestPosition, createBacktest, endBacktest, modifyBacktestOrder,
  modifyBacktestPosition, prepareSymbol,
} from '../backtest/runtime';
import { settingsProblem, simulationOf, type BacktestSession } from '../backtest/session-model';
import { backtestStats, netOf, rMultiple } from '../backtest/stats';
import { chartInstance } from '../chart-instances';
import { isChartTimeframe, parseTimeframe, toChartTimeframe, type ChartTimeframe } from '../mt5-timeframes';
import { pineOverrides } from '../pine/pine-inputs';
import { runPine } from '../pine/pine-runtime';
import { pineTimeframeOf } from '../pine/pine-script';
import { pineScripts, pineScriptSource, pineStudyType } from '../pine/pine-scripts';
import { stepReplay } from '../replay';
import { replay } from '../replay-session';
import { session } from '../session';
import { setChartSymbol, setChartTimeframe, type ChartConfig } from '../workspace';
import { researchStats, type ResearchTrade } from './backtest-research';
import { combinations, pendingType } from './backtest-tools-model';
import { formatChartTime, parseChartTime } from './chart-tools-model';
import { plotSignals, simulateSignals, type SignalDirection, type SignalTrade, type StopRule } from './signal-backtest';
import { chartFor, chartSummary, fail, integerArg, LOAD_TIMEOUT_MS, loadedEngine, wait, withTimeout, type Args } from './tool-support';
import { checkWatches, isWake, type Wake } from '../watch/run-watches';

const MAX_STEPS = 500;
const STEP_WAIT_MS = 5_000;
const REPORT_TRADES = 300;
const RELOAD_START_MS = 2_000;

type BacktestToolName = Extract<AgentToolName, `backtest_${string}`>;

const round = (value: number, places: number) => Number(value.toFixed(places));

function running(): BacktestSession {
  if (backtest.get().isStarting) fail('The backtest is still starting.');
  return activeBacktest(backtest.get()) ?? fail('No backtest is running; start one with backtest_start.');
}

async function until(isDone: () => boolean, ms: number): Promise<void> {
  const started = Date.now();
  while (!isDone() && Date.now() - started < ms) await wait(25);
}

// The chart shows the replay time once its engine has revealed the bars up to it.
async function revealed(engine: MeridianChart | undefined): Promise<void> {
  const time = replay.get().session?.time;
  if (!engine || time === null || time === undefined) return;
  await until(() => engine.replayTime() === time, STEP_WAIT_MS);
}

// A Pine-free way to reload a chart after its symbol or timeframe changed.
async function reloaded(engine: MeridianChart, change: () => void): Promise<void> {
  const before = engine.ready();
  change();
  await until(() => engine.ready() !== before, RELOAD_START_MS);
  await withTimeout(engine.ready(), LOAD_TIMEOUT_MS, 'The chart did not finish loading.');
}

function describePosition(position: SimPosition, current: BacktestSession) {
  const profit = floatingProfit(simulationOf(current), position, backtest.get().bids);
  return {
    ticket: position.ticket,
    side: position.side,
    volume: position.volume,
    entry: position.priceOpen,
    stopLoss: position.sl || null,
    takeProfit: position.tp || null,
    profit: profit === null ? null : round(profit, 2),
    r: profit !== null && position.initialRisk > 0 ? round(profit / position.initialRisk, 2) : null,
    opened: formatChartTime(position.time),
    reason: position.comment,
  };
}

function describeTrade(trade: ClosedTrade) {
  const r = rMultiple(trade);
  return {
    ticket: trade.ticket,
    side: trade.side,
    opened: formatChartTime(trade.openTime),
    closed: formatChartTime(trade.closeTime),
    entry: trade.priceOpen,
    exit: trade.priceClose,
    volume: trade.volume,
    profit: round(netOf(trade), 2),
    r: r === null ? null : round(r, 2),
    // The engine keeps excursions as money, adverse ones negative; R here is a size, as in backtest_signals.
    mfeR: trade.initialRisk > 0 ? round(Math.abs(trade.mfe) / trade.initialRisk, 2) : null,
    maeR: trade.initialRisk > 0 ? round(Math.abs(trade.mae) / trade.initialRisk, 2) : null,
    exitedBy: trade.reason,
    reason: trade.comment,
  };
}

function summary(current: BacktestSession) {
  const stats = backtestStats(current.book, current.settings.balance);
  return { trades: stats.trades, winRate: stats.winRate, netProfit: round(stats.netProfit, 2), returnPercent: round(stats.returnPercent, 2), averageR: stats.averageR === null ? null : round(stats.averageR, 2), profitFactor: stats.profitFactor === null ? null : round(stats.profitFactor, 2), maxDrawdownPercent: round(stats.maxDrawdownPercent, 2) };
}

function snapshot() {
  const state = backtest.get();
  const current = running();
  const { book } = current;
  const figures = accountFigures(book, simulationOf(current), state.bids);
  const quote = backtestQuote(state, current.symbol);
  return {
    isSimulated: true,
    session: { name: current.name, symbol: current.symbol, timeframe: current.timeframe, from: formatChartTime(current.startTime), to: current.endTime === null ? null : formatChartTime(current.endTime) },
    time: book.time === null ? null : formatChartTime(book.time),
    isFinished: replay.get().session?.isFinished ?? false,
    quote: quote ? { bid: quote.bid, ask: quote.ask } : null,
    account: { currency: current.currency, balance: round(figures.balance, 2), equity: round(figures.equity, 2), freeMargin: round(figures.freeMargin, 2) },
    positions: book.positions.map((position) => describePosition(position, current)),
    orders: book.orders.map((order) => ({ ticket: order.ticket, type: order.type, volume: order.volume, price: order.price, stopLoss: order.sl || null, takeProfit: order.tp || null, reason: order.comment })),
    recentTrades: book.trades.slice(-5).map(describeTrade),
    stats: summary(current),
  };
}

async function start(args: Args) {
  const account = session.get().account ?? fail('Backtests replay the logged-in account\'s history and symbols: the user must log in to a broker account first.');
  if (activeBacktest(backtest.get())) fail('A backtest is already running: carry on with it, or call backtest_end first.');
  const chart = chartFor(args);
  const engine = await loadedEngine(chart);
  const symbol = typeof args.symbol === 'string' ? args.symbol : chart.symbol;
  if (!session.get().symbols[symbol]) fail(`${symbol} is not a symbol of the logged-in account.`);
  if (symbol !== chart.symbol) await reloaded(engine, () => setChartSymbol(chart.id, symbol));
  const text = typeof args.timeframe === 'string' ? args.timeframe : null;
  const timeframe: ChartTimeframe = text ? parseTimeframe(text) ?? (isChartTimeframe(text) ? text : fail(`"${text}" is not a timeframe the terminal offers.`)) : chart.timeframe;
  if (timeframe !== chart.timeframe) await reloaded(engine, () => setChartTimeframe(chart.id, timeframe));
  const from = parseChartTime(args.from) ?? fail('from must be a chart time such as "2026-09-01 00:00".');
  const to = args.to === undefined ? null : parseChartTime(args.to) ?? fail('to must be a chart time.');
  if (to !== null && to <= from) fail('to must be after from.');
  const settings = {
    ...defaultBacktestSettings,
    ...(typeof args.balance === 'number' ? { balance: args.balance } : {}),
    ...(typeof args.commissionPerLot === 'number' ? { commissionPerLot: args.commissionPerLot } : {}),
    ...(typeof args.spreadPoints === 'number' ? { spreadPoints: args.spreadPoints } : {}),
  };
  const problem = settingsProblem(settings);
  if (problem) fail(problem);
  const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : `Agent: ${symbol} ${timeframe}`;
  try {
    await createBacktest({ name, symbol, account: `${account.login} on ${account.server}`, currency: account.currency, timeframe, startTime: from, endTime: to, settings });
  } catch (error) {
    fail(`The backtest could not start: ${(error as Error).message}`);
  }
  await backtestSettled();
  await revealed(chartInstance(chart.id));
  return { ...snapshot(), ...(backtest.get().notice ? { notice: backtest.get().notice } : {}) };
}

const ticketsOf = (book: Book) => JSON.stringify([book.positions.map((position) => [position.ticket, position.volume]), book.orders.map((order) => order.ticket), book.trades.length]);

interface SignalWatch {
  readonly plot: string;
  readonly indicator: { readonly type: string; readonly title: string; readonly inputs: Record<string, InputValue> };
}

// The watched plot's value on the newest revealed bar, computed afresh from those bars only.
// Pine studies run directly rather than through the chart, which waits between runs.
async function plotValue(chart: ChartConfig, engine: MeridianChart, watch: SignalWatch): Promise<number | null> {
  const bars = engine.bars();
  if (!bars.length) return null;
  const definition = getStudy(watch.indicator.type) ?? fail(`${watch.indicator.title} is no longer available.`);
  let plots: readonly { title: string; values: readonly (number | null)[] }[];
  if (definition.compute) {
    plots = definition.compute(bars, watch.indicator.inputs).plots;
  } else {
    const script = pineScripts.get().scripts.find((candidate) => pineStudyType(candidate.id) === watch.indicator.type) ?? fail(`${watch.indicator.title} cannot be watched step by step.`);
    const timeframe = toChartTimeframe(chart.timeframe);
    const spec = session.get().symbols[chart.symbol];
    const run = await runPine({ bars: [...bars], source: await pineScriptSource(script.id), symbol: chart.symbol, timeframe: pineTimeframeOf(timeframe), intervalMs: timeframeMs(timeframe), info: { tickSize: spec ? spec.point || 10 ** -spec.digits : 0, description: spec?.description ?? chart.symbol }, inputs: pineOverrides(script.inputs, watch.indicator.inputs) });
    plots = run.output.plots;
  }
  const plot = plots.find((candidate) => candidate.title === watch.plot) ?? fail(`${watch.indicator.title} has no plot titled "${watch.plot}"; its plots are ${plots.map((candidate) => `"${candidate.title}"`).join(', ')}.`);
  const value = plot.values[bars.length - 1];
  return value === null || value === undefined || !Number.isFinite(value) ? null : value;
}

function signalWatch(engine: MeridianChart, value: unknown): SignalWatch | null {
  if (value === undefined) return null;
  const spec = typeof value === 'object' && value !== null ? value as Record<string, unknown> : fail('untilSignal needs { "indicatorId": ..., "plot": ... }.');
  const indicator = engine.indicators().find((candidate) => candidate.id === spec.indicatorId) ?? fail(`The chart has no indicator ${String(spec.indicatorId)}; chart_state lists them.`);
  const plot = typeof spec.plot === 'string' ? spec.plot : fail('untilSignal.plot is required: the title of the plot to watch.');
  return { plot, indicator };
}

// What woke the replay, as the agent reads it: each watch that fired with the values it read, each
// that lapsed, and the wakes that are always on.
function describeWake(wake: Wake) {
  return {
    fired: wake.fired.map((item) => ({ id: item.watch.id, name: item.watch.name, at: formatChartTime(item.time), when: item.watch.when, values: item.values, note: item.watch.note })),
    ...(wake.expired.length ? { expired: wake.expired.map((watch) => `${watch.id} "${watch.name}" ended (${watch.expires})`) } : {}),
    ...(wake.events.length ? { events: wake.events } : {}),
  };
}

async function advance(args: Args) {
  const before = running().book;
  const chart = chartFor({});
  const engine = chartInstance(chart.id) ?? fail('The backtest chart is not on screen.');
  const watch = signalWatch(engine, args.untilSignal);
  let woke: Wake | null = null;
  const target = args.to === undefined ? null : parseChartTime(args.to) ?? fail('to must be a chart time.');
  const mode = args.until === 'event' || args.until === 'flat' || args.until === 'watch' ? args.until : 'steps';
  const isLong = target !== null || mode === 'watch';
  const steps = integerArg(args.steps, watch || isLong ? MAX_STEPS * (isLong ? 4 : 1) : 1, 1, isLong ? MAX_STEPS * 4 : MAX_STEPS);
  if (watch) await plotValue(chart, engine, watch);
  let moved = 0;
  let stoppedBy: 'steps' | 'event' | 'flat' | 'signal' | 'watch' | 'time' | 'end' = 'steps';
  while (moved < steps) {
    const current = replay.get().session;
    if (!current || current.isFinished || current.time === null) {
      stoppedBy = 'end';
      break;
    }
    if (target !== null && current.time >= target) {
      stoppedBy = 'time';
      break;
    }
    const time = current.time;
    stepReplay();
    await until(() => replay.get().session?.time !== time || !!replay.get().session?.isFinished, STEP_WAIT_MS);
    if (replay.get().session?.time === time) {
      stoppedBy = 'end';
      break;
    }
    moved++;
    await backtestSettled();
    const book = running().book;
    if (mode === 'event' && ticketsOf(book) !== ticketsOf(before)) {
      stoppedBy = 'event';
      break;
    }
    if (mode === 'flat' && !book.positions.length && !book.orders.length) {
      stoppedBy = 'flat';
      break;
    }
    if (watch) {
      await revealed(engine);
      const value = await plotValue(chart, engine, watch);
      if (value !== null && value !== 0) {
        stoppedBy = 'signal';
        break;
      }
    }
    if (mode === 'watch') {
      const wake = await checkWatches(before);
      if (isWake(wake)) {
        woke = wake;
        stoppedBy = 'watch';
        break;
      }
    }
  }
  await revealed(engine);
  const after = running().book;
  return {
    moved,
    stoppedBy,
    ...(woke ? { woke: describeWake(woke) } : {}),
    happened: after.journal.slice(before.journal.length).map((line) => `${formatChartTime(line.time)} ${line.message}`),
    closedTrades: after.trades.slice(before.trades.length).map(describeTrade),
    ...snapshot(),
  };
}

async function order(args: Args) {
  const current = running();
  const side = args.side === 'buy' || args.side === 'sell' ? args.side : fail('side must be "buy" or "sell".');
  const stopLoss = typeof args.stopLoss === 'number' && args.stopLoss > 0 ? args.stopLoss : fail('stopLoss is required: every backtest trade needs a defined risk.');
  const reason = typeof args.reason === 'string' && args.reason.trim() ? args.reason.trim().slice(0, 200) : fail('reason is required: say which setup and rule this trade follows.');
  const problem = await prepareSymbol(current.symbol);
  if (problem) fail(problem);
  const quote = backtestQuote(backtest.get(), current.symbol) ?? fail(`${current.symbol} has no price at this point of the replay.`);
  const entry = typeof args.entry === 'number' ? args.entry : null;
  const type = entry === null ? side : pendingType(side, entry, quote);
  const lots = typeof args.lots === 'number' && args.lots > 0 ? args.lots : null;
  const request: RiskOrderRequest = {
    type,
    mode: lots === null ? 'percentBalance' : 'lots',
    value: lots ?? (typeof args.riskPercent === 'number' && args.riskPercent > 0 ? Math.min(args.riskPercent, 10) : 1),
    symbol: current.symbol,
    comment: reason,
    stopLoss: { unit: 'price', value: stopLoss },
    ...(typeof args.takeProfit === 'number' ? { takeProfits: [{ distance: { unit: 'price' as const, value: args.takeProfit }, share: 100 }] } : typeof args.takeProfitR === 'number' ? { takeProfitR: [args.takeProfitR] } : {}),
    ...(entry === null ? {} : { price: entry }),
  };
  let outcome: Awaited<ReturnType<typeof backtestRiskOrder>>;
  try {
    outcome = await backtestRiskOrder(request);
  } catch (error) {
    fail(`The order was refused: ${(error as Error).message}`);
  }
  const refused = outcome.results.find((result) => !result.isSuccess);
  if (refused || !outcome.results.length) fail(`The order was refused: ${refused?.comment ?? 'no order was placed'}${outcome.warnings.length ? ` (${outcome.warnings.join('; ')})` : ''}.`);
  return {
    placed: { type, lots: outcome.lots, entry: outcome.entry, stopLoss: outcome.stopLoss, takeProfits: outcome.takeProfits, riskMoney: round(outcome.riskMoney, 2) },
    ...(outcome.warnings.length ? { warnings: outcome.warnings } : {}),
    ...snapshot(),
  };
}

function modify(args: Args) {
  const { book } = running();
  const ticket = typeof args.ticket === 'number' ? args.ticket : fail('ticket is required.');
  const position = book.positions.find((candidate) => candidate.ticket === ticket);
  const pending = book.orders.find((candidate) => candidate.ticket === ticket);
  const stopLoss = typeof args.stopLoss === 'number' ? args.stopLoss : null;
  const takeProfit = typeof args.takeProfit === 'number' ? args.takeProfit : null;
  let error: string | null;
  if (position) error = modifyBacktestPosition(ticket, stopLoss ?? position.sl, takeProfit ?? position.tp);
  else if (pending) error = modifyBacktestOrder(ticket, { price: pending.price, stopLimit: pending.stopLimit, sl: stopLoss ?? pending.sl, tp: takeProfit ?? pending.tp, expiration: pending.expiration });
  else error = `Ticket ${ticket} is not open in the backtest.`;
  if (error) fail(error);
  return snapshot();
}

function close(args: Args) {
  const { book } = running();
  const ticket = typeof args.ticket === 'number' ? args.ticket : fail('ticket is required.');
  const volume = typeof args.volume === 'number' && args.volume > 0 ? args.volume : undefined;
  const error = book.orders.some((candidate) => candidate.ticket === ticket) ? cancelBacktestOrder(ticket) : closeBacktestPosition(ticket, volume);
  if (error) fail(error);
  return snapshot();
}

function researchTrades(trades: readonly ClosedTrade[]): ResearchTrade[] {
  return trades.flatMap((trade) => {
    const r = rMultiple(trade);
    return r === null ? [] : [{ r, side: trade.side, openTime: trade.openTime, closeTime: trade.closeTime }];
  });
}

function reportOf(current: BacktestSession) {
  const { book } = current;
  const stats = backtestStats(book, current.settings.balance);
  return {
    session: { name: current.name, symbol: current.symbol, timeframe: current.timeframe, from: formatChartTime(current.startTime), reached: book.time === null ? null : formatChartTime(book.time), currency: current.currency, startingBalance: current.settings.balance },
    account: { ...stats, netProfit: round(stats.netProfit, 2), maxDrawdown: round(stats.maxDrawdown, 2), averageHoldHours: stats.averageHoldMs === null ? null : round(stats.averageHoldMs / 3_600_000, 1) },
    research: researchStats(researchTrades(book.trades)),
    ...(book.trades.some((trade) => trade.initialRisk <= 0) ? { note: 'Trades without a stop loss have no R and are left out of the research statistics.' } : {}),
    trades: book.trades.slice(-REPORT_TRADES).map(describeTrade),
    ...(book.trades.length > REPORT_TRADES ? { tradesLeftOut: book.trades.length - REPORT_TRADES } : {}),
  };
}

function report() {
  const state = backtest.get();
  const current = activeBacktest(state) ?? state.sessions[0] ?? fail('There is no backtest yet; start one with backtest_start.');
  return reportOf(current);
}

async function end() {
  const current = running();
  await backtestSettled();
  const final = reportOf(activeBacktest(backtest.get()) ?? current);
  endBacktest();
  return { ended: current.name, ...final };
}

function stopRule(value: unknown): StopRule {
  const stop = typeof value === 'object' && value !== null ? value as Record<string, unknown> : fail('stop is required, such as { "atr": 1.5 }.');
  if (typeof stop.atr === 'number' && stop.atr > 0) return { kind: 'atr', multiple: stop.atr, period: 14 };
  if (typeof stop.percent === 'number' && stop.percent > 0) return { kind: 'percent', value: stop.percent };
  if (typeof stop.distance === 'number' && stop.distance > 0) return { kind: 'distance', value: stop.distance };
  fail('stop needs one positive value: atr, percent or distance.');
}

function tradeLine(trade: SignalTrade) {
  return { side: trade.side, opened: formatChartTime(trade.openTime), closed: formatChartTime(trade.closeTime), entry: trade.entry, exit: trade.exit, r: round(trade.r, 2), mfeR: round(trade.mfeR, 2), maeR: round(trade.maeR, 2), exitedBy: trade.reason, bars: trade.barsHeld };
}

async function signals(args: Args) {
  const chart = chartFor(args);
  const engine = await loadedEngine(chart);
  if (args.from !== undefined) await engine.loadHistoryTo(parseChartTime(args.from) ?? fail('from must be a chart time.'));
  const bars = [...engine.bars()];
  if (bars.length < 50) fail(`Only ${bars.length} bars are loaded; a backtest needs more history.`);
  const id = typeof args.scriptId === 'string' ? args.scriptId.replace(/^pine-/, '') : fail('scriptId is required.');
  const script = pineScripts.get().scripts.find((candidate) => candidate.id === id) ?? fail(`There is no Pine script ${id}; write one with write_pine_indicator.`);
  const longPlot = typeof args.longPlot === 'string' ? args.longPlot : null;
  const shortPlot = typeof args.shortPlot === 'string' ? args.shortPlot : null;
  if (!longPlot && !shortPlot) fail('Name the plot that signals entries: longPlot, shortPlot or both.');
  const direction: SignalDirection = longPlot && shortPlot ? 'both' : longPlot ? 'long' : 'short';
  const spec = session.get().symbols[chart.symbol];
  const point = spec ? spec.point || 10 ** -spec.digits : 0;
  const cost = (typeof args.costPoints === 'number' ? args.costPoints : spec?.spread ?? 0) * point;
  const rules = {
    stop: args.stop === undefined ? null : stopRule(args.stop),
    cost,
    maxBars: typeof args.maxBars === 'number' && args.maxBars >= 1 ? Math.floor(args.maxBars) : null,
    targetR: typeof args.targetR === 'number' && args.targetR > 0 ? args.targetR : null,
    direction,
    isExitOnOpposite: args.exitOnOpposite === true,
  };
  const inputId = (key: string) => script.inputs.find((input) => input.id === key || input.title.toLowerCase() === key.toLowerCase())?.id ?? fail(`${script.name} has no input "${key}"; its inputs are ${script.inputs.map((input) => input.title || input.id).join(', ') || 'none'}.`);
  const sweep = typeof args.sweep === 'object' && args.sweep !== null ? Object.fromEntries(Object.entries(args.sweep as Record<string, unknown>).map(([key, values]) => [inputId(key), Array.isArray(values) ? values : [values]])) : {};
  const source = await pineScriptSource(script.id);
  const timeframe = toChartTimeframe(chart.timeframe);
  const runs = [];
  let combos: Record<string, unknown>[];
  try {
    combos = combinations(sweep);
  } catch (error) {
    fail((error as Error).message);
  }
  let levelsUsed: string[] = [];
  for (const combo of combos) {
    const output = await withTimeout(runPine({
      bars,
      source,
      symbol: chart.symbol,
      timeframe: pineTimeframeOf(timeframe),
      intervalMs: timeframeMs(timeframe),
      info: { tickSize: point, description: spec?.description ?? chart.symbol },
      inputs: pineOverrides(script.inputs, combo as Record<string, never>),
    }), LOAD_TIMEOUT_MS * 2, 'The script ran too long on the history.').catch((error: Error) => fail(`The script failed: ${error.message}`));
    const plot = (title: string | null) => {
      if (!title) return bars.map(() => false);
      const found = output.output.plots.find((candidate) => candidate.title === title) ?? fail(`${script.name} has no plot titled "${title}"; its plots are ${output.output.plots.map((candidate) => `"${candidate.title}"`).join(', ')}.`);
      return plotSignals(found.values);
    };
    const level = (title: string) => output.output.plots.find((candidate) => candidate.title.toLowerCase() === title.toLowerCase())?.values ?? null;
    const exitValues = level('Exit');
    const levels = { stops: level('Stop'), targets: level('Target'), exits: exitValues && plotSignals(exitValues) };
    if (!rules.stop && !levels.stops) fail(`Give stop, or plot the stop price as "Stop" in ${script.name}.`);
    levelsUsed = ['Stop', 'Target', 'Exit'].filter((title) => level(title));
    const trades = simulateSignals(bars, plot(longPlot), plot(shortPlot), rules, levels);
    runs.push({ combo, trades, stats: researchStats(trades) });
  }
  const labelled = (combo: Record<string, unknown>) => Object.fromEntries(Object.entries(combo).map(([key, value]) => [script.inputs.find((input) => input.id === key)?.title || key, value]));
  // SQN weighs the edge by its consistency and the number of trades, so a lucky handful does not win.
  const ranked = [...runs].sort((left, right) => (right.stats.sqn ?? -Infinity) - (left.stats.sqn ?? -Infinity) || (right.stats.averageR ?? -Infinity) - (left.stats.averageR ?? -Infinity));
  const best = ranked[0];
  const exits = Object.fromEntries([...new Set(best.trades.map((trade) => trade.reason))].map((reason) => [reason, best.trades.filter((trade) => trade.reason === reason).length]));
  return {
    chart: chartSummary(chart),
    script: { id: script.id, name: script.name },
    history: { bars: bars.length, from: formatChartTime(bars[0].time), to: formatChartTime(bars[bars.length - 1].time) },
    rules: { ...rules, cost: round(cost, 8) },
    ...(levelsUsed.length ? { levelsFromScript: levelsUsed } : {}),
    ...(runs.length > 1 ? { sweep: ranked.map((run) => ({ inputs: labelled(run.combo), count: run.stats.count, averageR: run.stats.averageR, winRate: run.stats.winRate, profitFactor: run.stats.profitFactor, sqn: run.stats.sqn, maxDrawdownR: run.stats.maxDrawdownR })) } : {}),
    best: { inputs: labelled(best.combo), stats: best.stats, exits, recentTrades: best.trades.slice(-15).map(tradeLine) },
    ...(best.stats.count < 30 ? { caution: `Only ${best.stats.count} trades: too few to trust; load more history with from, or loosen the entry.` } : {}),
  };
}

export const backtestExecutors: Record<BacktestToolName, (args: Args) => unknown> = {
  backtest_signals: signals,
  backtest_start: start,
  backtest_state: () => snapshot(),
  backtest_advance: advance,
  backtest_order: order,
  backtest_modify: modify,
  backtest_close: close,
  backtest_report: report,
  backtest_end: end,
};

