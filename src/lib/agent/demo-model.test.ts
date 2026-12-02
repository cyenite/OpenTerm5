import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountProblem, defaultDemoLimits, isOverLoss, isWeekendClose, isWiderStop, levelProblem, newDemoDay, newYorkClock, normalizeLimits, openProblem } from './demo-model';

test('the clock reads New York, with the trading day starting at 17:00 the evening before', () => {
  const tuesdayMorning = newYorkClock(Date.parse('2025-12-16T08:15:00Z'));
  assert.deepEqual(tuesdayMorning, { day: '2025-12-16', weekday: 2, minutes: 3 * 60 + 15 });
  const mondayEvening = newYorkClock(Date.parse('2025-12-15T22:30:00Z'));
  assert.equal(mondayEvening.day, '2025-12-16', '17:30 New York on Monday is already Tuesday\'s trading day');
  assert.equal(isWeekendClose(newYorkClock(Date.parse('2025-12-19T21:50:00Z'))), true, 'Friday 16:50 New York');
});

test('limits are clamped to their ranges, whole where they count things', () => {
  assert.deepEqual(normalizeLimits({ riskPercent: 9, maxTrades: 2.6, maxOpen: 'x', dailyLossPercent: 0 }), { riskPercent: 2, maxTrades: 3, maxOpen: defaultDemoLimits.maxOpen, dailyLossPercent: 0.25 });
  assert.deepEqual(normalizeLimits(null), defaultDemoLimits);
});

test('only a demo account is traded, and only the one the run started on', () => {
  assert.equal(accountProblem({ tradeMode: 'demo', login: 7 }, 7), null);
  assert.match(accountProblem({ tradeMode: 'real', login: 7 }, null)!, /demo accounts only/);
  assert.match(accountProblem({ tradeMode: 'contest', login: 7 }, null)!, /demo accounts only/);
  assert.match(accountProblem({ tradeMode: 'demo', login: 8 }, 7)!, /another account/);
  assert.match(accountProblem(null, 7)!, /No account is signed in/);
});

test('a new trade is refused late on Friday, past the loss limit, the day\'s count or the open count', () => {
  const limits = normalizeLimits({ maxTrades: 2, maxOpen: 1, dailyLossPercent: 1 });
  const tuesday = newYorkClock(Date.parse('2025-12-16T09:00:00Z'));
  const day = { ...newDemoDay('2025-12-16'), startBalance: 10_000 };
  assert.equal(openProblem({ day, clock: tuesday, equity: 10_000, limits, openCount: 0 }), null);
  assert.match(openProblem({ day, clock: newYorkClock(Date.parse('2025-12-19T20:40:00Z')), equity: 10_000, limits, openCount: 0 })!, /Friday after 15:30/);
  assert.match(openProblem({ day, clock: newYorkClock(Date.parse('2025-12-20T12:00:00Z')), equity: 10_000, limits, openCount: 0 })!, /weekend/);
  assert.match(openProblem({ day, clock: tuesday, equity: 9_900, limits, openCount: 0 })!, /daily loss limit/);
  assert.equal(isOverLoss(day, 9_901, limits), false);
  assert.match(openProblem({ day: { ...day, trades: 2 }, clock: tuesday, equity: 10_000, limits, openCount: 0 })!, /2 trades have opened today/);
  assert.match(openProblem({ day, clock: tuesday, equity: 10_000, limits, openCount: 1 })!, /1 trade or order is open/);
});

test('stops and targets sit on their sides, and a stop never widens', () => {
  assert.equal(levelProblem(true, 1.1750, 1.1730, 1.1790), null);
  assert.match(levelProblem(true, 1.1750, 1.1760, null)!, /long stop goes below/);
  assert.match(levelProblem(false, 1.1750, 1.1760, 1.1770)!, /short target goes below/);
  assert.equal(isWiderStop(true, 1.1730, 1.1720), true);
  assert.equal(isWiderStop(true, 1.1730, 1.1750), false, 'up to break-even is fine');
  assert.equal(isWiderStop(false, 1.1770, 1.1780), true);
  assert.equal(isWiderStop(true, 0, 1.1700), false, 'no stop yet');
  assert.equal(isWiderStop(false, 1.1770, 0), true, 'taking a short\'s stop away widens it');
  assert.equal(isWiderStop(true, 1.1730, 0), true, 'taking a long\'s stop away widens it');
  assert.equal(isWiderStop(true, 1.1730, Number.NaN), true);
});
