import { ENOUGH_TRADES, honestyPeriods, verdictOf, type Comparison, type HonestyResult } from './honesty-model';

// The report a run leaves: what the agent traded and how it did, and, where the strategy's rules were
// checked, how they did over the years and against the agent's own trades in the run. It goes to the
// run library, the panel, and CSV and HTML files.

export interface ReportTrade {
  readonly r: number | null;
  readonly side: 'buy' | 'sell';
  readonly ticket: number;
  readonly profit: number;
  readonly reason: string;
  readonly comment: string;
  readonly openTime: number;
  readonly closeTime: number;
  readonly priceOpen: number;
  readonly priceClose: number;
}

export interface ReportRules {
  // The years-long check, and the rules' own trades over the run's days set against the agent's.
  readonly years: number;
  readonly result: HonestyResult;
  readonly judgment: readonly string[];
  readonly comparison: Comparison | null;
}

export interface RunReport {
  readonly id: string;
  readonly to: number;
  readonly from: number;
  readonly name: string;
  readonly agent: string;
  readonly rules: ReportRules | null;
  readonly wakes: number;
  readonly spent: number;
  readonly symbol: string;
  readonly trades: readonly ReportTrade[];
  readonly currency: string;
  readonly finishedAt: number;
  readonly drawdown: number;
  readonly conversationId: string | null;
}

export interface ReportStats {
  readonly count: number;
  readonly netR: number;
  readonly wins: number;
  readonly profit: number;
  readonly averageR: number | null;
}

const DAY_MS = 86_400_000;

export function reportStats(trades: readonly ReportTrade[]): ReportStats {
  const rs = trades.map((trade) => trade.r).filter((r): r is number => r !== null);
  return {
    count: trades.length,
    netR: rs.reduce((sum, r) => sum + r, 0),
    wins: rs.filter((r) => r > 0).length,
    profit: trades.reduce((sum, trade) => sum + trade.profit, 0),
    averageR: rs.length ? rs.reduce((sum, r) => sum + r, 0) / rs.length : null,
  };
}

export const signedR = (value: number | null) => (value === null ? '-' : `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`);
const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const stamp = (time: number) => new Date(time).toISOString().slice(0, 16).replace('T', ' ');

// Mon to Fri from the run's first day up to its end.
export function reportDays(report: RunReport): number {
  let days = 0;
  for (let at = Math.floor(report.from / DAY_MS) * DAY_MS; at < report.to; at += DAY_MS) {
    const weekday = new Date(at).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days++;
  }
  return days;
}

// The honesty check in sentences, evidence first: the panel, the HTML file and the agent read the same.
export function honestyLines(report: RunReport): string[] {
  const stats = reportStats(report.trades);
  const lines = [stats.count < ENOUGH_TRADES
    ? `${stats.count} trade${stats.count === 1 ? '' : 's'} in this run: far too few to tell skill from luck.`
    : `${stats.count} trades in this run.`];
  const rules = report.rules;
  if (!rules) return [...lines, 'The rules were not checked mechanically (rules_test), so the run cannot be set against them.'];
  const { result } = rules;
  const interval = result.interval ? ` (95% ${signedR(result.interval.low)} to ${signedR(result.interval.high)})` : '';
  lines.push(`The rules alone over ${rules.years.toFixed(1)} years of history: ${result.trades} trades, ${signedR(result.averageR)} a trade${interval}. ${verdictOf(result.verdict).label}.`);
  const { comparison } = rules;
  if (comparison) {
    const taken = comparison.shared + comparison.skipped;
    lines.push(`Over this run's days the rules took ${taken} trade${taken === 1 ? '' : 's'} (${signedR(comparison.rulesR)}). The agent took ${comparison.shared} of them (${signedR(comparison.sharedR)} as it traded them), added ${comparison.added} of its own (${signedR(comparison.addedR)}) and passed ${comparison.skipped} (${signedR(comparison.skippedR)} for the rules).`);
  }
  if (rules.judgment.length) lines.push(`Judgment the check could not test: ${rules.judgment.join(', ')}.`);
  return lines;
}

