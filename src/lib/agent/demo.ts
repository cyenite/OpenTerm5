import type { Order, Position, TradeRequest, TradeResult, TradeSnapshot } from '../../../shared/protocol';
import { isBrokerSymbol } from '../../../shared/feeds';
import { resampleRows } from '../archive-history-model';
import { placeRiskOrder } from '../automation';
import { formatTime } from '../format';
import { utcToChart } from '../market-sessions';
import { session, terminal } from '../session';
import { Store } from '../store';
import { checkWatches, isWake, refreshLiveTapes, setLiveVenue, watchedPrices, watchStore, type VenueBook, type Wake, type WatchVenue } from '../watch/run-watches';
import { activeChart, openChart, workspace } from '../workspace';
import { agentStore, sendToAgent } from './agent';
import { runAgentTool } from './chart-tools';
import { accountProblem, DEMO_COMMENT, isOverLoss, isWeekendClose, isWiderStop, levelProblem, newDemoDay, newYorkClock, normalizeLimits, openProblem, type DemoDay, type DemoEntry, type DemoEntryKind, type DemoLimits } from './demo-model';
import { registerLiveDriver, runStore, sendWake } from './run';
import { markRunStarted, strategyStore } from './strategy';
import { strategyText, type RunSetup, type StrategyCard } from './strategy-model';
import { cachedBrokerClock, fail, type Args } from './tool-support';
import { wakePacket } from './wake-packet';

// A strategy card's run traded live on a demo account: the venue the watches read (the clock now,
// the agent's own trades and the newest bars), the guard every order passes, the journal, and the
// loop that checks the watches as bars close. Real accounts are refused at the start and at every
// order; see demo-model.ts for the rules.

export interface DemoState {
  readonly isOn: boolean;
  readonly day: DemoDay | null;
  readonly login: number | null;
  readonly symbol: string | null;
  readonly limits: DemoLimits;
  readonly journal: readonly DemoEntry[];
  readonly chartIds: readonly string[];
  readonly timeframe: string | null;
  // The agent's tickets open at the last look, and the open times of its trades closed today.
  readonly openTickets: readonly number[];
  readonly closedToday: readonly number[];
}

const STORAGE_KEY = 'openterm.agentDemo.v1';
const JOURNAL_KEPT = 200;
const POLL_MS = 15_000;
const MIN_RISK = 0.25;

const idle: DemoState = { isOn: false, day: null, login: null, symbol: null, limits: normalizeLimits(null), journal: [], chartIds: [], timeframe: null, openTickets: [], closedToday: [] };

function restored(): DemoState {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<DemoState> | null;
    return saved ? { ...idle, ...saved, limits: normalizeLimits(saved.limits) } : idle;
  } catch {
    return idle;
  }
}

export const demoStore = new Store<DemoState>(typeof localStorage === 'undefined' ? idle : restored());

demoStore.subscribe(() => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(demoStore.get()));
  } catch {
    // The journal also goes to the app's own journal; this copy is for the panel.
  }
});

class Refusal extends Error {}

const demo = () => demoStore.get();
const patch = (next: Partial<DemoState>) => demoStore.set(next);
const runId = () => (demo().isOn && demo().login !== null ? `demo:${demo().login}` : null);
const isAgent = (item: { readonly comment: string }) => item.comment.startsWith(DEMO_COMMENT);
const refuse = (message: string): never => { throw new Refusal(message); };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function setDemoLimits(limits: Partial<Record<keyof DemoLimits, unknown>>): void {
  patch({ limits: normalizeLimits({ ...demo().limits, ...limits }) });
}

function entry(kind: DemoEntryKind, text: string): void {
  patch({ journal: [...demo().journal, { time: Date.now(), kind, text }].slice(-JOURNAL_KEPT) });
}

let lastSnapshot: TradeSnapshot | null = null;

