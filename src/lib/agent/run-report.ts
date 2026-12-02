import { backtest } from '../backtest/runtime';
import { rMultiple } from '../backtest/stats';
import { replay } from '../replay-session';
import { Store } from '../store';
import { agentLabel, agentStore } from './agent';
import { compareWithRules, type RuleTrade } from './honesty-model';
import { runStore, type RunState } from './run';
import { reportCsv, reportHtml, type ReportRules, type RunReport } from './run-report-model';
import { runRules, tapeOf, tradingDayAt } from './rules-check';
import { strategyStore } from './strategy';

// The run library: a report for every run, made when it finishes or is ended, kept in this browser
// with the conversation it belongs to, newest first.

export interface RunLibrary {
  readonly reports: readonly RunReport[];
}

const STORAGE_KEY = 'openterm.agentRuns.v1';
const KEPT = 50;
const DAY_MS = 86_400_000;

function load(): RunReport[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as RunReport[];
    return Array.isArray(saved) ? saved.filter((report) => typeof report?.id === 'string' && Array.isArray(report.trades)) : [];
  } catch {
    return [];
  }
}

export const runLibrary = new Store<RunLibrary>({ reports: typeof localStorage === 'undefined' ? [] : load() });

runLibrary.subscribe(() => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(runLibrary.get().reports));
  } catch {
    // The library is a convenience; the run's conversation still holds its story.
  }
});

export const latestReport = (conversationId: string | null) => runLibrary.get().reports.find((report) => report.conversationId === conversationId) ?? null;

function saveReport(report: RunReport): void {
  runLibrary.set((state) => ({ reports: [report, ...state.reports.filter((known) => known.id !== report.id)].slice(0, KEPT) }));
}

// The rules over the run's own trading days, set against the agent's trades, when the conversation's
// strategy was checked on the same market.
async function rulesPart(run: RunState, symbol: string, aiTrades: readonly { side: 'buy' | 'sell'; openTime: number; r: number | null }[], to: number): Promise<ReportRules | null> {
  const check = strategyStore.get().conversationId === run.conversationId ? strategyStore.get().check : null;
  if (!check || check.spec.symbol !== symbol || run.startedAt === null) return null;
  const years = (check.lastDay - check.firstDay + 1) / 365.25;
  try {
    const built = await tapeOf(check.spec.symbol, check.spec.timeframe);
    const first = tradingDayAt(built.tape, run.startedAt);
    const last = tradingDayAt(built.tape, to - 1);
    if (first === null || last === null) return { years, result: check.result, judgment: check.judgment, comparison: null };
    // The run's last trading day can run past its end (a day starts at 17:00 New York), so the rules'
    // trades are held to the run's own times too.
    const rules = runRules(built, check.spec, { from: first, until: last + 1 }).trades.filter((trade) => trade.time >= run.startedAt! && trade.time < to);
    const ai: RuleTrade[] = aiTrades.flatMap((trade) => {
      const day = tradingDayAt(built.tape, trade.openTime);
      return day === null || trade.r === null ? [] : [{ day, time: trade.openTime, side: trade.side, r: trade.r }];
    });
    return { years, result: check.result, judgment: check.judgment, comparison: compareWithRules(ai, rules) };
  } catch {
    return { years, result: check.result, judgment: check.judgment, comparison: null };
  }
}

export async function buildRunReport(run: RunState): Promise<RunReport | null> {
  const item = backtest.get().sessions.find((session) => session.id === run.sessionId);
  if (!item || run.startedAt === null) return null;
  const clock = replay.get().session?.time ?? null;
  const to = run.until !== null && clock !== null ? Math.min(run.until, clock) : run.until ?? clock ?? item.endTime ?? run.startedAt + DAY_MS;
  const trades = item.book.trades.filter((trade) => trade.openTime >= run.startedAt!).map((trade) => ({
    r: rMultiple(trade),
    side: trade.side,
    ticket: trade.ticket,
    profit: trade.profit,
    reason: trade.reason,
    comment: trade.comment,
    openTime: trade.openTime,
    closeTime: trade.closeTime,
    priceOpen: trade.priceOpen,
    priceClose: trade.priceClose,
  }));
  if (!trades.length && !run.wakes) return null;
  const view = agentStore.get().view;
  const report: RunReport = {
    id: `${item.id}:${run.startedAt}`,
    to,
    from: run.startedAt,
    name: strategyStore.get().card?.name ?? item.name,
    agent: view ? agentLabel(view) : 'AI agent',
    rules: await rulesPart(run, item.symbol, trades, to),
    wakes: run.wakes,
    spent: run.spent,
    symbol: item.symbol,
    trades,
    currency: item.currency,
    finishedAt: Date.now(),
    drawdown: item.book.maxDrawdownPercent,
    conversationId: run.conversationId ?? agentStore.get().conversation?.id ?? null,
  };
  saveReport(report);
  return report;
}

// A run that finishes, or is ended while it was going, leaves its report.
let previous = runStore.get();
runStore.subscribe(() => {
  const now = runStore.get();
  const wasGoing = previous.state !== 'off' && previous.state !== 'finished';
  const hasEnded = now.state === 'finished' || now.state === 'off';
  const snapshot = now.state === 'finished' ? now : previous;
  previous = now;
  if (wasGoing && hasEnded) void buildRunReport(snapshot);
});

function download(name: string, contents: string, type: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fileName = (report: RunReport, extension: string) => `openterm-run-${report.symbol}-${new Date(report.from).toISOString().slice(0, 10)}.${extension}`;

export function exportReportCsv(report: RunReport): void {
  download(fileName(report, 'csv'), reportCsv(report), 'text/csv;charset=utf-8');
}

export function exportReportHtml(report: RunReport): void {
  download(fileName(report, 'html'), reportHtml(report), 'text/html;charset=utf-8');
}
