import { activeBacktest, backtest, backtestSettled } from '../backtest/runtime';
import { formatTime } from '../format';
import { timeframeSeconds } from '../mt5-timeframes';
import { replayInterval, stepReplay } from '../replay';
import { replay } from '../replay-session';
import { session } from '../session';
import { Store } from '../store';
import { checkWatches, isWake, restoreWatches, watchedPrices, watchProximity, watchStore, type Wake, type WatchedName } from '../watch/run-watches';
import type { Watch } from '../watch/watch-model';
import { agentStore, sendToAgent } from './agent';
import { autoPace, paceDelay, type RunPace, type RunSpeed } from './run-pace';
import { wakePacket } from './wake-packet';

// A backtest run: once the agent has set up a backtest and its watches and called run_start, the app
// plays the replay on the charts at the user's speed and, when something wakes it, sends the agent a
// wake message in the chat. The agent reads, acts and sets new watches; when its turn ends the replay
// plays on. A question to the user, a pause or the end of the period stops it there. The run is saved,
// and comes back paused after a restart.

// Declaration order is the order a run moves through.
export const runStates = [
  { key: 'off', label: 'No run', tone: 'idle' },
  { key: 'thinking', label: 'Thinking', tone: 'running' },
  { key: 'playing', label: 'Waiting for a setup', tone: 'ok' },
  { key: 'asking', label: 'Needs your answer', tone: 'paused' },
  { key: 'paused', label: 'Paused', tone: 'idle' },
  { key: 'finished', label: 'Finished', tone: 'ok' },
] as const;

export type RunStateKey = (typeof runStates)[number]['key'];

export interface RunQuestion {
  readonly text: string;
  readonly choices: readonly string[];
}

export interface RunState {
  // A backtest's replay, or a demo account traded live (demo.ts).
  readonly kind: 'backtest' | 'demo';
  readonly state: RunStateKey;
  readonly note: string | null;
  readonly memory: string;
  readonly wakes: number;
  readonly until: number | null;
  readonly budget: number | null;
  readonly queued: string | null;
  // The run's own spend, from what its conversation has cost since it began; the budget is held
  // against this, not the conversation's whole cost (reading a source and writing the card).
  readonly spent: number;
  readonly lastCost: number | null;
  // What "Add and resume" adds: the budget the run started with.
  readonly budgetStep: number | null;
  readonly conversationId: string | null;
  // Whether a new trading day wakes the agent too.
  readonly isDaily: boolean;
  // Auto, or a fixed speed the user chose; and what auto is reading now.
  readonly speed: RunSpeed;
  readonly pace: RunPace['key'] | null;
  // The trades closed when the agent last looked, to tell it of the ones since.
  readonly tradesSeen: number;
  readonly question: RunQuestion | null;
  readonly startedAt: number | null;
  readonly sessionId: string | null;
  // The watches when the run was last saved, to bring back with it.
  readonly watches: readonly Watch[];
  // The prices those watches, and earlier ones, read from the bars.
  readonly levels: readonly WatchedName[];
}

const STORAGE_KEY = 'openterm.agentRun.v1';
const MAX_WAKES = 400;
const MEMORY_CHARS = 1500;
const FRAME_EVERY = 8;
const RESUME_DELAY_MS = 400;

const idle: RunState = { kind: 'backtest', state: 'off', note: null, memory: '', wakes: 0, until: null, budget: null, queued: null, spent: 0, lastCost: null, budgetStep: null, conversationId: null, isDaily: false, speed: 'auto', pace: null, tradesSeen: 0, question: null, startedAt: null, sessionId: null, watches: [], levels: [] };

function restored(): RunState {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<RunState> | null;
    if (!saved || saved.state === 'off' || typeof saved.sessionId !== 'string') return idle;
    const pausedNote = saved.kind === 'demo' ? 'Paused when OpenTerm5 closed; resume the run to trade on demo again.' : 'Paused when OpenTerm5 closed; resume the backtest, then the run.';
    return { ...idle, ...saved, state: saved.state === 'finished' ? 'finished' : 'paused', queued: null, note: saved.state === 'finished' ? saved.note ?? null : pausedNote };
  } catch {
    return idle;
  }
}

