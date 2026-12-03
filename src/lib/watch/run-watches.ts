import type { SerializedDrawing } from '@meridian/charts';
import { namedZoneOffsetMs } from '../../../shared/trading-day';
import { archiveRows } from '../archive-history';
import { activeBacktest, backtest, backtestSettled } from '../backtest/runtime';
import { dayLevelNames, knownScope } from '../conditions/measure';
import type { Tape } from '../conditions/model';
import { buildTape } from '../conditions/tape';
import { isAgentDrawing } from '../agent/chart-tools-model';
import { cachedBrokerClock } from '../agent/tool-support';
import { chartToUtc } from '../market-sessions';
import { stepReplay } from '../replay';
import { replay } from '../replay-session';
import { Store } from '../store';
import { workspace } from '../workspace';
import { levelLinesAt, levelSegments, type LevelLine, type LevelSegment } from './level-lines';
import { lastClosed, WatchEngine, type Fired, type WatchTape } from './watch-engine';
import { drawingName, frameSeconds, watchFrameOf, watchFrames, WatchError, type Watch, type WatchFrame, type WatchInput } from './watch-model';

// The watches of the run going now: the engine that checks them, the tapes it reads (the archive's
// bars of each timeframe on the broker's clock) and the wakes that are always on (a trade opened;
// flat with nothing watched; a new trading day). A run's venue is a backtest (its replay clock and
// simulated account) or a demo account traded live (the clock now, the agent's own trades and the
// newest bars), so the same engine checks the same conditions in both. Watches end with their venue.

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface Wake {
  readonly fired: readonly Fired[];
  readonly expired: readonly Watch[];
  readonly events: readonly string[];
}

// A price a watch has read from the bars (asia.high on M15), remembered for the rest of the backtest.
export interface WatchedName {
  readonly on: WatchFrame;
  readonly name: string;
}

export interface WatchState {
  readonly sessionId: string | null;
  readonly levels: readonly WatchedName[];
  readonly watches: readonly Watch[];
}

export const watchStore = new Store<WatchState & { readonly isPlaying: boolean }>({ sessionId: null, levels: [], watches: [], isPlaying: false });

// The account a watch reads: open positions with the time each opened, orders, and closed trades.
export interface VenueBook {
  readonly trades: readonly { readonly openTime: number }[];
  readonly orders: readonly { readonly ticket: number }[];
  readonly positions: readonly { readonly side: string; readonly time: number; readonly ticket: number; readonly volume: number; readonly priceOpen: number }[];
}

export interface WatchVenue {
  // The backtest session's id, or the demo run's.
  readonly id: string;
  readonly isLive: boolean;
  readonly symbol: string;
  readonly timeframe: string;
  // The chart's clock (epoch ms), the account, and the charts whose drawings conditions can name.
  readonly clock: () => number | null;
  readonly book: () => VenueBook | null;
  readonly chartIds: () => readonly string[];
  // A timeframe's bars as archive rows on the broker's clock, with the newest closed ones when live.
  readonly rows: (seconds: number) => Promise<Float64Array | null>;
}

let liveVenue: WatchVenue | null = null;

function backtestVenue(): WatchVenue | null {
  const item = activeBacktest(backtest.get());
  return item ? {
    id: item.id,
    isLive: false,
    symbol: item.symbol,
    timeframe: item.timeframe,
    // The replay's own clock. Asking `venue()` here would ask this very object again, without end.
    clock: () => replay.get().session?.time ?? null,
    book: () => activeBacktest(backtest.get())?.book ?? null,
    chartIds: () => replay.get().session?.chartIds ?? [],
    rows: (seconds) => archiveRows(item.symbol, seconds),
  } : null;
}

const venue = (): WatchVenue | null => liveVenue ?? backtestVenue();

// A demo run sets its venue while it trades; null ends it (and its watches) and returns to backtests.
export function setLiveVenue(next: WatchVenue | null): void {
  if (running && (running.venue.isLive || next)) {
    running = null;
    watchStore.set({ sessionId: null, levels: [], watches: [], isPlaying: false });
  }
  liveVenue = next;
}