async function snapshot(): Promise<TradeSnapshot> {
  lastSnapshot = await terminal.request('trade.snapshot', {});
  return lastSnapshot;
}

const agentPositions = (snap: TradeSnapshot | null) => (snap?.positions ?? []).filter(isAgent);
const agentOrders = (snap: TradeSnapshot | null) => (snap?.orders ?? []).filter(isAgent);

// The day's record, started when the New York trading day turns, with its opening balance.
async function today(): Promise<DemoDay> {
  const clock = newYorkClock(Date.now());
  const known = demo().day;
  if (known?.day === clock.day && known.startBalance !== null) return known;
  const snap = await snapshot();
  const day = { ...(known?.day === clock.day ? known : newDemoDay(clock.day)), startBalance: snap.account?.balance ?? null };
  patch({ day, ...(known?.day === clock.day ? {} : { closedToday: [] }) });
  return day;
}

// Why the run cannot trade now: the account signed in must be the demo account it started on.
async function accountCheck(): Promise<string | null> {
  const snap = await snapshot().catch(() => null);
  return accountProblem(snap?.account ?? null, demo().login);
}

let clockCache: ((utc: number) => number) | null = null;

async function chartNow(symbol: string): Promise<number> {
  if (!isBrokerSymbol(symbol)) return Date.now();
  if (!clockCache) {
    const clock = await cachedBrokerClock();
    clockCache = (utc) => utcToChart(clock, utc);
  }
  return clockCache(Date.now());
}

let nowCache: number | null = null;

function book(): VenueBook {
  return {
    trades: demo().closedToday.map((openTime) => ({ openTime })),
    orders: agentOrders(lastSnapshot).map((order) => ({ ticket: order.ticket })),
    positions: agentPositions(lastSnapshot).map((position) => ({ side: position.side, time: position.time, ticket: position.ticket, volume: position.volume, priceOpen: position.priceOpen })),
  };
}

function venue(): WatchVenue {
  const { symbol, timeframe } = demo();
  return {
    id: runId()!,
    isLive: true,
    symbol: symbol!,
    timeframe: timeframe ?? 'M15',
    clock: () => nowCache,
    book,
    chartIds: () => demo().chartIds,
    rows: async (seconds) => {
      const source = seconds < 300 ? 60 : 300;
      const { rows } = await terminal.request('archive.live', { symbol: symbol!, timeframe: source === 60 ? 'M1' : 'M5' });
      return rows.length ? resampleRows(rows, source, seconds) : null;
    },
  };
}

// Trades the agent had open that are gone now closed since the last look: their open times count
// for tradesToday, and the journal says so.
function noteCloses(snap: TradeSnapshot): string[] {
  const open = agentPositions(snap);
  const gone = demo().openTickets.filter((ticket) => !open.some((position) => position.ticket === ticket));
  if (gone.length) {
    for (const ticket of gone) entry('close', `#${ticket} closed (its stop, its target or the user).`);
  }
  patch({ openTickets: open.map((position) => position.ticket), closedToday: [...demo().closedToday, ...gone.map(() => Date.now())] });
  return gone.map((ticket) => `Closed since you last looked: #${ticket}.`);
}

async function cancelPending(why: string): Promise<void> {
  for (const order of agentOrders(await snapshot())) {
    const result = await send({ action: 'remove', order: order.ticket }).catch((error: Error) => ({ isSuccess: false, comment: error.message }));
    entry(result.isSuccess ? 'close' : 'error', result.isSuccess ? `Cancelled order #${order.ticket}: ${why}.` : `Order #${order.ticket} could not be cancelled: ${result.comment}`);
  }
}

async function flatten(why: string): Promise<void> {
  await cancelPending(why);
  for (const position of agentPositions(await snapshot())) {
    const result = await closePosition(position).catch((error: Error) => ({ isSuccess: false, comment: error.message }));
    entry(result.isSuccess ? 'close' : 'error', result.isSuccess ? `Closed #${position.ticket} at about ${position.priceCurrent}, profit ${position.profit.toFixed(2)}: ${why}.` : `#${position.ticket} could not be closed: ${result.comment}`);
  }
}

