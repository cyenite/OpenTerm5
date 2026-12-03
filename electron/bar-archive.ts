import { promises as fs } from 'node:fs';
import path from 'node:path';
import { archivePeriod, archiveTimeframes, type ArchiveDownload, type ArchiveJob, type ArchiveLive, type ArchiveProbe, type ArchiveRows, type ArchiveSeries, type ArchiveStatus, type ArchiveTimeframe } from '../shared/bar-archive';
import type { Bar, TerminalMethods } from '../shared/protocol';
import { BAR_FIELDS, barCount, decodeBars, encodeBars, findGaps, mergeBars, pathPart } from './bar-archive-model';
import { JsonStore } from './json-store';

export const PAGE_BARS = 5000;

const DAY = 86400;
const MAX_GAPS = 500;
const MAX_SYMBOLS = 100;
const RETRY_MS = 2000;
const NOTIFY_MS = 500;
const CHECKPOINT_PAGES = 10;
const DEFAULT_DAYS = 731;
const PROBE_PRECISION = DAY;
const PROBE_LIMIT = 20 * 365 * DAY;
const TOP_UP_AFTER_MS = DAY * 1000;
const TOP_UP_RETRY_MS = 6 * 3600 * 1000;
const TOP_UP_CHECK_MS = 3600 * 1000;
const TOP_UP_FIRST_MS = 2 * 60 * 1000;
// The most bars a live read asks for. It also asks again for this much before the last bar it has:
// bar times are the broker's clock, up to half a day either side of the UTC it is compared with.
const LIVE_BARS = 3000;
const LIVE_OVERLAP_SECONDS = 12 * 3600;

type ArchiveMethod = 'rates.get' | 'account.info' | 'terminal.status';

export interface BarArchiveDeps {
  readonly dir: string;
  readonly now?: () => number;
  readonly delay?: (ms: number) => Promise<void>;
  readonly send: (status: ArchiveStatus) => void;
  readonly journal: (message: string) => void;
  readonly request: <M extends ArchiveMethod>(method: M, params: TerminalMethods[M][0]) => Promise<TerminalMethods[M][1]>;
}

interface Manifest {
  readonly server: string;
  readonly series: readonly ArchiveSeries[];
}

interface SeriesTarget {
  readonly from: number;
  readonly server: string;
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
}

class AccountChanged extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isTimeframe = (value: unknown): value is ArchiveTimeframe => archiveTimeframes.includes(value as ArchiveTimeframe);
const seriesKey = (symbol: string, timeframe: string) => `${symbol}\n${timeframe}`;

const timeOrNull = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

// Entries are rebuilt from the fields this version knows, so a field an older version wrote does not
// ride along to the window.
function parseManifest(value: unknown, server: string): Manifest {
  const stored = isRecord(value) && Array.isArray(value.series) ? value.series : [];
  const series = stored.flatMap((item): ArchiveSeries[] => {
    if (!isRecord(item) || typeof item.symbol !== 'string' || !isTimeframe(item.timeframe) || !Number.isSafeInteger(item.bars)) return [];
    const gaps = Array.isArray(item.gaps) ? item.gaps.filter((gap) => isRecord(gap) && typeof gap.from === 'number' && typeof gap.to === 'number').map((gap) => ({ to: gap.to as number, from: gap.from as number })) : [];
    return [{
      symbol: item.symbol,
      timeframe: item.timeframe,
      bars: item.bars as number,
      updatedAt: timeOrNull(item.updatedAt) ?? 0,
      lastTime: timeOrNull(item.lastTime),
      firstTime: timeOrNull(item.firstTime),
      hasReachedStart: item.hasReachedStart === true,
      gaps,
    }];
  });
  return { server, series };
}

