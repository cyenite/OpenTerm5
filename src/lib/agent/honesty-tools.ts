import { ExpressionError } from '../conditions/expression';
import { MeasureError } from '../conditions/measure';
import { watchFrames, type WatchFrame } from '../watch/watch-model';
import { activeChart, workspace } from '../workspace';
import { agentStore } from './agent';
import { ENOUGH_TRADES, honestyOf, honestyPeriods, verdictOf } from './honesty-model';
import { latestReport } from './run-report';
import { honestyLines, reportDays, reportStats, signedR as reportR } from './run-report-model';
import { defaultCostPips, runRules, tapeOf, type RulesSpec } from './rules-check';
import { saveRulesCheck, strategyStore } from './strategy';
import { partLabel } from './strategy-model';
import { fail, numberArg, type Args } from './tool-support';

const DAY_MS = 86_400_000;
const judgedParts: ReadonlySet<string> = new Set(['bias', 'setup', 'trigger', 'management', 'noTrade']);

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const date = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const signedR = (value: number | null) => (value === null ? 'n/a' : `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`);
const isFrame = (value: unknown): value is WatchFrame => watchFrames.some((frame) => frame.key === value);

// rules_test: the clear rules traded over all the history the archive keeps, with the verdict saved
// to the conversation's strategy card.
export async function rulesTestTool(args: Args) {
  const state = strategyStore.get();
  const chart = activeChart(workspace.get());
  const symbol = text(args.symbol)?.toUpperCase() ?? state.setup?.symbol ?? chart?.symbol ?? fail('Name the market (symbol).');
  const timeframe: WatchFrame = isFrame(args.timeframe) ? args.timeframe : isFrame(state.setup?.focus) ? state.setup.focus : 'M15';
  const spec: RulesSpec = {
    long: text(args.long),
    short: text(args.short),
    stop: text(args.stop) ?? fail('stop is the stop price as a condition-language value, such as "(asia.high + asia.low) / 2".'),
    symbol,
    target: text(args.target),
    holdDays: Math.round(numberArg(args.holdDays, 0, 0, 20)),
    costPips: numberArg(args.costPips, defaultCostPips(symbol), 0, 100),
    shortStop: text(args.shortStop),
    timeframe,
    shortTarget: text(args.shortTarget),
  };
  let run;
  try {
    run = runRules(await tapeOf(symbol, timeframe), spec);
  } catch (error) {
    if (error instanceof MeasureError || error instanceof ExpressionError) fail(error.message);
    throw error;
  }
  const result = honestyOf(run.trades, run.firstDay, run.lastDay);
  // Settings (markets, timeframes, risk) and what the test itself trades (sessions in the conditions,
  // the entry, stop and target) are not judgment; a rule left without a condition elsewhere is.
  const judgment = (state.card?.rules ?? []).filter((rule) => !rule.when && judgedParts.has(rule.part)).map((rule) => partLabel(rule.part));
  saveRulesCheck({ at: Date.now(), spec, result, lastDay: run.lastDay, skipped: run.skipped, firstDay: run.firstDay, judgment: [...new Set(judgment)] });
  const years = (run.lastDay - run.firstDay + 1) / 365.25;
  const verdict = verdictOf(result.verdict);
  return {
    market: `${symbol} ${timeframe}, ${spec.costPips} pip${spec.costPips === 1 ? '' : 's'} a trade in costs`,
    history: `${date(run.firstDay)} to ${date(run.lastDay)} (${years.toFixed(1)} years)`,
    trades: result.trades,
    winRate: result.winRate === null ? 'n/a' : `${Math.round(result.winRate * 100)}%`,
    averageR: signedR(result.averageR),
    totalR: signedR(result.totalR),
    interval95: result.interval ? `${signedR(result.interval.low)} to ${signedR(result.interval.high)} (whole months resampled)` : 'too few months',
    periods: result.periods.map((period, index) => `${honestyPeriods[index].label} (${date(period.from)} to ${date(period.to)}): ${period.trades} trades, ${signedR(period.averageR)} a trade`),
    verdict: `${verdict.label}. ${verdict.text}`,
    ...(result.trades < ENOUGH_TRADES ? { evidence: `${result.trades} trades are too few to tell skill from luck.` } : {}),
    ...(judgment.length ? { judgment: `Judgment, not tested: ${[...new Set(judgment)].join(', ')}.` } : {}),
    next: 'The strategy card shows this check. Give the user the verdict plainly, with the trade count first.',
  };
}

// run_report: the conversation's last run as the panel shows it.
export function runReportTool() {
  const report = latestReport(agentStore.get().conversation?.id ?? null) ?? fail('This conversation has no finished run yet; a report is made when a run finishes or is ended.');
  const stats = reportStats(report.trades);
  return {
    run: `${report.name} on ${report.symbol}, ${new Date(report.from).toISOString().slice(0, 10)} to ${new Date(report.to - 1).toISOString().slice(0, 10)} (${reportDays(report)} trading days)`,
    trades: stats.count,
    won: stats.count ? `${Math.round((stats.wins / stats.count) * 100)}%` : '-',
    net: `${reportR(stats.netR)} (${stats.profit.toFixed(2)} ${report.currency})`,
    expectancy: reportR(stats.averageR),
    drawdown: `${report.drawdown.toFixed(1)}%`,
    cost: `$${report.spent.toFixed(2)} over ${report.wakes} wakes`,
    honesty: honestyLines(report),
  };
}