export const runStore = new Store<RunState>(typeof localStorage === 'undefined' ? idle : restored());

runStore.subscribe(() => {
  try {
    const state = runStore.get();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, queued: null }));
  } catch {
    // Saving the run is a convenience; it runs without it.
  }
});

const run = () => runStore.get();
const patch = (next: Partial<RunState>) => runStore.set(next);
const current = () => activeBacktest(backtest.get()) ?? null;
const isAgentBusy = () => !!agentStore.get().conversation?.isRunning;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

export class RunError extends Error {}

// A demo run's venue plugs in here (demo.ts registers it), so backtests and demo runs share one host:
// its states, questions, budget, wake messages and reports. The driver brings the clock, the waiting
// for new bars, the account's checks and the wake text.
export interface LiveDriver {
  // The demo run set up from an approved card, or null.
  readonly id: () => string | null;
  readonly clock: () => number | null;
  readonly play: () => Promise<void>;
  readonly stop: () => void;
  readonly problem: () => Promise<string | null>;
  readonly wakeText: (wake: Wake, number: number) => string;
}

let liveDriver: LiveDriver | null = null;

export function registerLiveDriver(driver: LiveDriver): void {
  liveDriver = driver;
}

// What run_start would start on: the demo run set up, or the backtest open.
export const runTargetId = (): string | null => liveDriver?.id() ?? current()?.id ?? null;

// run_start: called during the agent's turn; the replay starts once that turn ends.
export function startRun(options: { until: number | null; budget: number | null; isDaily: boolean }): RunState {
  const liveId = liveDriver?.id() ?? null;
  if (liveDriver && liveId) {
    const now = liveDriver.clock();
    if (now === null) throw new RunError('The live feed has no bars yet; try again in a moment.');
    if (options.until !== null && options.until <= now) throw new RunError('until must be after the clock now.');
    const conversation = agentStore.get().conversation;
    patch({ ...idle, kind: 'demo', state: 'thinking', sessionId: liveId, startedAt: now, until: options.until, budget: options.budget, budgetStep: options.budget, lastCost: conversation?.usage.cost ?? null, conversationId: conversation?.id ?? null, isDaily: options.isDaily, speed: run().speed, memory: run().sessionId === liveId ? run().memory : '' });
    if (!isAgentBusy()) playSoon();
    return run();
  }
  const item = current();
  const time = replay.get().session?.time ?? null;
  if (!item || time === null) throw new RunError('Start a backtest first (backtest_start), then set watches, then run_start.');
  const until = options.until ?? item.endTime;
  if (until !== null && until <= time) throw new RunError('until must be after the backtest clock.');
  const conversation = agentStore.get().conversation;
  patch({ ...idle, state: 'thinking', sessionId: item.id, startedAt: time, until, budget: options.budget, budgetStep: options.budget, lastCost: conversation?.usage.cost ?? null, conversationId: conversation?.id ?? null, isDaily: options.isDaily, speed: run().speed, tradesSeen: item.book.trades.length, memory: run().sessionId === item.id ? run().memory : '' });
  if (!isAgentBusy()) playSoon();
  return run();
}

// Notes written before run_start belong to the run about to start on this backtest.
export function setRunNote(text: string): string {
  const memory = text.trim().slice(0, MEMORY_CHARS);
  patch({ memory, ...(run().state === 'off' ? { sessionId: runTargetId() } : {}) });
  return memory;
}

// ask_user: the question shows in the panel; the run waits for the answer once the turn ends.
export function askUser(question: RunQuestion): void {
  patch({ question: { text: question.text.trim(), choices: question.choices.map((choice) => choice.trim()).filter(Boolean).slice(0, 6) } });
}

export function pauseRun(): void {
  if (run().state === 'playing' || run().state === 'thinking') patch({ state: 'paused', note: null });
}