function csvCell(value: string | number | null): string {
  const raw = value === null ? '' : String(value);
  const text = typeof value === 'string' && /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

export function reportCsv(report: RunReport): string {
  const rows: (string | number | null)[][] = [['Ticket', 'Side', 'Opened', 'Closed', 'Open price', 'Close price', 'R', `Profit (${report.currency})`, 'Exit', 'Reason']];
  for (const trade of report.trades) {
    rows.push([trade.ticket, trade.side, stamp(trade.openTime), stamp(trade.closeTime), trade.priceOpen, trade.priceClose, trade.r === null ? null : Number(trade.r.toFixed(2)), Number(trade.profit.toFixed(2)), trade.reason, trade.comment]);
  }
  return '﻿' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

export function reportHtml(report: RunReport): string {
  const stats = reportStats(report.trades);
  const cells = [
    ['Trades', String(stats.count)],
    ['Won', stats.count ? `${Math.round((stats.wins / stats.count) * 100)}%` : '-'],
    ['Net', signedR(stats.netR)],
    ['Expectancy', signedR(stats.averageR)],
    ['Drawdown', `${report.drawdown.toFixed(1)}%`],
    ['Cost', `$${report.spent.toFixed(2)}`],
  ];
  const periods = report.rules?.result.periods.map((period, index) => `<tr><td>${honestyPeriods[index].label}</td><td>${period.trades}</td><td>${signedR(period.averageR)}</td></tr>`).join('') ?? '';
  const trades = report.trades.map((trade) => `<tr><td>${trade.ticket}</td><td>${trade.side}</td><td>${stamp(trade.openTime)}</td><td>${stamp(trade.closeTime)}</td><td>${trade.priceOpen}</td><td>${trade.priceClose}</td><td>${signedR(trade.r)}</td><td>${trade.profit.toFixed(2)}</td><td>${escapeHtml(trade.reason)}</td><td>${escapeHtml(trade.comment)}</td></tr>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(report.name)} - run report</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;max-width:960px;margin:32px auto;padding:0 16px;color:#1d1d1f;background:#fff}
h1{font-size:20px;margin:0 0 4px}p.meta{color:#6e6e73;margin:0 0 20px}
dl{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:0 0 20px}dl div{padding:8px;border:1px solid #e5e5ea;border-radius:8px}dt{color:#6e6e73;font-size:12px}dd{margin:0;font-weight:600}
table{border-collapse:collapse;width:100%;margin:8px 0 20px}td,th{border-bottom:1px solid #e5e5ea;padding:4px 6px;text-align:left;font-size:13px}
@media (prefers-color-scheme:dark){body{color:#f2f2f7;background:#1c1c1e}dl div,td,th{border-color:#3a3a3c}p.meta,dt{color:#a1a1a6}}
</style></head><body>
<h1>${escapeHtml(report.name)}</h1>
<p class="meta">${escapeHtml(report.symbol)} · ${day(report.from)} to ${day(report.to - 1)} · ${escapeHtml(report.agent)} · ${report.wakes} wakes · simulated trades</p>
<dl>${cells.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
<h2>Honesty check</h2>
${honestyLines(report).map((line) => `<p>${escapeHtml(line)}</p>`).join('\n')}
${periods ? `<table><thead><tr><th>Period of history</th><th>Rules trades</th><th>Average</th></tr></thead><tbody>${periods}</tbody></table>` : ''}
<h2>Trades</h2>
<table><thead><tr><th>Ticket</th><th>Side</th><th>Opened</th><th>Closed</th><th>Open</th><th>Close</th><th>R</th><th>Profit</th><th>Exit</th><th>Reason</th></tr></thead><tbody>${trades}</tbody></table>
</body></html>
`;
}