interface Running {
  readonly venue: WatchVenue;
  readonly sessionId: string;
  readonly symbol: string;
  readonly engine: WatchEngine;
  readonly tapes: Map<WatchFrame, WatchTape>;
  readonly levels: Map<string, WatchFrame>;
  toUtc: (time: number) => number;
  lastDay: number | null;
  // Watches that lapsed since the agent last looked; told at its next wake rather than waking it.
  readonly lapsed: Watch[];
}

let running: Running | null = null;

// A watch lapsing does not wake the agent on its own; it is told at the next wake, and "nothing is
// watched" wakes it when the last one lapses with no trade open.
export const isWake = (wake: Wake) => wake.fired.length + wake.events.length > 0;

// Watches check on the run's own timeframe unless they say otherwise (M5 above an hour).
const defaultFrame = (): WatchFrame => watchFrames.find((frame) => frame.key === venue()?.timeframe)?.key ?? 'M5';

// The AI's labelled drawings on the run's charts (a rectangle as Z3.top, Z3.bottom and Z3.mid, a
// level as its price) and the account (flat, positions, orders), as a condition reads them now.
function liveNames(): Record<string, number> {
  const ids = venue()?.chartIds() ?? [];
  const charts = workspace.get().charts.filter((chart) => ids.includes(chart.id));
  const names: Record<string, number> = {};
  for (const drawing of charts.flatMap((chart) => chart.drawings as readonly SerializedDrawing[])) {
    const name = isAgentDrawing(drawing) ? drawingName(drawing.text) : null;
    const prices = drawing.anchors.map((anchor) => anchor.price).filter(Number.isFinite);
    if (!name || !prices.length) continue;
    if (drawing.type === 'rectangle' && prices.length >= 2) {
      names[`${name}.top`] = Math.max(...prices);
      names[`${name}.bottom`] = Math.min(...prices);
      names[`${name}.mid`] = (Math.max(...prices) + Math.min(...prices)) / 2;
    } else {
      names[name] = prices[0];
    }
  }
  const book = venue()?.book() ?? null;
  names.flat = book && !book.positions.length ? 1 : 0;
  names.positions = book?.positions.length ?? 0;
  names.orders = book?.orders.length ?? 0;
  names.tradesToday = book ? tradesToday(book) : 0;
  return names;
}

// Trades opened since the trading day began (17:00 New York), still open or closed, so a rule of one
// trade a day is "flat == 1 and tradesToday == 0" without removing and re-setting watches.
function tradesToday(book: VenueBook): number {
  const current = running;
  const clock = current?.venue.clock() ?? null;
  if (!current || clock === null) return 0;
  const today = tradingDay(current, clock);
  const opened = [...book.trades.map((trade) => trade.openTime), ...book.positions.map((position) => position.time)];
  return opened.filter((time) => tradingDay(current, time) === today).length;
}

async function tapeFor(current: Running, frame: WatchFrame): Promise<WatchTape> {
  const known = current.tapes.get(frame);
  if (known) return known;
  const rows = await current.venue.rows(frameSeconds(frame));
  if (!rows?.length) throw new WatchError(`The bar history holds no ${current.symbol} bars to build ${frame} from; download them with history first.`);
  const tape = buildTape(rows, frameSeconds(frame), current.toUtc);
  const built = { tape, scope: knownScope(tape) };
  current.tapes.set(frame, built);
  return built;
}

async function runningNow(): Promise<Running> {
  const current = venue();
  if (!current) throw new WatchError('Watches belong to a backtest or a demo run; start a backtest with backtest_start first.');
  if (running?.sessionId === current.id) return running;
  const clock = await cachedBrokerClock();
  const tapes = new Map<WatchFrame, WatchTape>();
  const tapeOf = (frame: WatchFrame) => {
    const tape = tapes.get(frame);
    if (!tape) throw new WatchError(`The ${frame} bars are not ready.`);
    return tape;
  };
  running = { venue: current, sessionId: current.id, symbol: current.symbol, engine: new WatchEngine(tapeOf, liveNames, defaultFrame()), tapes, levels: new Map(), toUtc: (time) => chartToUtc(clock, time * 1000) / 1000, lastDay: null, lapsed: [] };
  watchStore.set({ sessionId: current.id, levels: [], watches: [] });
  return running;
}