function parseDownload(value: unknown, now: number): { from: number; symbols: string[]; timeframes: ArchiveTimeframe[] } {
  if (!isRecord(value) || !Array.isArray(value.symbols)) throw new Error('Name the symbols to download');
  const symbols = [...new Set(value.symbols)];
  if (!symbols.length || symbols.length > MAX_SYMBOLS || symbols.some((symbol) => typeof symbol !== 'string' || !symbol.trim())) throw new Error(`Name between 1 and ${MAX_SYMBOLS} symbols`);
  const requested = value.timeframes === undefined ? ['M5'] : value.timeframes;
  if (!Array.isArray(requested) || !requested.length || !requested.every(isTimeframe)) throw new Error(`Timeframes must be some of ${archiveTimeframes.join(', ')}`);
  const timeframes = archiveTimeframes.filter((timeframe) => requested.includes(timeframe));
  const from = value.from === undefined ? Math.floor(now / 1000) - DEFAULT_DAYS * DAY : value.from;
  if (typeof from !== 'number' || !Number.isSafeInteger(from) || from <= 0) throw new Error('The start must be a positive whole number of seconds');
  return { from, symbols: symbols as string[], timeframes };
}

// Keeps the longest holes when there are too many to list (sessions with daily breaks), oldest first.
function listedGaps(rows: Float64Array, timeframe: ArchiveTimeframe) {
  const gaps = findGaps(rows, archivePeriod(timeframe));
  if (gaps.length <= MAX_GAPS) return gaps;
  return [...gaps].sort((left, right) => (right.to - right.from) - (left.to - left.from)).slice(0, MAX_GAPS).sort((left, right) => left.from - right.from);
}

async function readRows(file: string): Promise<Float64Array> {
  try {
    return decodeBars(await fs.readFile(file));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Float64Array(0);
    throw new Error(`${path.basename(file)} could not be read: ${(error as Error).message}`);
  }
}

async function writeRows(file: string, rows: Float64Array): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, encodeBars(rows));
  await fs.rename(temporary, file);
}

// Platforms whose history the archive keeps: forex brokers' bars, read through the window's link.
const archivedModes = new Set(['mt5-web', 'ctrader']);

// The server the window is signed in to: the archive and the study keep their files per server. A
// cTrader account's server names its broker and environment ("IC Markets cTrader Demo").
export async function archiveServer(request: BarArchiveDeps['request']): Promise<string> {
  const status = await request('terminal.status', {});
  if (!archivedModes.has(status.mode)) throw new Error('The bar archive reads MetaTrader 5 or cTrader history; sign in to one of those accounts');
  const account = await request('account.info', {});
  if (!account) throw new Error('Sign in to an MT5 or cTrader account first');
  return account.server;
}

export class BarArchive {
  private notifiedAt = 0;
  private lastTopUpAt = 0;
  private isCancelling = false;
  private job: ArchiveJob | null = null;
  private topUpTimer: NodeJS.Timeout | null = null;
  private readonly manifests = new Map<string, Promise<{ store: JsonStore<Manifest>; manifest: Manifest }>>();
  private readonly liveRows = new Map<string, Float64Array>();

  constructor(private readonly deps: BarArchiveDeps) {}

  async handle(method: string, params: unknown): Promise<unknown> {
    switch (method) {
      case 'archive.status': return this.status();
      case 'archive.download': return this.download(params);
      case 'archive.cancel': return this.cancel();
      case 'archive.probe': {
        if (!isRecord(params) || typeof params.symbol !== 'string' || !isTimeframe(params.timeframe)) throw new Error(`Probe one symbol on one of ${archiveTimeframes.join(', ')}`);
        return this.probe(params.symbol, params.timeframe);
      }
      case 'archive.rows': {
        if (!isRecord(params) || typeof params.symbol !== 'string' || !isTimeframe(params.timeframe)) throw new Error(`Name one symbol on one of ${archiveTimeframes.join(', ')}`);
        return this.rows(params.symbol, params.timeframe);
      }
      case 'archive.live': {
        if (!isRecord(params) || typeof params.symbol !== 'string' || !isTimeframe(params.timeframe)) throw new Error(`Name one symbol on one of ${archiveTimeframes.join(', ')}`);
        return this.live(params.symbol, params.timeframe);
      }
      default: throw new Error(`${method} is not a bar archive method`);
    }
  }

  async status(): Promise<ArchiveStatus> {
    const server = await this.server().catch(() => null);
    const series = server ? (await this.manifest(server)).manifest.series : [];
    return { server, job: this.job, series };
  }