export async function resumeRun(): Promise<void> {
  const state = run();
  if (state.state !== 'paused') return;
  if (state.kind === 'demo') {
    const problem = liveDriver && liveDriver.id() === state.sessionId ? await liveDriver.problem() : 'Start the demo run again from its setup card.';
    if (problem) {
      patch({ note: problem });
      return;
    }
    if ((state.watches.length || state.levels.length) && !watchStore.get().watches.length) await restoreWatches(state.watches, state.levels);
    patch({ note: null, state: isAgentBusy() ? 'thinking' : 'playing' });
    if (!isAgentBusy()) void play();
    return;
  }
  const item = current();
  if (!item || item.id !== state.sessionId) {
    patch({ note: 'Resume this run\'s backtest first (Backtest > its session), then the run.' });
    return;
  }
  if ((state.watches.length || state.levels.length) && !watchStore.get().watches.length) await restoreWatches(state.watches, state.levels);
  patch({ note: null, state: isAgentBusy() ? 'thinking' : 'playing' });
  if (!isAgentBusy()) void play();
}

export function stopRun(): void {
  if (run().kind === 'demo') liveDriver?.stop();
  patch({ ...idle, memory: run().memory });
}

// What the user types during a run: an answer clears the question, a message while the replay plays
// pauses it for the agent's reply, and one while the agent is answering waits for its turn to end.
export async function sendDuringRun(text: string): Promise<boolean> {
  const state = run();
  if (state.state === 'off' || state.state === 'finished' || state.state === 'paused') {
    // An answer to a question asked outside a run (while the strategy is being written) settles it.
    if (state.question && state.state !== 'paused') patch({ question: null });
    return sendToAgent(text);
  }
  if (isAgentBusy()) {
    patch({ queued: text });
    return true;
  }
  patch({ state: 'thinking', question: null });
  return sendToAgent(text);
}

function wakeFor(wake: Wake): string {
  if (run().kind === 'demo' && liveDriver) return liveDriver.wakeText(wake, run().wakes + 1);
  const item = current()!;
  const symbol = session.get().symbols[item.symbol];
  return wakePacket({
    number: run().wakes + 1,
    time: replay.get().session?.time ?? 0,
    startedAt: run().startedAt ?? 0,
    until: run().until,
    fired: wake.fired.map((firing) => ({ id: firing.watch.id, name: firing.watch.name, when: firing.watch.when, note: firing.watch.note, time: firing.time, values: firing.values })),
    expired: wake.expired.map((watch) => `${watch.id} "${watch.name}" (${watch.expires})`),
    events: wake.events,
    book: item.book,
    closed: item.book.trades.slice(run().tradesSeen),
    watches: watchStore.get().watches,
    levels: watchedPrices(),
    memory: run().memory,
    digits: symbol?.digits ?? 5,
    currency: item.currency,
    format: (time) => formatTime(time, false),
  });
}

export function setRunSpeed(speed: RunSpeed): void {
  patch({ speed });
}

// The delay before the next step: auto reads whether a trade is open and how near price is to a
// watched level; the pace is kept in the store only when it changes, for the run bar.
function stepDelay(clock: number): number {
  const item = current();
  const pace = autoPace({ hasPosition: !!item?.book.positions.length, proximity: watchProximity(clock)?.atrs ?? null });
  if (run().pace !== pace.key) patch({ pace: pace.key });
  const step = replayInterval();
  const stepsPerBar = item && step ? timeframeSeconds(item.timeframe) / timeframeSeconds(step) : 1;
  return paceDelay(run().speed, pace, stepsPerBar);
}

// Plays the backtest on at a pace a person can follow until something wakes the agent, the period ends, or
// the run is paused or stopped.
async function play(): Promise<void> {
  if (run().kind === 'demo') {
    await liveDriver?.play();
    return;
  }
  const before = current()?.book;
  if (!before || run().state !== 'playing') return;
  for (let step = 0; run().state === 'playing'; step++) {
    const clock = replay.get().session?.time ?? null;
    const until = run().until;
    if (clock === null || replay.get().session?.isFinished || !current()) {
      patch({ state: 'finished', note: replay.get().session?.notice ?? 'Reached the end of the backtest.' });
      return;
    }
    if (until !== null && clock >= until) {
      patch({ state: 'finished', note: `Reached ${formatTime(until, false)}.` });
      return;
    }
    stepReplay();
    if (replay.get().session?.time === clock) {
      patch({ state: 'finished', note: 'The bar history ended.' });
      return;
    }
    await backtestSettled();
    const wake = await checkWatches(before, { isDaily: run().isDaily });
    if (run().state !== 'playing') return;
    if (isWake(wake)) {
      await sendWake(wake);
      return;
    }
    const delay = stepDelay(replay.get().session?.time ?? clock);
    if (delay >= 16) await wait(delay);
    else if (step % FRAME_EVERY === FRAME_EVERY - 1) await nextFrame();
  }
}