const publish = () => watchStore.set({ levels: [...(running?.levels ?? [])].map(([name, on]) => ({ on, name })), watches: running?.engine.list() ?? [] });

// The prices a watch reads from the bars stay known after the agent removes it (as it does once the
// day's trade is taken), so the chart's day lines and the wake's levels carry on.
function remember(current: Running, watch: Watch): void {
  const tape = current.tapes.get(watch.on);
  for (const name of Object.keys(tape?.scope.values ?? {})) {
    if (!unmarked.has(name) && !current.levels.has(name) && mentions(watch.when, name)) current.levels.set(name, watch.on);
  }
}

export async function setWatch(input: WatchInput): Promise<Watch> {
  const current = await runningNow();
  const clock = current.venue.clock();
  if (clock === null) throw new WatchError('The run has no clock yet: the backtest has not started, or the live feed has no bars.');
  const frame = watchFrameOf(input.on, defaultFrame());
  await tapeFor(current, frame);
  const watch = current.engine.add({ ...input, on: frame }, clock);
  remember(current, watch);
  publish();
  return watch;
}

// Watches saved with a run come back for its backtest; one that no longer compiles is skipped.
export async function restoreWatches(watches: readonly Watch[], levels: readonly WatchedName[] = []): Promise<number> {
  const current = await runningNow();
  let restored = 0;
  for (const level of levels) {
    try {
      await tapeFor(current, level.on);
      if (!current.levels.has(level.name)) current.levels.set(level.name, level.on);
    } catch {
      // Without its bars the level is left off the chart; a watch that needs them says so when set.
    }
  }
  for (const watch of watches) {
    if (current.engine.list().some((known) => known.id === watch.id)) continue;
    try {
      await tapeFor(current, watch.on);
      current.engine.restore(watch);
      remember(current, watch);
      restored++;
    } catch {
      // A drawing the watch named may be gone; the run's notes still say what it was for.
    }
  }
  publish();
  return restored;
}

export function removeWatch(id: string): Watch | null {
  const removed = running?.engine.remove(id) ?? null;
  publish();
  return removed;
}

// The trading day (New York, turning at 17:00) of a chart time.
function tradingDay(current: Running, chartTime: number): number {
  const utc = current.toUtc(chartTime / 1000) * 1000;
  return Math.floor((utc + namedZoneOffsetMs('America/New_York', utc) + 7 * HOUR_MS) / DAY_MS);
}