  async download(params: unknown): Promise<ArchiveStatus> {
    if (this.isRunning()) throw new Error('An archive download or top-up is already running; cancel it or wait for it to finish');
    const { from, symbols, timeframes } = parseDownload(params, this.now());
    const server = await this.server();
    if (this.isRunning()) throw new Error('An archive download or top-up is already running; cancel it or wait for it to finish');
    this.deps.journal(`Downloading ${timeframes.join(', ')} history for ${symbols.join(', ')} from ${server}`);
    this.begin(symbols.flatMap((symbol) => timeframes.map((timeframe) => ({ from, server, symbol, timeframe }))), false);
    return this.status();
  }

  // The broker serves a rolling window of bars (about 100,000 per timeframe), so archived series are
  // brought up to date daily, the shortest periods first, before their oldest bars roll off it.
  startTopUps(): void {
    if (this.topUpTimer) return;
    const check = () => { void this.topUp().catch(() => undefined); };
    this.topUpTimer = setTimeout(() => {
      check();
      this.topUpTimer = setInterval(check, TOP_UP_CHECK_MS);
      this.topUpTimer.unref();
    }, TOP_UP_FIRST_MS);
    this.topUpTimer.unref();
  }

  stopTopUps(): void {
    if (this.topUpTimer) clearTimeout(this.topUpTimer);
    this.topUpTimer = null;
  }

  async topUp(): Promise<boolean> {
    if (this.isRunning() || this.now() - this.lastTopUpAt < TOP_UP_RETRY_MS) return false;
    const server = await this.server().catch(() => null);
    if (!server || this.isRunning()) return false;
    const due = (await this.manifest(server)).manifest.series.filter((item) => this.now() - item.updatedAt >= TOP_UP_AFTER_MS);
    if (!due.length) return false;
    this.lastTopUpAt = this.now();
    const ordered = [...due].sort((left, right) => archivePeriod(left.timeframe) - archivePeriod(right.timeframe) || left.symbol.localeCompare(right.symbol));
    this.deps.journal(`Topping up ${ordered.length} archived series from ${server}`);
    this.begin(ordered.map((item) => ({ from: item.firstTime ?? item.lastTime ?? 0, server, symbol: item.symbol, timeframe: item.timeframe })), true);
    return true;
  }

  // The stored bars and the broker's newest closed ones after them, for reading today. The merged rows
  // are kept per series, so after the first call only the bars since the last one are asked for.
  async live(symbol: string, timeframe: ArchiveTimeframe): Promise<ArchiveLive> {
    const server = await this.server();
    const key = `${server}|${seriesKey(symbol, timeframe)}`;
    const kept = this.liveRows.get(key);
    const base = kept ?? await readRows(this.seriesFile({ from: 0, server, symbol, timeframe }));
    const last = barCount(base) ? base[base.length - BAR_FIELDS] : null;
    const period = archivePeriod(timeframe);
    const missing = last === null ? LIVE_BARS : Math.ceil((this.now() / 1000 - last + LIVE_OVERLAP_SECONDS) / period) + 1;
    const page = await this.deps.request('rates.get', { symbol, timeframe, count: Math.min(LIVE_BARS, Math.max(Math.ceil(LIVE_OVERLAP_SECONDS / period), missing)) });
    // The last bar may still be forming; the next call replaces it.
    const rows = mergeBars(base, page.slice(0, -1));
    this.liveRows.set(key, rows);
    return { rows, lastTime: barCount(rows) ? rows[rows.length - BAR_FIELDS] : null };
  }

  async rows(symbol: string, timeframe: ArchiveTimeframe): Promise<ArchiveRows> {
    const server = await this.server();
    const series = (await this.manifest(server)).manifest.series.find((item) => seriesKey(item.symbol, item.timeframe) === seriesKey(symbol, timeframe));
    if (!series) throw new Error(`${symbol} ${timeframe} is not archived for ${server}; download it first`);
    return { server, series, rows: await readRows(this.seriesFile({ from: 0, server, symbol, timeframe })) };
  }

  cancel(): boolean {
    if (this.job?.state !== 'running') return false;
    this.isCancelling = true;
    return true;
  }

