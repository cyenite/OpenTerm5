import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { ScreenLog, StudyBook } from '../shared/study';
import { StudyStore } from './study-store';

async function withStore(use: (store: () => StudyStore, server: { name: string }, dir: string) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'study-store-'));
  const server = { name: 'Demo-Server' };
  try {
    await use(() => new StudyStore({ dir, server: async () => server.name }), server, dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

const book = (patch: Partial<StudyBook> = {}): StudyBook => ({ server: 'Demo-Server', symbol: 'EURUSD', timeframe: 'M5', createdAt: 1, updatedAt: 2, notes: [], setups: [], exams: [], isWatched: false, version: 1, ...patch });

test('the ledger keeps one entry per question and survives a new store', async () => {
  await withStore(async (open) => {
    const store = open();
    await store.handle('study.record', { entries: [{ market: 'S|EURUSD', question: 'a', then: 0.01, trade: null }, { market: 'S|EURUSD', question: 'b', then: 0.5, trade: 0.2 }] });
    assert.equal(await store.handle('study.record', { entries: [{ market: 'S|EURUSD', question: 'a', then: 0.02, trade: null }, { market: 'S|GBPUSD', question: 'a', then: 2, trade: 'x' }] }), 3);
    const entries = await open().handle('study.ledger', {}) as { question: string; then: number | null; trade: number | null }[];
    assert.equal(entries.length, 3);
    assert.equal(entries.find((entry) => entry.question === 'a' && entry.then !== null && entry.then < 0.1)?.then, 0.02);
    assert.deepEqual(entries.find((entry) => entry.then === null && entry.trade === null)?.question, 'a', 'p-values outside 0 to 1 are kept as unknown');
  });
});

test('books are saved per symbol and timeframe, listed newest first and counted', async () => {
  await withStore(async (open) => {
    const store = open();
    assert.equal(await store.handle('study.book', { symbol: 'EURUSD', timeframe: 'M5' }), null);
    const evidence = { metric: 'rate', days: 300, events: 100, tests: 5, value: 0.7, low: 0.6, high: 0.8, p: 0.001, q: 0.01, agreeing: 3, periods: 3, measuredAt: 3, text: 'measured' } as const;
    const setup = { name: 'Sweep', description: 'd', when: 'w', then: 't', side: null, stop: null, target: null, cost: 0, holdDays: 0, state: 'candidate', retiredBecause: null, addedAt: 3, updatedAt: 3, evidence, modifiers: [] } as const;
    await store.handle('study.saveBook', { book: book({ updatedAt: 5, setups: [setup, { ...setup, name: 'Weak', evidence: { ...evidence, q: 0.4 } }, { ...setup, name: 'Old', state: 'retired' }] }) });
    await store.handle('study.saveBook', { book: book({ symbol: 'GBPUSD', updatedAt: 9 }) });
    const listed = await store.handle('study.markets', {}) as { symbol: string; setups: number; discoveries: number }[];
    assert.deepEqual(listed.map((item) => [item.symbol, item.setups, item.discoveries]), [['GBPUSD', 0, 0], ['EURUSD', 2, 1]]);
    assert.equal(((await open().handle('study.book', { symbol: 'EURUSD', timeframe: 'M5' })) as StudyBook).setups.length, 3);
  });
});

test('a book for another server or not a book at all is refused', async () => {
  await withStore(async (open, server) => {
    const store = open();
    await assert.rejects(store.handle('study.saveBook', { book: book({ server: 'Live-Server' }) }), /belongs to Live-Server/);
    await assert.rejects(store.handle('study.saveScreen', { log: { symbol: 'EURUSD' } }), /not a screen time log/);
    await assert.rejects(store.handle('study.saveBook', { book: { symbol: 'EURUSD' } }), /not a study book/);
    await store.handle('study.saveBook', { book: book() });
    server.name = 'Other-Server';
    assert.equal(await store.handle('study.book', { symbol: 'EURUSD', timeframe: 'M5' }), null, 'each server keeps its own books');
  });
});

test('screen logs are kept beside books and the market list merges the two', async () => {
  await withStore(async (open) => {
    const store = open();
    const forecast = { step: 'londonOpen', odds: { up: 0.5, flat: 0.3, down: 0.2 }, plan: 'p', madeAt: 4, outcome: 'up', move: 0.6, brier: 0.38, baseBrier: 0.62 } as const;
    const days = [{ day: 20000, isNamed: false, step: 'close', forecasts: [forecast], tell: 't', startedAt: 4, endedAt: 5 }, { day: 20010, isNamed: true, step: 'londonOpen', forecasts: [], tell: null, startedAt: 6, endedAt: null }] as const;
    const log: ScreenLog = { server: 'Demo-Server', symbol: 'EURUSD', timeframe: 'M5', examFrom: 20100, peers: [{ symbol: 'GBPUSD', correlation: 0.8 }], baseRates: { londonOpen: { up: 0.35, flat: 0.3, down: 0.35 }, newYorkOpen: { up: 0.3, flat: 0.4, down: 0.3 } }, plan: [{ day: 20000, isNamed: false }, { day: 20010, isNamed: true }, { day: 20020, isNamed: false }], days, createdAt: 1, updatedAt: 7 };
    await store.handle('study.saveScreen', { log });
    await store.handle('study.saveScreen', { log: { ...log, symbol: 'AUDUSD', updatedAt: 3 } });
    await store.handle('study.saveBook', { book: book({ updatedAt: 9 }) });
    assert.deepEqual(await open().handle('study.screen', { symbol: 'EURUSD', timeframe: 'M5' }), log);
    const listed = await store.handle('study.markets', {}) as { symbol: string; updatedAt: number; studied: number; planned: number }[];
    assert.deepEqual(listed.map((item) => [item.symbol, item.updatedAt, item.studied, item.planned]), [['EURUSD', 9, 1, 3], ['AUDUSD', 3, 1, 3]]);
    await assert.rejects(store.handle('study.saveScreen', { log: { ...log, server: 'Live-Server' } }), /belongs to Live-Server/);
  });
});

test('a market\'s exam window is locked once, by the first proposal, and never moves', async () => {
  await withStore(async (open) => {
    const store = open();
    assert.equal(await store.handle('study.exam', { symbol: 'EURUSD' }), null, 'reading does not lock');
    const [first, second] = await Promise.all([store.handle('study.exam', { symbol: 'EURUSD', examFrom: 20400 }), store.handle('study.exam', { symbol: 'EURUSD', examFrom: 20500 })]) as { examFrom: number }[];
    assert.equal(first.examFrom, 20400);
    assert.equal(second.examFrom, 20400, 'the second proposal finds the first lock');
    assert.equal(((await open().handle('study.exam', { symbol: 'EURUSD', examFrom: 20600 })) as { examFrom: number }).examFrom, 20400);
    assert.equal(((await store.handle('study.exam', { symbol: 'GBPUSD', examFrom: 20450 })) as { examFrom: number }).examFrom, 20450);
    await assert.rejects(store.handle('study.exam', { symbol: 'AUDUSD', examFrom: 1.5 }), /trading day number/);
  });
});

test('a re-study keeps the old version, retires what drifted and rolls the exam window forward only', async () => {
  await withStore(async (open, _server, dir) => {
    const store = open();
    const evidence = { metric: 'rate', days: 300, events: 100, tests: 5, value: 0.7, low: 0.6, high: 0.8, p: 0.001, q: 0.01, agreeing: 3, periods: 3, measuredAt: 3, text: 'measured' } as const;
    const setup = { name: 'Sweep', description: 'd', when: 'w', then: 't', side: null, stop: null, target: null, cost: 0, holdDays: 0, state: 'candidate', retiredBecause: null, addedAt: 3, updatedAt: 3, evidence, modifiers: [] } as const;
    const exam = { ranAt: 1, examFrom: 20400, firstDay: null, lastDay: null, bookUpdatedAt: 2, setups: [], portfolio: null };
    await store.handle('study.saveBook', { book: book({ setups: [setup, { ...setup, name: 'Break' }], exams: [exam] }) });
    await store.handle('study.exam', { symbol: 'EURUSD', examFrom: 20400 });
    const next = await store.handle('study.restudy', { symbol: 'EURUSD', timeframe: 'M5', examFrom: 20430, retire: [{ name: 'Sweep', reason: 'drifted toward no edge in live use' }] }) as StudyBook;
    assert.equal(next.version, 2);
    assert.deepEqual(next.setups.map((item) => [item.name, item.state, item.retiredBecause]), [['Sweep', 'retired', 'drifted toward no edge in live use'], ['Break', 'candidate', null]]);
    assert.deepEqual(next.exams, [], 'the exams were of the old version');
    const kept = JSON.parse(await fs.readFile(path.join(dir, 'Demo-Server', 'books', 'EURUSD-M5.v1.json'), 'utf8')) as StudyBook;
    assert.deepEqual([kept.version, kept.exams.length, kept.setups[0].state], [1, 1, 'candidate']);
    assert.equal(((await store.handle('study.exam', { symbol: 'EURUSD' })) as { examFrom: number }).examFrom, 20430);
    await store.handle('study.restudy', { symbol: 'EURUSD', timeframe: 'M5', examFrom: 20410, retire: [] });
    assert.equal(((await store.handle('study.exam', { symbol: 'EURUSD' })) as { examFrom: number }).examFrom, 20430, 'never backward');
  });
});