// What woke the AI between `before` (the book when it last looked) and now: watches that fired, a
// trade that opened (a closed one is told at the next wake instead), nothing left to watch, and with
// `isDaily` a new trading day. Watches that lapsed meanwhile ride along with the next wake.
export async function checkWatches(before: VenueBook, options: { isDaily?: boolean } = {}): Promise<Wake> {
  const current = venue() ? await runningNow() : null;
  const clock = current?.venue.clock() ?? null;
  const book = current?.venue.book() ?? null;
  if (!current || clock === null || !book) return { fired: [], expired: [], events: [] };
  const { fired, expired } = current.engine.check(clock);
  const events: string[] = [];
  const opened = book.positions.filter((position) => !before.positions.some((known) => known.ticket === position.ticket));
  if (opened.length) events.push(`A trade opened: ${opened.map((position) => `#${position.ticket} ${position.side} ${position.volume} at ${position.priceOpen}`).join('; ')}.`);
  if (!current.engine.list().length && !book.positions.length && !book.orders.length && !fired.length) events.push('Nothing is watched and no trade is open: set a watch or a trade, or the backtest would never wake you.');
  const day = tradingDay(current, clock);
  if (options.isDaily && current.lastDay !== null && day !== current.lastDay) events.push('A new trading day began (17:00 New York).');
  current.lastDay = day;
  if (fired.length || expired.length) publish();
  current.lapsed.push(...expired);
  return { fired, expired: fired.length || events.length ? current.lapsed.splice(0) : [], events };
}

const SKIP_STEPS = 20_000;
const FRAME_EVERY = 8;

// Plays the backtest on, step by step with the account settling at each, until something wakes it
// (or the data ends), letting the charts paint every few steps. Null when nothing woke it.
export async function playToWake(): Promise<Wake | null> {
  const before = backtestVenue()?.book();
  if (!before || liveVenue || watchStore.get().isPlaying) return null;
  watchStore.set({ isPlaying: true });
  try {
    for (let step = 0; step < SKIP_STEPS && watchStore.get().isPlaying; step++) {
      const time = venue()?.clock() ?? null;
      if (time === null || replay.get().session?.isFinished) return null;
      stepReplay();
      if (replay.get().session?.time === time) return null;
      await backtestSettled();
      const wake = await checkWatches(before);
      if (isWake(wake)) return wake;
      if (step % FRAME_EVERY === FRAME_EVERY - 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return null;
  } finally {
    watchStore.set({ isPlaying: false });
  }
}

export function stopPlayingToWake(): void {
  watchStore.set({ isPlaying: false });
}

// Whether a condition reads a name (Z3.top, asia.high), not a longer one it starts (L1 in L10).
const mentions = (when: string, name: string) => new RegExp(`(^|[^\\w.])${name.replace(/\./g, '\\.')}($|[^\\w.])`).test(when);

// The price bands a watch waits on among the AI's labelled drawings: a zone from bottom to top, a
// level as a point.
function bandsOf(watch: Watch, names: Readonly<Record<string, number>>): [number, number][] {
  const used = Object.keys(names).filter((name) => !['flat', 'positions', 'orders', 'tradesToday'].includes(name) && mentions(watch.when, name));
  const zones = [...new Set(used.filter((name) => /\.(top|bottom|mid)$/.test(name)).map((name) => name.replace(/\.(top|bottom|mid)$/, '')))];
  const levels = used.filter((name) => !/\.(top|bottom|mid)$/.test(name));
  return [
    ...zones.flatMap((zone): [number, number][] => (names[`${zone}.bottom`] !== undefined ? [[names[`${zone}.bottom`], names[`${zone}.top`]]] : [])),
    ...levels.map((name): [number, number] => [names[name], names[name]]),
  ];
}

// Names a condition reads that are not levels to mark: the bar itself, times, counts and sizes.
const unmarked = new Set(['open', 'high', 'low', 'close', 'volume', 'range', 'body', 'atr', 'dayAtr', 'nyTime', 'minute', 'phase', 'weekday', 'vwap.sd', 'saty.atr', 'saty.week.atr', 'flat', 'positions', 'orders', 'tradesToday']);

export interface WatchedLevel {
  readonly key: string;
  readonly label: string;
  readonly price: number;
}

export interface WatchedPrice {
  readonly name: string;
  readonly price: number;
}

// A price name's value at the last bar the clock has closed, or null before it is known or when far
// from price.
function priceAt(watchTape: WatchTape, name: string, clock: number): number | null {
  const index = lastClosed(watchTape.tape, clock);
  const price = index < 0 ? Number.NaN : watchTape.scope.values[name](index);
  return Number.isFinite(price) && Math.abs(price / watchTape.tape.close[index] - 1) < 0.05 ? price : null;
}

// The prices a watch's condition reads from the bars (asia.high, prev.low, day.high) at the clock,
// leaving out the AI's own drawings.
function pricesRead(watch: Watch, names: Readonly<Record<string, number>>, clock: number | null): WatchedPrice[] {
  const tape = running?.tapes.get(watch.on);
  if (!tape || clock === null) return [];
  return Object.keys(tape.scope.values)
    .filter((name) => !unmarked.has(name) && !(name in names) && mentions(watch.when, name))
    .flatMap((name) => {
      const price = priceAt(tape, name, clock);
      return price === null ? [] : [{ name, price }];
    });
}

// The levels each watch waits on, for the chart to mark as the clock moves: the AI's labelled zones
// (by their middle) and levels, and every price the condition reads, whether or not the AI drew it.
export function watchedLevels(watches: readonly Watch[]): WatchedLevel[] {
  const names = liveNames();
  const clock = venue()?.clock() ?? null;
  return watches.flatMap((watch) => {
    const band = bandsOf(watch, names)[0];
    const drawn: WatchedLevel[] = band ? [{ key: `${watch.id}:drawing`, label: `${watch.id} ${watch.name}`, price: (band[0] + band[1]) / 2 }] : [];
    return [...drawn, ...pricesRead(watch, names, clock).map(({ name, price }) => ({ key: `${watch.id}:${name}`, label: `${watch.id} ${name}`, price }))];
  });
}

const segmentCache = new WeakMap<Tape, Map<string, LevelSegment[]>>();

function segmentsOf(watchTape: WatchTape, name: string): LevelSegment[] {
  const byName = segmentCache.get(watchTape.tape) ?? new Map<string, LevelSegment[]>();
  segmentCache.set(watchTape.tape, byName);
  const segments = byName.get(name) ?? levelSegments(watchTape.tape, name, watchTape.scope.values[name]);
  byName.set(name, segments);
  return segments;
}

// Each trading day's value of the day levels the backtest's watches have read (asia.high, prev.low)
// up to the clock, for the charts of its symbol.
export function watchedLines(symbol: string): LevelLine[] {
  const current = running;
  const clock = venue()?.clock() ?? null;
  if (!current || current.symbol !== symbol || clock === null) return [];
  return [...current.levels].flatMap(([name, on]) => {
    const tape = current.tapes.get(on);
    return tape && dayLevelNames.has(name) ? levelLinesAt(tape.tape, segmentsOf(tape, name), clock) : [];
  });
}

// Every price the backtest's watches have read, at the clock, for the wake message: the agent draws
// and trades from these so its lines match what the watches test (session_ranges uses exchange
// hours, which differ).
export function watchedPrices(): WatchedPrice[] {
  const current = running;
  const clock = venue()?.clock() ?? null;
  if (!current || clock === null) return [];
  return [...current.levels].flatMap(([name, on]) => {
    const tape = current.tapes.get(on);
    const price = tape ? priceAt(tape, name, clock) : null;
    return price === null ? [] : [{ name, price }];
  });
}

// How near price is to the closest level a watch waits on, in the ATR of that watch's timeframe at
// its last bar ended by `clock`: 0 inside a zone, null with no watched level or bars yet.
export function watchProximity(clock: number): { readonly watch: string; readonly atrs: number } | null {
  if (!running) return null;
  const names = liveNames();
  let nearest: { watch: string; atrs: number } | null = null;
  for (const watch of running.engine.list()) {
    const tape = running.tapes.get(watch.on)?.tape;
    const index = tape ? lastClosed(tape, clock) : -1;
    if (!tape || index < 0 || !(tape.atr[index] > 0)) continue;
    const price = tape.close[index];
    for (const [low, high] of bandsOf(watch, names)) {
      const atrs = (price < low ? low - price : price > high ? price - high : 0) / tape.atr[index];
      if (!nearest || atrs < nearest.atrs) nearest = { watch: `${watch.id} ${watch.name}`, atrs };
    }
  }
  return nearest;
}

// A live venue's tapes are rebuilt when its feed has closed new bars, and the watches recompiled on
// them; true when there were new bars.
export async function refreshLiveTapes(): Promise<boolean> {
  const current = running;
  if (!current?.venue.isLive) return false;
  let isNew = false;
  for (const [frame, known] of [...current.tapes]) {
    const rows = await current.venue.rows(frameSeconds(frame));
    if (!rows?.length || rows[rows.length - 6] <= known.tape.time[known.tape.length - 1]) continue;
    const tape = buildTape(rows, frameSeconds(frame), current.toUtc);
    current.tapes.set(frame, { tape, scope: knownScope(tape) });
    isNew = true;
  }
  if (isNew) current.engine.rebind();
  return isNew;
}

// A backtest's watches end with it.
backtest.subscribe(() => {
  const id = backtest.get().activeId;
  if (running && !running.venue.isLive && running.sessionId !== id) {
    running = null;
    watchStore.set({ sessionId: null, levels: [], watches: [], isPlaying: false });
  }
});