  // Finds how far back the broker's history goes without downloading it: doubling steps back until
  // a time with nothing before it, then halving the interval to a day.
  async probe(symbol: string, timeframe: ArchiveTimeframe): Promise<ArchiveProbe> {
    await this.server();
    let requests = 0;
    const lastBefore = async (to?: number): Promise<number | null> => {
      requests++;
      const page = await this.deps.request('rates.get', { symbol, timeframe, count: 1, ...(to === undefined ? {} : { to }) });
      return page.length ? page[0].time : null;
    };
    const latest = await lastBefore();
    if (latest === null) return { symbol, timeframe, requests, latest: null, earliest: null, isOlderThanSearched: false };
    let known = latest;
    let empty: number | null = null;
    for (let step = 30 * DAY; step <= PROBE_LIMIT && empty === null; step *= 2) {
      const time = await lastBefore(latest - step);
      if (time === null) empty = latest - step;
      else known = time;
    }
    if (empty === null) return { symbol, timeframe, requests, latest, earliest: known, isOlderThanSearched: true };
    while (known - empty > PROBE_PRECISION) {
      const middle = Math.floor((known + empty) / 2);
      const time = await lastBefore(middle);
      if (time === null) empty = middle;
      else known = time;
    }
    return { symbol, timeframe, requests, latest, earliest: known, isOlderThanSearched: false };
  }

  private begin(targets: readonly SeriesTarget[], isTopUp: boolean): void {
    const symbols = [...new Set(targets.map((target) => target.symbol))];
    const timeframes = archiveTimeframes.filter((timeframe) => targets.some((target) => target.timeframe === timeframe));
    const from = Math.min(...targets.map((target) => target.from));
    this.isCancelling = false;
    this.job = { state: 'running', from, done: 0, total: targets.length, startedAt: this.now(), endedAt: null, error: null, current: null, isTopUp, symbols, failures: [], timeframes };
    void this.run(targets, isTopUp);
  }

  // A series that fails is listed and the rest go on; only an account change stops the whole job.
  private async run(targets: readonly SeriesTarget[], isTopUp: boolean): Promise<void> {
    const name = isTopUp ? 'Archive top-up' : 'History download';
    for (const target of targets) {
      if (this.isCancelling) break;
      try {
        await this.fetchSeries(target);
        if (!this.isCancelling) this.update({ done: (this.job?.done ?? 0) + 1 }, true);
      } catch (error) {
        const message = `${target.symbol} ${target.timeframe}: ${(error as Error).message}`;
        if (error instanceof AccountChanged) {
          this.update({ state: 'failed', endedAt: this.now(), error: message, current: null }, true);
          this.deps.journal(`${name} stopped: ${message}`);
          return;
        }
        this.update({ failures: [...(this.job?.failures ?? []), message] }, true);
      }
    }
    const failures = this.job?.failures ?? [];
    const state = this.isCancelling ? 'cancelled' : 'finished';
    this.update({ state, endedAt: this.now(), current: null }, true);
    if (state === 'cancelled') this.deps.journal(`${name} cancelled; what was fetched is kept`);
    else this.deps.journal(`${name} finished: ${this.job?.done} series from ${targets[0].server}${failures.length ? `; ${failures.length} failed: ${failures.join('; ')}` : ''}`);
  }