const send = (request: TradeRequest): Promise<TradeResult> => terminal.request('order.send', request);
const closePosition = (position: Position) => send({ action: 'deal', symbol: position.symbol, position: position.ticket, volume: position.volume, type: position.side === 'buy' ? 'sell' : 'buy', comment: DEMO_COMMENT });

// The checks the loop makes before each look: the account, the weekend and the day's loss.
async function guard(): Promise<string | null> {
  const problem = await accountCheck();
  if (problem) return problem;
  const day = await today();
  const clock = newYorkClock(Date.now());
  if (isWeekendClose(clock) && !day.isFlat) {
    await flatten('the weekend is near; nothing is held over it');
    patch({ day: { ...demo().day!, isFlat: true } });
  }
  const equity = lastSnapshot?.account?.equity ?? null;
  if (equity !== null && !day.isHalted && isOverLoss(day, equity, demo().limits)) {
    entry('refused', `Daily loss limit reached: ${(equity - day.startBalance!).toFixed(2)} since the day began. Pending orders are cancelled and nothing new opens today.`);
    await cancelPending('the daily loss limit');
    patch({ day: { ...demo().day!, isHalted: true } });
  }
  return null;
}

// Plays the demo run: every 15 seconds it checks the account, and when the feed has closed new bars,
// the watches; a wake goes to the agent like a backtest's.
async function play(): Promise<void> {
  const before = book();
  let isFirst = true;
  while (runStore.get().state === 'playing' && runStore.get().kind === 'demo') {
    const problem = await guard();
    if (problem) {
      runStore.set({ state: 'paused', note: problem });
      return;
    }
    nowCache = await chartNow(demo().symbol!);
    const isNew = await refreshLiveTapes().catch(() => false);
    const closes = lastSnapshot ? noteCloses(lastSnapshot) : [];
    if (isNew || isFirst || closes.length) {
      const wake = await checkWatches(before);
      const withCloses: Wake = { ...wake, events: [...wake.events, ...closes] };
      if (runStore.get().state !== 'playing') return;
      if (isWake(wake)) {
        await sendWake(withCloses);
        return;
      }
    }
    isFirst = false;
    for (let slept = 0; slept < POLL_MS && runStore.get().state === 'playing'; slept += 1000) await wait(1000);
  }
}

function wakeText(wake: Wake, number: number): string {
  const snap = lastSnapshot;
  const digits = session.get().symbols[demo().symbol ?? '']?.digits ?? 5;
  const day = demo().day;
  const equity = snap?.account?.equity ?? null;
  const change = day?.startBalance !== null && day?.startBalance !== undefined && equity !== null ? equity - day.startBalance : null;
  return wakePacket({
    number,
    time: nowCache ?? Date.now(),
    startedAt: runStore.get().startedAt ?? nowCache ?? Date.now(),
    until: runStore.get().until,
    fired: wake.fired.map((firing) => ({ id: firing.watch.id, name: firing.watch.name, when: firing.watch.when, note: firing.watch.note, time: firing.time, values: firing.values })),
    expired: wake.expired.map((watch) => `${watch.id} "${watch.name}" (${watch.expires})`),
    events: wake.events,
    book: {
      balance: snap?.account?.balance ?? 0,
      trades: [],
      orders: agentOrders(snap).map((order: Order) => ({ ticket: order.ticket, type: order.type, volume: order.volume, price: order.priceOpen })),
      positions: agentPositions(snap).map((position) => ({ sl: position.sl, tp: position.tp, side: position.side, ticket: position.ticket, volume: position.volume, priceOpen: position.priceOpen })),
      maxDrawdownPercent: 0,
    },
    results: `Today on demo: ${day?.trades ?? 0} of ${demo().limits.maxTrades} trades opened${change === null ? '' : `, ${change >= 0 ? '+' : ''}${change.toFixed(2)} ${snap?.account?.currency ?? ''} since the day began`}${day?.isHalted ? '; the daily loss limit is reached' : ''}.`,
    closed: [],
    watches: watchStore.get().watches,
    levels: watchedPrices(),
    memory: runStore.get().memory,
    digits,
    currency: snap?.account?.currency ?? '',
    format: (time) => formatTime(time, false),
  });
}

