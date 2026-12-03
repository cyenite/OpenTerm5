import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { ArchiveStatus } from '../shared/bar-archive';
import type { Bar } from '../shared/protocol';
import { BarArchive, PAGE_BARS, type BarArchiveDeps } from './bar-archive';
import { barAt, barCount, decodeBars } from './bar-archive-model';

const DAY = 86400;
const START = Date.UTC(2025, 0, 6) / 1000;

// M5 bars on weekdays only, in a broker clock that opens the week at Monday 00:00 (New York + 7).
function weekdayBars(from: number, days: number): Bar[] {
  const bars: Bar[] = [];
  for (let time = from; time < from + days * DAY; time += 300) {
    const day = new Date(time * 1000).getUTCDay();
    if (day !== 0 && day !== 6) bars.push({ time, open: 1.1, high: 1.2, low: 1, close: 1.15, volume: 10 });
  }
  return bars;
}

interface Broker {
  bars: Bar[];
  mode: string;
  server: string;
  isFailing: boolean;
  readonly calls: { to?: number; count: number; timeframe: string }[];
  onRates?: () => void;
}

function fixture(bars: Bar[]) {
  const sent: ArchiveStatus[] = [];
  const journal: string[] = [];
  const clock = { now: Date.now() };
  const broker: Broker = { bars, mode: 'mt5-web', server: 'Demo-Server', isFailing: false, calls: [] };
  const request = (async (method: string, params: { symbol: string; count: number; to?: number; timeframe: string }) => {
    if (method === 'terminal.status') return { mode: broker.mode, isConnected: true };
    if (method === 'account.info') return { server: broker.server };
    if (params.symbol !== 'EURUSD') throw new Error(`Broker does not provide ${params.symbol}`);
    if (broker.isFailing) throw new Error('Broker offline');
    broker.calls.push({ count: params.count, timeframe: params.timeframe, ...(params.to === undefined ? {} : { to: params.to }) });
    broker.onRates?.();
    const before = broker.bars.filter((bar) => params.to === undefined || bar.time < params.to);
    return before.slice(-params.count);
  }) as BarArchiveDeps['request'];
  return { sent, clock, broker, journal, request };
}