  // Newer bars first, back from now until the stored ones; then older ones, back to `from` or to the
  // start of the broker's history.
  private async fetchSeries(target: SeriesTarget): Promise<void> {
    const file = this.seriesFile(target);
    const previous = (await this.manifest(target.server)).manifest.series.find((item) => seriesKey(item.symbol, item.timeframe) === seriesKey(target.symbol, target.timeframe));
    const state = { pages: 0, rows: await readRows(file), isChanged: false, hasReachedStart: previous?.hasReachedStart ?? false };
    const stored = barCount(state.rows) ? { oldest: state.rows[0], newest: state.rows[state.rows.length - BAR_FIELDS] } : null;
    const save = () => this.saveSeries(target, file, state.rows, state.hasReachedStart);
    const merge = (bars: readonly Bar[]) => {
      if (!bars.length) return;
      state.rows = mergeBars(state.rows, bars);
      state.isChanged = true;
    };
    // Newer pages above stored bars are held back until the walk meets them: kept on their own, a
    // walk that failed or was cancelled half way would leave a hole no later top-up would fill.
    const walkBack = async (start: number | undefined, stopAt: number, isHeldBack: boolean): Promise<void> => {
      const held: Bar[] = [];
      let to = start;
      while (!this.isCancelling) {
        const page = await this.page(target, to);
        // The latest bar may still be forming; the next download replaces it.
        const settled = to === undefined ? page.slice(0, -1) : page;
        if (isHeldBack) held.push(...settled);
        else merge(settled);
        state.pages++;
        this.update({ current: { symbol: target.symbol, timeframe: target.timeframe, bars: barCount(state.rows) + held.length, oldest: barCount(state.rows) ? state.rows[0] : null } });
        if (!isHeldBack && state.pages % CHECKPOINT_PAGES === 0) await save();
        if (page.length < PAGE_BARS) state.hasReachedStart = true;
        if (page.length < PAGE_BARS || page[0].time <= stopAt) {
          merge(held);
          return;
        }
        to = page[0].time;
      }
    };
    try {
      await walkBack(undefined, stored?.newest ?? target.from, stored !== null);
      if (stored && !state.hasReachedStart && stored.oldest > target.from) await walkBack(stored.oldest, target.from, false);
    } catch (error) {
      if (state.isChanged) await save().catch(() => undefined);
      throw error;
    }
    // A series is only marked up to date when its walk finished or brought new bars.
    if (state.isChanged || !this.isCancelling) await save();
  }

  private async page(target: SeriesTarget, to: number | undefined): Promise<Bar[]> {
    const params = { symbol: target.symbol, timeframe: target.timeframe, count: PAGE_BARS, ...(to === undefined ? {} : { to }) };
    for (let attempt = 0; ; attempt++) {
      if (await this.server() !== target.server) throw new AccountChanged('The account changed; what was fetched is kept');
      try {
        return await this.deps.request('rates.get', params);
      } catch (error) {
        if (attempt >= 1) throw error;
        await (this.deps.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))))(RETRY_MS);
      }
    }
  }

  private async saveSeries(target: SeriesTarget, file: string, rows: Float64Array, hasReachedStart: boolean): Promise<void> {
    await writeRows(file, rows);
    const count = barCount(rows);
    const series: ArchiveSeries = {
      symbol: target.symbol,
      timeframe: target.timeframe,
      bars: count,
      updatedAt: this.now(),
      lastTime: count ? rows[rows.length - BAR_FIELDS] : null,
      firstTime: count ? rows[0] : null,
      hasReachedStart,
      gaps: listedGaps(rows, target.timeframe),
    };
    const entry = await this.manifest(target.server);
    const key = seriesKey(target.symbol, target.timeframe);
    entry.manifest = { server: target.server, series: [...entry.manifest.series.filter((item) => seriesKey(item.symbol, item.timeframe) !== key), series] };
    await entry.store.save(entry.manifest);
  }

  private server(): Promise<string> {
    return archiveServer(this.deps.request);
  }

  private manifest(server: string): Promise<{ store: JsonStore<Manifest>; manifest: Manifest }> {
    let entry = this.manifests.get(server);
    if (!entry) {
      const store = new JsonStore<Manifest>(path.join(this.deps.dir, pathPart(server), 'manifest.json'), (value) => parseManifest(value, server), () => ({ server, series: [] }));
      entry = store.load().then((manifest) => ({ store, manifest }));
      entry.catch(() => this.manifests.delete(server));
      this.manifests.set(server, entry);
    }
    return entry;
  }

  private seriesFile(target: SeriesTarget): string {
    return path.join(this.deps.dir, pathPart(target.server), pathPart(target.symbol), `${target.timeframe}.bin`);
  }

  private update(patch: Partial<ArchiveJob>, isForced = false): void {
    if (!this.job) return;
    this.job = { ...this.job, ...patch };
    const now = this.now();
    if (!isForced && now - this.notifiedAt < NOTIFY_MS) return;
    this.notifiedAt = now;
    void this.status().then(this.deps.send, () => undefined);
  }

  // A method rather than a field check, so a check after an await is not narrowed away.
  private isRunning(): boolean {
    return this.job?.state === 'running';
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }
}
