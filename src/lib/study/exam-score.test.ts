import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExamBookTrade, ExamDay, ExamLog } from '../../../shared/study';
import { summarizeExam } from './exam-score';

const decision = (tradeR: number | null = null) => ({ step: 'londonOpen' as const, odds: { up: 0.4, flat: 0.3, down: 0.3 }, plan: '', take: [], trade: null, madeAt: 0, outcome: 'up' as const, move: 0.5, brier: 0.5, baseBrier: 0.6, tradeR });
const day = (bookTrades: readonly ExamBookTrade[], tradeR: number | null = null): ExamDay => ({ day: 1, step: 'close', prices: {}, decisions: [decision(tradeR)], bookTrades, startedAt: 0, endedAt: 1 });
const log = (days: readonly ExamDay[]): ExamLog => ({ server: 'S', symbol: 'EURUSD', timeframe: 'M5', examFrom: 0, bookUpdatedAt: 0, mechanical: ['A'], peers: [], baseRates: { londonOpen: { up: 0.3, flat: 0.4, down: 0.3 }, newYorkOpen: { up: 0.3, flat: 0.4, down: 0.3 } }, plan: Array.from({ length: 120 }, () => 1), days, createdAt: 0, updatedAt: 0 });
const trade = (r: number, isTaken: boolean): ExamBookTrade => ({ setup: 'A', decision: 'londonOpen', r, isTaken });

test('discretion earns its place only when its passes beat the book and the control', () => {
  const smart = Array.from({ length: 30 }, (_, index) => day([trade(index % 2 ? 1.2 : -1, index % 2 === 1)]));
  const summary = summarizeExam(log(smart));
  assert.equal(summary.verdict, 'discretion');
  assert.equal(summary.passRate, 0.5);
  assert.ok(summary.difference.value === 15 && summary.difference.low! > 0);
  assert.ok(summary.controlP! < 0.01, `${summary.controlP}`);
  assert.ok(Math.abs(summary.skill! - (1 - 0.5 / 0.6)) < 1e-9);
  const takesAll = summarizeExam(log(Array.from({ length: 30 }, (_, index) => day([trade(index % 3 ? 1 : -0.5, true)]))));
  assert.equal(takesAll.controlP, 1, 'passing nothing is no better than chance');
  assert.equal(takesAll.verdict, 'book');
  assert.equal(summarizeExam(log(smart.slice(0, 10))).verdict, 'waiting');
});

test('with no mechanical book, the agent\'s own trades must make money beyond noise', () => {
  const winning = summarizeExam(log(Array.from({ length: 25 }, (_, index) => day([], index % 4 ? 1 : -1))));
  assert.equal(winning.mechanical.trades, 0);
  assert.equal(winning.offBook.trades, 25);
  assert.equal(winning.verdict, 'discretion');
  const losing = summarizeExam(log(Array.from({ length: 25 }, (_, index) => day([], index % 2 ? 1 : -1.2))));
  assert.equal(losing.verdict, 'neither');
});