async function withArchive(bars: Bar[], use: (archive: BarArchive, context: ReturnType<typeof fixture> & { dir: string }) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bar-archive-'));
  const context = { ...fixture(bars), dir };
  const archive = new BarArchive({ dir, now: () => context.clock.now, request: context.request, send: (status) => context.sent.push(status), journal: (message) => context.journal.push(message), delay: async () => undefined });
  try {
    await use(archive, context);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function settled(archive: BarArchive): Promise<ArchiveStatus> {
  for (;;) {
    const status = await archive.status();
    if (status.job?.state !== 'running') return status;
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function storedTimes(dir: string): Promise<number[]> {
  const rows = decodeBars(await fs.readFile(path.join(dir, 'Demo-Server', 'EURUSD', 'M5.bin')));
  return Array.from({ length: barCount(rows) }, (_, index) => barAt(rows, index).time);
}

test('a download walks back to the start of the broker history and stores every settled bar once', async () => {
  const bars = weekdayBars(START, 60);
  await withArchive(bars, async (archive, { broker, dir, journal, sent }) => {
    const started = await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    assert.equal(started.job?.state, 'running');
    const status = await settled(archive);
    assert.equal(status.job?.state, 'finished');
    assert.equal(status.job?.done, 1);
    assert.deepEqual(await storedTimes(dir), bars.slice(0, -1).map((bar) => bar.time), 'the forming last bar is left for the next download');
    const [series] = status.series;
    assert.equal(series.bars, bars.length - 1);
    assert.equal(series.firstTime, START);
    assert.equal(series.hasReachedStart, true);
    assert.deepEqual(series.gaps, []);
    assert.equal(broker.calls.length, Math.ceil(bars.length / PAGE_BARS));
    assert.ok(broker.calls.every((call) => call.count === PAGE_BARS));
    assert.ok(sent.at(-1)?.job?.state === 'finished');
    assert.match(journal.at(-1)!, /finished: 1 series from Demo-Server/);
  });
});

test('a later download fetches only the newer bars and keeps the stored ones', async () => {
  const bars = weekdayBars(START, 60);
  await withArchive(bars, async (archive, { broker, dir }) => {
    await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    await settled(archive);
    broker.calls.length = 0;
    broker.bars = weekdayBars(START, 63);
    await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    const status = await settled(archive);
    assert.equal(broker.calls.length, 1);
    assert.deepEqual(await storedTimes(dir), broker.bars.slice(0, -1).map((bar) => bar.time));
    assert.equal(status.series[0].bars, broker.bars.length - 1);
  });
});

test('a download stops at its start and a later one with an earlier start continues from the oldest stored bar', async () => {
  const bars = weekdayBars(START, 60);
  const recent = bars.at(-1)!.time - 10 * DAY;
  await withArchive(bars, async (archive, { broker, dir }) => {
    await archive.download({ symbols: ['EURUSD'], from: recent });
    const first = await settled(archive);
    assert.equal(first.series[0].hasReachedStart, false);
    const oldest = (await storedTimes(dir))[0];
    assert.ok(oldest <= recent && oldest > START);
    broker.calls.length = 0;
    await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    await settled(archive);
    assert.ok(broker.calls.some((call) => call.to === oldest));
    assert.equal((await storedTimes(dir))[0], START);
  });
});

test('cancelling keeps what was fetched', async () => {
  const bars = weekdayBars(START, 60);
  await withArchive(bars, async (archive, { broker, dir }) => {
    broker.onRates = () => { if (broker.calls.length === 2) archive.cancel(); };
    await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    const status = await settled(archive);
    assert.equal(status.job?.state, 'cancelled');
    assert.equal(status.job?.done, 0);
    assert.equal((await storedTimes(dir)).length, 2 * PAGE_BARS - 1);
    assert.equal(archive.cancel(), false);
  });
});

test('an account change stops the download and keeps what was fetched', async () => {
  const bars = weekdayBars(START, 60);
  await withArchive(bars, async (archive, { broker, dir }) => {
    broker.onRates = () => { if (broker.calls.length === 1) broker.server = 'Other-Server'; };
    await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    broker.server = 'Demo-Server';
    const status = await settled(archive);
    assert.equal(status.job?.state, 'failed');
    assert.match(status.job?.error ?? '', /^EURUSD M5: The account changed/);
    assert.equal((await storedTimes(dir)).length, PAGE_BARS - 1);
  });
});

test('the probe finds the first bar to within a day without downloading', async () => {
  const bars = weekdayBars(START, 400);
  await withArchive(bars, async (archive, { broker }) => {
    const probe = await archive.probe('EURUSD', 'M5');
    assert.equal(probe.latest, bars.at(-1)!.time);
    assert.ok(probe.earliest !== null && probe.earliest >= START && probe.earliest - START <= DAY);
    assert.equal(probe.isOlderThanSearched, false);
    assert.equal(probe.requests, broker.calls.length);
    assert.ok(broker.calls.every((call) => call.count === 1));
  });
});

test('a cTrader account archives under its own server, like an MT5 one', async () => {
  await withArchive(weekdayBars(START, 30), async (archive, { broker, dir }) => {
    broker.mode = 'ctrader';
    broker.server = 'IC Markets cTrader Demo';
    await archive.download({ symbols: ['EURUSD'], from: START });
    await settled(archive);
    const status = await archive.status();
    assert.equal(status.server, 'IC Markets cTrader Demo');
    assert.deepEqual(status.series.map((item) => [item.symbol, item.timeframe, item.bars]), [['EURUSD', 'M5', weekdayBars(START, 30).length - 1]]);
    const rows = await archive.rows('EURUSD', 'M5');
    assert.equal(rows.server, 'IC Markets cTrader Demo');
    await fs.access(path.join(dir, 'IC%20Markets%20cTrader%20Demo', 'EURUSD', 'M5.bin'));
  });
});

test('downloads are refused for exchange accounts, bad requests and while one runs', async () => {
  await withArchive(weekdayBars(START, 60), async (archive, { broker }) => {
    await assert.rejects(archive.handle('archive.download', { symbols: [] }), /between 1 and 100 symbols/);
    await assert.rejects(archive.handle('archive.download', { symbols: ['EURUSD'], timeframes: ['M2'] }), /Timeframes must be some of/);
    await assert.rejects(archive.handle('archive.probe', { symbol: 'EURUSD', timeframe: 'W1' }), /Probe one symbol/);
    broker.mode = 'bybit';
    await assert.rejects(archive.download({ symbols: ['EURUSD'] }), /MetaTrader 5/);
    assert.equal((await archive.status()).server, null);
    broker.mode = 'mt5-web';
    await archive.download({ symbols: ['EURUSD'] });
    await assert.rejects(archive.download({ symbols: ['EURUSD'] }), /already running/);
    await settled(archive);
  });
});

test('a symbol the broker lacks is listed and the others still download', async () => {
  await withArchive(weekdayBars(START, 60), async (archive, { journal }) => {
    await archive.download({ symbols: ['EURUSD', 'NAS100'], from: START - 365 * DAY });
    const status = await settled(archive);
    assert.equal(status.job?.state, 'finished');
    assert.equal(status.job?.done, 1);
    assert.deepEqual(status.job?.failures, ['NAS100 M5: Broker does not provide NAS100']);
    assert.deepEqual(status.series.map((item) => item.symbol), ['EURUSD']);
    assert.match(journal.at(-1)!, /1 failed: NAS100 M5/);
  });
});

test('a top-up brings every series older than a day up to date, the shortest period first', async () => {
  await withArchive(weekdayBars(START, 60), async (archive, { broker, clock, dir, journal }) => {
    await archive.download({ symbols: ['EURUSD'], timeframes: ['M5', 'M1'], from: START - 365 * DAY });
    await settled(archive);
    assert.equal(await archive.topUp(), false, 'nothing is due straight after a download');
    broker.calls.length = 0;
    broker.bars = weekdayBars(START, 63);
    clock.now += 25 * 3600 * 1000;
    assert.equal(await archive.topUp(), true);
    const status = await settled(archive);
    assert.equal(status.job?.isTopUp, true);
    assert.equal(status.job?.done, 2);
    assert.deepEqual(broker.calls.map((call) => call.timeframe), ['M1', 'M5']);
    assert.ok(broker.calls.every((call) => call.to === undefined), 'only newer bars are fetched');
    assert.deepEqual(await storedTimes(dir), broker.bars.slice(0, -1).map((bar) => bar.time));
    assert.match(journal.at(-1)!, /^Archive top-up finished: 2 series/);
  });
});

test('a failed top-up waits six hours before it tries again', async () => {
  await withArchive(weekdayBars(START, 60), async (archive, { broker, clock }) => {
    await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    await settled(archive);
    broker.isFailing = true;
    clock.now += 25 * 3600 * 1000;
    assert.equal(await archive.topUp(), true);
    const failed = await settled(archive);
    assert.equal(failed.job?.state, 'finished');
    assert.deepEqual(failed.job?.failures, ['EURUSD M5: Broker offline']);
    clock.now += 3600 * 1000;
    assert.equal(await archive.topUp(), false);
    broker.isFailing = false;
    clock.now += 6 * 3600 * 1000;
    assert.equal(await archive.topUp(), true);
    assert.deepEqual((await settled(archive)).job?.failures, []);
  });
});


test('a top-up that fails half way keeps none of its newer pages, so it leaves no hole', async () => {
  await withArchive(weekdayBars(START, 60), async (archive, { broker, clock, dir }) => {
    await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    await settled(archive);
    const before = await storedTimes(dir);
    broker.bars = weekdayBars(START, 90);
    broker.onRates = () => { broker.isFailing = true; };
    clock.now += 25 * 3600 * 1000;
    assert.equal(await archive.topUp(), true);
    assert.deepEqual((await settled(archive)).job?.failures, ['EURUSD M5: Broker offline']);
    assert.deepEqual(await storedTimes(dir), before);
    broker.isFailing = false;
    broker.onRates = undefined;
    clock.now += 7 * 3600 * 1000;
    assert.equal(await archive.topUp(), true, 'the series is still due, since nothing was saved');
    await settled(archive);
    assert.deepEqual(await storedTimes(dir), broker.bars.slice(0, -1).map((bar) => bar.time));
  });
});

test('archived rows are served with their series, and a series not archived is refused', async () => {
  await withArchive(weekdayBars(START, 60), async (archive) => {
    await assert.rejects(archive.handle('archive.rows', { symbol: 'EURUSD', timeframe: 'M5' }), /not archived for Demo-Server/);
    await archive.download({ symbols: ['EURUSD'], from: START - 365 * DAY });
    await settled(archive);
    const served = await archive.handle('archive.rows', { symbol: 'EURUSD', timeframe: 'M5' }) as { server: string; series: { bars: number }; rows: Float64Array };
    assert.equal(served.server, 'Demo-Server');
    assert.equal(barCount(served.rows), served.series.bars);
    assert.equal(barAt(served.rows, 0).time, START);
  });
});

test('series written by an older version are read with only the fields this one knows', async () => {
  await withArchive(weekdayBars(START, 60), async (archive, { dir }) => {
    const old = { symbol: 'EURUSD', timeframe: 'M5', bars: 3, updatedAt: 5, lastTime: 9, firstTime: 1, hasReachedStart: true, gaps: [{ from: 1, to: 2 }], offsets: [{ weekOpen: 1, offsetSeconds: 7200, isCertain: true }] };
    await fs.mkdir(path.join(dir, 'Demo-Server'), { recursive: true });
    await fs.writeFile(path.join(dir, 'Demo-Server', 'manifest.json'), JSON.stringify({ server: 'Demo-Server', series: [old, { symbol: 'BAD' }] }));
    const [series, ...rest] = (await archive.status()).series;
    assert.deepEqual(rest, []);
    assert.deepEqual(series, { symbol: 'EURUSD', timeframe: 'M5', bars: 3, updatedAt: 5, lastTime: 9, firstTime: 1, hasReachedStart: true, gaps: [{ to: 2, from: 1 }] });
  });
});


test('a live read adds the broker\'s newest closed bars to the archive and asks only for what is new after', async () => {
  const all = weekdayBars(START, 14);
  const stored = all.slice(0, all.length - 200);
  await withArchive(stored, async (archive, { broker, clock }) => {
    await archive.download({ symbols: ['EURUSD'], from: START - DAY });
    await settled(archive);
    broker.bars = all;
    clock.now = (all[all.length - 1].time + 300) * 1000;
    broker.calls.length = 0;
    const first = await archive.live('EURUSD', 'M5');
    assert.equal(barCount(first.rows), all.length - 1, 'the forming bar is left out');
    assert.equal(first.lastTime, all[all.length - 2].time);
    assert.ok(broker.calls[0].count >= 200 + 144 && broker.calls[0].count < 400, `${broker.calls[0].count}`);
    broker.bars = [...all, ...weekdayBars(all[all.length - 1].time + 300, 1).slice(0, 2)];
    clock.now += 600 * 1000;
    const second = await archive.live('EURUSD', 'M5');
    assert.equal(second.lastTime, broker.bars[broker.bars.length - 2].time);
    assert.ok(broker.calls[1].count < 160, `only the new bars and the overlap: ${broker.calls[1].count}`);
    assert.equal(barCount((await archive.rows('EURUSD', 'M5')).rows), stored.length - 1, 'the archive on disk is unchanged');
  });
});