function stop(): void {
  if (!demo().isOn) return;
  entry('decision', 'The run was ended; open demo trades keep their stops and targets.');
  setLiveVenue(null);
  patch({ isOn: false });
}

registerLiveDriver({
  id: runId,
  clock: () => nowCache,
  play,
  stop,
  problem: accountCheck,
  wakeText,
});

// A demo run saved before a restart comes back with its venue, paused until the user resumes it.
if (demo().isOn && demo().symbol) setLiveVenue(venue());

// demo_state: the account, the agent's trades and the day against its limits.
export async function demoStateTool() {
  const snap = await snapshot();
  const day = await today();
  const { limits } = demo();
  const account = snap.account ?? fail('No account is signed in.');
  return {
    account: `${account.login} (${account.tradeMode}), balance ${account.balance.toFixed(2)} ${account.currency}, equity ${account.equity.toFixed(2)}`,
    positions: agentPositions(snap).map((position) => `#${position.ticket} ${position.side === 'buy' ? 'long' : 'short'} ${position.volume} ${position.symbol} from ${position.priceOpen}, stop ${position.sl || 'none'}, target ${position.tp || 'none'}, now ${position.priceCurrent}, profit ${position.profit.toFixed(2)}`),
    orders: agentOrders(snap).map((order) => `#${order.ticket} ${order.type} ${order.volume} ${order.symbol} at ${order.priceOpen}, stop ${order.sl || 'none'}, target ${order.tp || 'none'}`),
    today: `${day.trades} of ${limits.maxTrades} trades opened; ${agentPositions(snap).length + agentOrders(snap).length} of ${limits.maxOpen} open at once; ${day.startBalance === null ? 'day start unknown' : `${(account.equity - day.startBalance).toFixed(2)} since the day began, the limit is -${(limits.dailyLossPercent / 100 * day.startBalance).toFixed(2)}`}${day.isHalted ? '; halted for the day' : ''}`,
    risk: `A full trade risks ${limits.riskPercent}% of balance; risk 0.5 is half that.`,
    journal: demo().journal.slice(-8).map((line) => `${new Date(line.time).toISOString().slice(11, 16)} ${line.kind}: ${line.text}`),
  };
}

// Every price the agent gives must be a real one: a stop or target of 0 would mean none to the broker.
function number(value: unknown, name: string): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : refuse(`${name} must be a price above 0.`);
}

function reasonOf(args: Args): string {
  return typeof args.reason === 'string' && args.reason.trim() ? args.reason.trim().slice(0, 400) : refuse('reason is why, in a sentence.');
}

// Refusals are journaled and answered as tool errors, so the agent says why it did not trade.
async function guarded<T>(name: string, run: () => Promise<T>): Promise<T> {
  try {
    if (!runId()) refuse('No demo run is going; demo orders are placed only during a demo run started from its setup card.');
    return await run();
  } catch (error) {
    if (error instanceof Refusal) {
      entry('refused', `${name}: ${error.message}`);
      fail(error.message);
    }
    throw error;
  }
}

