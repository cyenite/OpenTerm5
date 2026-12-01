import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StudyBook } from '../../../shared/study';
import { describeBook } from './book';

test('a book reads as its notes in order, then its setups with their measured evidence', () => {
  const evidence = { metric: 'rate', days: 333, events: 81, tests: 12, value: 0.7, low: 0.6, high: 0.79, p: 0.005, q: 0.025, agreeing: 3, periods: 3, measuredAt: Date.UTC(2026, 10, 30), text: 'x' } as const;
  const book: StudyBook = {
    server: 'Demo', symbol: 'EURUSD', timeframe: 'M5', createdAt: 0, updatedAt: Date.UTC(2026, 10, 30), exams: [], isWatched: false, version: 1,
    notes: [{ section: 'avoid', text: 'Fridays after a trend day.', updatedAt: 0 }, { section: 'summary', text: 'Mostly flat days.', updatedAt: 0 }],
    setups: [
      { name: 'Quiet sweep', description: 'After a flat day London takes the Asian low and keeps going.', when: 'phase == london and low < asia.low and prev.shape == 1', then: 'final.close < asia.low', side: null, stop: null, target: null, cost: 0, holdDays: 0, state: 'candidate', retiredBecause: null, addedAt: 0, updatedAt: 0, evidence, modifiers: [{ condition: 'h1.major.trend == down', note: 'helps', q: 0.4, text: '"h1.major.trend == down": no clear effect' }] },
      { name: 'Old idea', description: 'Stopped working.', when: 'nyTime == 08:00', then: null, side: 'short', stop: 'asia.high', target: '1R', state: 'retired', addedAt: 0, updatedAt: 0, evidence: { ...evidence, q: 0.6 }, modifiers: [] },
    ],
  };
  const lines = describeBook(book).split('\n');
  assert.equal(lines[0], 'Book of EURUSD M5 on Demo, version 1, updated 2026-11-30.');
  assert.equal(lines[1], 'Summary: Mostly flat days.', 'sections in reading order, whatever order they were written');
  assert.equal(lines[2], 'When not to trade: Fridays after a trend day.');
  assert.equal(lines[3], 'Candidate setups:');
  assert.match(lines[6], /measured 2026-11-30 over 333 days \(81 events\): q 0\.025, a discovery among 12 tests; 3 of 3 periods agree/);
  assert.match(lines[7], /modifier "h1\.major\.trend == down": no clear effect \(helps\)/);
  assert.equal(lines[8], 'Retired setups:');
  assert.match(lines[10], /short, stop "asia\.high", target "1R"/);
});
