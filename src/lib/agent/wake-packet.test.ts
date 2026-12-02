import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Book } from '../backtest/model';
import type { Watch } from '../watch/watch-model';
import { wakePacket } from './wake-packet';

const DAY = 86_400_000;
const START = Date.UTC(2025, 11, 1, 8);

const book = { time: START, balance: 10_049.5, nextTicket: 3, peakEquity: 10_060, maxDrawdown: 10, maxDrawdownPercent: 0.4, deals: [], curve: [], journal: [], orders: [], positions: [{ side: 'buy', symbol: 'EURUSD', comment: '', sl: 1.1595, tp: 1.1622, time: START, ticket: 2, volume: 0.33, priceOpen: 1.16071, commission: 0, initialRisk: 40, initialVolume: 0.33, bestPrice: 1.161, worstPrice: 1.1602, rule: null }], trades: [{ side: 'buy', reason: 'tp', symbol: 'EURUSD', comment: '', mae: 0, mfe: 50, profit: 49.5, ticket: 1, volume: 0.33, openTime: START, closeTime: START + 1, priceOpen: 1.16, commission: 0, priceClose: 1.1615, initialRisk: 49.5 }] } as unknown as Book;
const watch: Watch = { id: 'W2', on: 'M5', name: 'NY open', note: 'n', when: 'nyTime == 09:30', expires: '1d', createdAt: START, isRepeating: false };

test('a wake message says what fired, where the run stands and the agent\'s own notes', () => {
  const text = wakePacket({
    number: 4,
    time: START + DAY + 2 * 3_600_000,
    startedAt: START,
    until: START + 30 * DAY,
    fired: [{ id: 'W1', name: 'Pullback into Z1', when: 'touches(Z1.bottom, Z1.top)', note: 'Judge the M5 reaction.', time: START + DAY + 2 * 3_600_000, values: { 'Z1.bottom': 1.15951, flat: 1 } }],
    expired: ['W3 "Old" (2d)'],
    events: ['A new trading day began (17:00 New York).'],
    book,
    closed: [{ side: 'sell', reason: 'sl', symbol: 'EURUSD', comment: '', mae: 0, mfe: 0, profit: -50, ticket: 3, volume: 0.65, openTime: START, closeTime: START + 1, priceOpen: 1.16023, commission: 0, priceClose: 1.161, initialRisk: 50 }] as never,
    watches: [watch],
    levels: [{ name: 'asia.high', price: 1.16123 }, { name: 'asia.low', price: 1.15876 }],
    memory: 'Bias long above 1.1590.',
    digits: 5,
    currency: 'USD',
    format: (time) => new Date(time).toISOString().slice(0, 16).replace('T', ' '),
  });
  const lines = text.split('\n');
  assert.equal(lines[0], '[Wake 4 · 2025-12-02 10:00 · day 2 of 30]');
  assert.equal(lines[1], 'W1 "Pullback into Z1" fired at 2025-12-02 10:00: touches(Z1.bottom, Z1.top) (Z1.bottom 1.15951, flat 1).');
  assert.equal(lines[2], 'Your note: Judge the M5 reaction.');
  assert.ok(lines.includes('Ended: W3 "Old" (2d).'));
  assert.ok(lines.includes('A new trading day began (17:00 New York).'));
  assert.ok(lines.includes('Closed since you last looked: #3 sell 0.65 at 1.16100 (sl), -1.00R.'));
  assert.match(text, /Account: balance 10049\.50 USD; open #2 buy 0\.33 from 1\.16071, stop 1\.15950, target 1\.16220\./);
  assert.match(text, /Results so far: 1 trades, 1 won, \+1\.00R, worst drawdown 0\.4%\./);
  assert.match(text, /Watching: W2 "NY open" \(nyTime == 09:30 on M5, until 1d\)\./);
  assert.ok(lines.includes('Levels now: asia.high 1.16123, asia.low 1.15876.'), 'the exact levels, so drawings match what the watches test');
  assert.match(text, /Your run notes: Bias long above 1\.1590\./);
});