// demo_order: a trade sized by the run's risk, within every limit.
export function demoOrderTool(args: Args) {
  return guarded('demo_order', async () => {
    const problem = await accountCheck();
    if (problem) refuse(problem);
    const symbol = demo().symbol!;
    const side = args.side === 'long' || args.side === 'short' ? args.side : refuse('side must be "long" or "short".');
    const isLong = side === 'long';
    const stop = number(args.stop, 'stop');
    const target = args.target === undefined ? null : number(args.target, 'target');
    const entryPrice = args.entry === undefined ? null : number(args.entry, 'entry');
    const risk = typeof args.risk === 'number' && Number.isFinite(args.risk) ? Math.min(1, Math.max(MIN_RISK, args.risk)) : 1;
    const reason = reasonOf(args);
    const day = await today();
    const snap = lastSnapshot!;
    const open = openProblem({ day, clock: newYorkClock(Date.now()), equity: snap.account!.equity, limits: demo().limits, openCount: agentPositions(snap).length + agentOrders(snap).length });
    if (open) refuse(open);
    const tick = session.get().ticks[symbol] ?? refuse(`There is no live quote for ${symbol}.`);
    const at = entryPrice ?? (isLong ? tick.ask : tick.bid);
    const levels = levelProblem(isLong, at, stop, target);
    if (levels) refuse(levels);
    const type = entryPrice === null ? (isLong ? 'buy' : 'sell') : isLong ? (entryPrice > tick.ask ? 'buyStop' : 'buyLimit') : (entryPrice < tick.bid ? 'sellStop' : 'sellLimit');
    const outcome = await placeRiskOrder('Agent demo order', {
      type,
      mode: 'percentBalance',
      value: demo().limits.riskPercent * risk,
      symbol,
      stopLoss: { unit: 'price', value: stop },
      ...(target === null ? {} : { takeProfits: [{ distance: { unit: 'price', value: target }, share: 100 }] }),
      ...(entryPrice === null ? {} : { price: entryPrice }),
      comment: DEMO_COMMENT,
    });
    const failed = outcome.results.find((result) => !result.isSuccess);
    if (!outcome.results.length || failed) {
      const why = failed?.comment || 'the order was not sent';
      entry('error', `${side} ${symbol} was not placed: ${why}`);
      throw new Error(`The broker did not take it: ${why}`);
    }
    patch({ day: { ...demo().day!, trades: demo().day!.trades + 1 } });
    const ticket = outcome.results[0].position ?? outcome.results[0].order ?? null;
    const placed = `${side} ${outcome.lots} ${symbol} ${entryPrice === null ? 'at market' : `${type} at ${entryPrice}`}, stop ${outcome.stopLoss}${target === null ? '' : `, target ${target}`}, risking ${outcome.riskMoney.toFixed(2)}${ticket ? `, ticket #${ticket}` : ''}. ${reason}`;
    entry('order', placed);
    await snapshot();
    patch({ openTickets: agentPositions(lastSnapshot).map((position) => position.ticket) });
    return { placed, ticket, lots: outcome.lots, warnings: outcome.warnings };
  });
}

async function find(args: Args): Promise<{ position: Position | null; order: Order | null }> {
  const ticket = typeof args.ticket === 'number' && Number.isInteger(args.ticket) ? args.ticket : refuse('ticket is a ticket from demo_state.');
  const snap = await snapshot();
  const position = agentPositions(snap).find((candidate) => candidate.ticket === ticket) ?? null;
  const order = agentOrders(snap).find((candidate) => candidate.ticket === ticket) ?? null;
  if (!position && !order) refuse(`#${ticket} is not one of your demo trades or orders; demo_state lists them.`);
  return { position, order };
}

// demo_modify: a stop toward profit, or a new target.
export function demoModifyTool(args: Args) {
  return guarded('demo_modify', async () => {
    const problem = await accountCheck();
    if (problem) refuse(problem);
    const reason = reasonOf(args);
    const { position, order } = await find(args);
    const item = (position ?? order)!;
    const isLong = position ? position.side === 'buy' : order!.type.startsWith('buy');
    const stop = args.stop === undefined ? item.sl : number(args.stop, 'stop');
    const target = args.target === undefined ? item.tp : number(args.target, 'target');
    if (isWiderStop(isLong, item.sl, stop)) refuse(`That widens the stop from ${item.sl} to ${stop}; a stop is never widened.`);
    const request: TradeRequest = position
      ? { action: 'sltp', symbol: position.symbol, position: position.ticket, sl: stop, tp: target }
      : { action: 'modify', order: order!.ticket, symbol: order!.symbol, price: order!.priceOpen, sl: stop, tp: target };
    const result = await send(request);
    if (!result.isSuccess) throw new Error(`The broker did not take the change: ${result.comment}`);
    const changed = `#${item.ticket}: stop ${stop}, target ${target || 'none'}. ${reason}`;
    entry('change', changed);
    return { changed };
  });
}