export async function sendWake(wake: Wake): Promise<void> {
  const state = run();
  if (state.wakes >= MAX_WAKES) {
    patch({ state: 'paused', note: `Paused after ${MAX_WAKES} wakes; resume to carry on.` });
    return;
  }
  if (isBudgetSpent(state)) {
    patch({ state: 'paused', note: `Paused: the run has cost $${state.spent.toFixed(2)}, its budget is $${state.budget!.toFixed(2)}.` });
    return;
  }
  const text = wakeFor(wake);
  patch({ state: 'thinking', wakes: state.wakes + 1, tradesSeen: current()?.book.trades.length ?? state.tradesSeen, watches: watchStore.get().watches, levels: watchStore.get().levels });
  const isSent = await sendToAgent(text, { isWake: true, isDemo: state.kind === 'demo' });
  if (!isSent) patch({ state: 'paused', note: 'The wake could not be sent to the agent; resume to try again.' });
}

// A question asked while the strategy was being written belongs to that conversation; a new chat,
// or the fresh one the app opens at start, leaves it behind. A running or paused run keeps its own.
let conversationId: string | null = null;
agentStore.subscribe(() => {
  const id = agentStore.get().conversation?.id ?? null;
  if (id === conversationId) return;
  conversationId = id;
  const state = run();
  if (state.question && (state.state === 'off' || state.state === 'finished')) patch({ question: null });
});

// The run's spend grows with its conversation's cost. After a restart the run goes on in a fresh
// conversation, whose cost then counts from where it stands.
agentStore.subscribe(() => {
  const state = run();
  const conversation = agentStore.get().conversation;
  const cost = conversation?.usage.cost ?? null;
  if (state.state === 'off' || state.state === 'finished' || !conversation || cost === null) return;
  if (conversation.id !== state.conversationId || state.lastCost === null) patch({ conversationId: conversation.id, lastCost: cost });
  else if (cost > state.lastCost) patch({ spent: state.spent + cost - state.lastCost, lastCost: cost });
});

export const isBudgetSpent = (state: RunState) => state.budget !== null && state.spent >= state.budget;

// A run paused at its budget goes on with the amount it started with added.
export async function addRunBudget(): Promise<void> {
  const state = run();
  if (state.state !== 'paused' || state.budget === null || state.budgetStep === null) return;
  patch({ budget: state.budget + state.budgetStep, note: null });
  await resumeRun();
}

// When the agent's turn ends: a queued message goes first, a question waits for its answer, and
// otherwise the replay plays on.
let wasBusy = false;
agentStore.subscribe(() => {
  const isBusy = isAgentBusy();
  if (wasBusy === isBusy) return;
  wasBusy = isBusy;
  const state = run();
  if (isBusy || state.state !== 'thinking') return;
  patch({ watches: watchStore.get().watches, levels: watchStore.get().levels });
  if (state.queued) {
    const text = state.queued;
    patch({ queued: null });
    void sendToAgent(text);
    return;
  }
  if (state.question) {
    patch({ state: 'asking' });
    return;
  }
  playSoon();
});

// The replay resumes a moment after the agent's turn, so its last drawings settle first.
function playSoon(): void {
  setTimeout(() => {
    if (run().state !== 'thinking' || isAgentBusy()) return;
    patch({ state: 'playing' });
    void play();
  }, RESUME_DELAY_MS);
}

// A run ends with its backtest.
backtest.subscribe(() => {
  const state = run();
  if (state.state !== 'off' && state.state !== 'paused' && state.state !== 'finished' && backtest.get().activeId !== state.sessionId) patch({ state: 'paused', note: 'Paused: its backtest is no longer running.' });
});
