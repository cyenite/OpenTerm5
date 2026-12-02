import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approve, editRule, openPoints, parseSetup, parseStrategy, periodLabel, setupEstimate, strategyText, StrategyError, tradingDays } from './strategy-model';

const saved = {
  name: 'London breakout',
  source: 'https://example.com/london',
  parts: [
    { part: 'stop', rule: 'The middle of the Asian range.' },
    { part: 'trigger', rule: 'An M15 close beyond the Asian range.', when: 'close > asia.high' },
    { part: 'bias', rule: 'Not stated.', question: 'Both directions, or only with the H4 trend?' },
  ],
};

test('a saved strategy lists its rules in the card\'s order, with its open points', () => {
  const card = parseStrategy(saved, 1);
  assert.deepEqual(card.rules.map((rule) => rule.part), ['bias', 'trigger', 'stop']);
  assert.equal(card.rules[1].when, 'close > asia.high');
  assert.equal(openPoints(card).length, 1);
  assert.equal(card.isApproved, false);
  assert.throws(() => parseStrategy({ name: 'X', parts: [{ part: 'vibes', rule: 'y' }] }, 1), /must be one of markets, timeframes/);
  assert.throws(() => parseStrategy({ name: 'X', parts: [] }, 1), StrategyError);
});

test('rules are approved only once every point is settled, and an edit by the user settles one', () => {
  const card = parseStrategy(saved, 1);
  assert.throws(() => approve(card), /open point/);
  const edited = editRule(card, 0, 'Only with the H4 trend.');
  assert.equal(openPoints(edited).length, 0);
  const approved = approve(edited);
  assert.equal(approved.isApproved, true);
  assert.equal(editRule(approved, 2, 'Below the Asian low.').isApproved, false, 'changing approved rules needs approval again');
  assert.match(strategyText(approved), /^London breakout \(from https:\/\/example\.com\/london\)\n- Bias: Only with the H4 trend\. \(written by the user\)\n- Trigger: An M15 close beyond the Asian range\. \[close > asia\.high\]/);
});

test('a run setup takes the chart\'s market and timeframe unless it names others, within sane bounds', () => {
  const setup = parseSetup({ from: '2025-12-08', to: '2025-12-12', context: ['H1', 'H4', 'M15', 'bad'], budget: 5000 }, { symbol: 'EURUSD', timeframe: 'M15' });
  assert.equal(setup.symbol, 'EURUSD');
  assert.equal(setup.focus, 'M15');
  assert.deepEqual(setup.context, ['H1', 'H4'], 'the focus is not also context, and unknown timeframes are dropped');
  assert.equal(setup.budget, 1000);
  assert.equal(setup.riskPercent, 0.5);
  assert.equal(setup.to, Date.UTC(2025, 11, 13), 'a last day without a time runs to its end');
  assert.equal(periodLabel(setup), '2025-12-08 to 2025-12-12');
  assert.equal(parseSetup({ from: '2025-12-08', to: '2025-12-12 18:00' }, { symbol: 'EURUSD', timeframe: 'M15' }).to, Date.UTC(2025, 11, 12, 18), 'a time given is kept');
  assert.throws(() => parseSetup({ from: '2025-12-12', to: '2025-12-08' }, { symbol: 'EURUSD', timeframe: 'M15' }), /after from/);
  assert.throws(() => parseSetup({ from: '2025-12-08', to: '2025-12-12', focus: 'M7' }, { symbol: 'EURUSD', timeframe: 'M15' }), /not a timeframe/);
});

test('the estimate counts trading days, wakes at the measured cost, and the time to play it', () => {
  assert.equal(tradingDays(Date.UTC(2025, 11, 8), Date.UTC(2025, 11, 14)), 5, 'Monday to Sunday holds five trading days');
  const setup = parseSetup({ from: '2025-12-08', to: '2025-12-12', wakesPerDay: 2 }, { symbol: 'EURUSD', timeframe: 'M15' });
  const estimate = setupEstimate(setup, 0.1);
  assert.equal(estimate.tradingDays, 5);
  assert.equal(estimate.wakes, 10);
  assert.ok(Math.abs(estimate.cost - 1) < 1e-9);
  assert.equal(estimate.minutes, Math.ceil((5 * 96 / 6 + 10 * 20) / 60));
});