// demo_close: a trade closed at market, or an order cancelled.
export function demoCloseTool(args: Args) {
  return guarded('demo_close', async () => {
    const problem = await accountCheck();
    if (problem) refuse(problem);
    const reason = reasonOf(args);
    const { position, order } = await find(args);
    const result = position ? await closePosition(position) : await send({ action: 'remove', order: order!.ticket });
    if (!result.isSuccess) throw new Error(`The broker did not take it: ${result.comment}`);
    const closed = `${position ? `Closed #${position.ticket} at about ${position.priceCurrent}, profit ${position.profit.toFixed(2)}` : `Cancelled order #${order!.ticket}`}. ${reason}`;
    entry('close', closed);
    await snapshot();
    patch({ openTickets: agentPositions(lastSnapshot).map((open) => open.ticket) });
    return { closed };
  });
}

function readyMessage(card: StrategyCard, setup: RunSetup, login: number): string {
  const { limits } = demo();
  return [
    `The demo run is ready: "${card.name}" on ${setup.symbol}, live on demo account ${login}, in a tab of its own with ${[setup.focus, ...setup.context].join(', ')} (${setup.focus} large). The clock is now.`,
    `The approved rules:\n${strategyText(card)}`,
    `Limits: ${limits.riskPercent}% of balance a trade, ${limits.maxTrades} trades a day, ${limits.maxOpen} open at once, stop for the day at ${limits.dailyLossPercent}% down. Set your watches, write run_note from these rules, then call run_start with budget ${setup.budget} and no until, and end your turn. At each wake, trade with demo_order, demo_modify and demo_close.`,
  ].join('\n\n');
}

// Trade on demo, from the setup card: the approved rules traded live on the demo account signed in.
export async function startDemoRun(): Promise<string | null> {
  const { card, setup } = strategyStore.get();
  if (!card?.isApproved || !setup) return 'Approve the rules first.';
  const state = runStore.get().state;
  if (state !== 'off' && state !== 'finished') return 'A run is still going. End it from the run bar first.';
  if (agentStore.get().conversation?.isRunning) return 'Wait for the agent to finish its turn.';
  const snap = await snapshot().catch(() => null);
  const problem = accountProblem(snap?.account ?? null, null);
  if (problem) return problem;
  openChart(setup.symbol, setup.focus);
  const chart = activeChart(workspace.get());
  if (!chart) return 'The run\'s tab could not be opened.';
  if (setup.context.length) await runAgentTool({ name: 'layout_set', args: { chartId: chart.id, focus: setup.focus, context: [...setup.context] } }).catch(() => undefined);
  const tab = workspace.get().tabs.find((candidate) => candidate.chartIds.includes(chart.id));
  const login = snap!.account!.login;
  patch({ isOn: true, login, symbol: setup.symbol, timeframe: setup.focus, chartIds: tab?.chartIds ?? [chart.id], openTickets: agentPositions(snap).map((position) => position.ticket), closedToday: [] });
  nowCache = await chartNow(setup.symbol);
  setLiveVenue(venue());
  await today();
  entry('decision', `Demo run set up on account ${login}: ${card.name}, ${setup.symbol} ${setup.focus}.`);
  markRunStarted(runId()!);
  await sendToAgent(readyMessage(card, setup, login));
  return null;
}

