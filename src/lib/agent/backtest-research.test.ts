import assert from 'node:assert/strict';
import test from 'node:test';
import { researchStats, systemQuality, type ResearchTrade } from './backtest-research';

const monday9 = Date.UTC(2026, 10, 23, 9);
const trade = (r: number, day = 0, side: 'buy' | 'sell' = 'buy'): ResearchTrade => ({ r, side, openTime: monday9 + day * 86_400_000, closeTime: monday9 + day * 86_400_000 + 2 * 3_600_000 });

test('statistics are in R: expectancy, win rate, profit factor and drawdown', () => {
  const stats = researchStats([trade(2), trade(-1), trade(-1), trade(3), trade(-1)]);
  assert.deepEqual([stats.count, stats.totalR, stats.averageR, stats.winRate, stats.profitFactor, stats.maxDrawdownR], [5, 2, 0.4, 40, 1.67, 2]);
  assert.deepEqual([stats.averageWinR, stats.averageLossR, stats.medianR], [2.5, -1, -1]);
  assert.deepEqual([stats.longestWinningStreak, stats.longestLosingStreak, stats.averageHoldHours], [1, 2, 2]);
});

test('trades are grouped by side, weekday, hour and half', () => {
  const stats = researchStats([trade(1, 0), trade(-1, 1, 'sell'), trade(2, 0), trade(-1, 4, 'sell')]);
  assert.deepEqual(stats.long, { count: 2, winRate: 100, averageR: 1.5 });
  assert.deepEqual(stats.short, { count: 2, winRate: 0, averageR: -1 });
  assert.deepEqual(stats.byWeekday.Mon, { count: 2, winRate: 100, averageR: 1.5 });
  assert.deepEqual(Object.keys(stats.byWeekday), ['Mon', 'Tue', 'Fri'], 'in week order, empty days left out');
  assert.deepEqual(stats.byHour['09:00'].count, 4);
  assert.deepEqual([stats.firstHalf.averageR, stats.secondHalf.averageR], [0, 0.5]);
});

test('R lands in its bucket', () => {
  const { rDistribution } = researchStats([trade(-2.5), trade(-1), trade(-0.2), trade(0), trade(1.5), trade(2), trade(4)]);
  assert.deepEqual(rDistribution, { 'below -2R': 1, '-2R to -1R': 0, '-1R to 0': 2, '0 to 1R': 1, '1R to 2R': 1, '2R to 3R': 1, '3R and above': 1 });
});

test('SQN is mean over spread, scaled by the square root of the count, capped at 100 trades', () => {
  assert.equal(systemQuality([1]), null);
  assert.equal(systemQuality([1, 1]), null, 'no spread');
  assert.equal(systemQuality([2, -1, 2, -1]), 0.58);
  const many = Array.from({ length: 400 }, (_, index) => (index % 2 ? 2 : -1));
  assert.equal(systemQuality(many), Number((10 * 0.5 / Math.sqrt(many.reduce((total, r) => total + (r - 0.5) ** 2, 0) / 399)).toFixed(2)));
});

test('no trades gives empty statistics, not errors', () => {
  const stats = researchStats([]);
  assert.deepEqual([stats.count, stats.averageR, stats.winRate, stats.profitFactor, stats.sqn, stats.maxDrawdownR], [0, null, null, null, null, 0]);
});
