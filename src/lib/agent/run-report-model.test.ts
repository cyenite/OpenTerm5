import assert from 'node:assert/strict';
import { test } from 'node:test';
import { honestyOf } from './honesty-model';
import { honestyLines, reportCsv, reportDays, reportHtml, reportStats, type RunReport } from './run-report-model';

const start = Date.UTC(2025, 11, 15);
const report: RunReport = {
  id: 'run-1',
  to: Date.UTC(2025, 11, 18),
  from: start,
  name: 'London breakout <of> the Asian range',
  agent: 'Claude Code · opus',
  rules: null,
  wakes: 1,
  spent: 0.39,
  symbol: 'EURUSD',
  trades: [
    { r: -1, side: 'buy', ticket: 1, profit: -49.92, reason: 'sl', comment: '=HYPERLINK("x")', openTime: start + 86_400_000 + 36_900_000, closeTime: start + 86_400_000 + 40_800_000, priceOpen: 1.17596, priceClose: 1.17518 },
  ],
  currency: 'USD',
  finishedAt: start,
  drawdown: 0.5,
  conversationId: 'c1',
};

test('a report sums the agent\'s trades and counts the run\'s trading days', () => {
  assert.deepEqual(reportStats(report.trades), { count: 1, netR: -1, wins: 0, profit: -49.92, averageR: -1 });
  assert.equal(reportDays(report), 3, 'Monday to Wednesday');
});

test('the honesty check leads with the size of the evidence and says when rules were not checked', () => {
  const lines = honestyLines(report);
  assert.match(lines[0], /^1 trade in this run: far too few to tell skill from luck\./);
  assert.match(lines[1], /not checked mechanically/);
  const DAY = Date.UTC(2024, 0, 1) / 86_400_000;
  const result = honestyOf(Array.from({ length: 200 }, (_, index) => ({ day: DAY + index * 3, time: 0, side: 'buy' as const, r: index % 2 ? 2 : -1 })), DAY, DAY + 599);
  const checked = honestyLines({ ...report, rules: { years: 1.6, result, judgment: ['Bias'], comparison: { shared: 1, sharedR: -1, added: 0, addedR: 0, skipped: 0, skippedR: 0, aiR: -1, rulesR: -1 } } });
  assert.match(checked[1], /^The rules alone over 1\.6 years of history: 200 trades, \+0\.50R a trade \(95% /);
  assert.match(checked[2], /the rules took 1 trade \(-1\.00R\)\. The agent took 1 of them/);
  assert.equal(checked[3], 'Judgment the check could not test: Bias.');
});

test('the CSV keeps one row a trade and defuses spreadsheet formulas', () => {
  const lines = reportCsv(report).replace('﻿', '').trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^"1","buy","2025-12-16 10:15","2025-12-16 11:20","1\.17596","1\.17518","-1","-49\.92","sl","'=HYPERLINK\(""x""\)"$/);
});

test('the HTML file escapes what the agent wrote and says the trades were simulated', () => {
  const html = reportHtml(report);
  assert.match(html, /<title>London breakout &lt;of&gt; the Asian range - run report<\/title>/);
  assert.match(html, /simulated trades/);
  assert.doesNotMatch(html, /<of>/);
});
