import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { agentTools, examToolNames, studyToolNames, type AgentConversation, type AgentMessage, type AgentReply, type AgentToolCall, type AgentToolName, type AgentUsage } from '../shared/agent';
import { archiveTimeframes, type ArchiveTimeframe } from '../shared/bar-archive';
import { studyRunStates, studyStages, type ExamLog, type ScreenLog, type StudyRun, type StudyRunMarket, type StudyRunState } from '../shared/study';
import type { StudyDriver } from './agent-host';
import { AgentSession, studyInstructions } from './agent-loop';
import { pathPart } from './bar-archive-model';
import { JsonStore } from './json-store';

// A study run drives the agent through each market's stages unattended: the character notes, screen
// time a day per turn (in fresh sessions, so the context stays small), then measuring
// the tells and writing the book in one session, so the book is written from what was measured. The
// run is saved after every turn; one that was going when the app closed comes back paused, never
// restarted unattended.

export const studyRunMethods = ['study.run', 'study.start', 'study.pause', 'study.resume', 'study.cancel'] as const;

// Days per session: a chat model's earlier tool results are shortened by the session, but a CLI agent
// keeps and resends every reading, so measured live on Antigravity a second day in the same session
// cost 112,000 input tokens against 70,000 for the first; it gets a fresh session every day.
const CHAT_SESSION_DAYS = 10;
const CLI_SESSION_DAYS = 1;
const MAX_MARKETS = 12;
const MAX_DAYS = 80;
// More than an exam window's weekdays, so "all of them" can be asked for.
const MAX_EXAM_DAYS = 200;
const LOG_LINES = 300;
const REPLY_CHARS = 400;

export interface StudyHostDeps {
  readonly dir: string;
  readonly server: () => Promise<string>;
  // A driver for one session on the agent's current provider; calls made over MCP go through `track`.
  readonly driver: (track: (call: AgentToolCall, run: () => Promise<unknown>) => Promise<unknown>, tools: readonly AgentToolName[]) => Promise<StudyDriver>;
  readonly callTool: (call: AgentToolCall) => Promise<unknown>;
  readonly archived: (timeframe: ArchiveTimeframe) => Promise<readonly string[]>;
  readonly screen: (symbol: string, timeframe: ArchiveTimeframe) => Promise<ScreenLog | null>;
  readonly examLog: (symbol: string, timeframe: ArchiveTimeframe) => Promise<ExamLog | null>;
  readonly hasBook: (symbol: string, timeframe: ArchiveTimeframe) => Promise<boolean>;
  readonly isWindowReady: () => boolean;
  readonly send: (run: StudyRun) => void;
  readonly journal: (message: string) => void;
  readonly now?: () => number;
}

type Outcome = 'done' | 'limit' | 'stopped';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const nameOf = (market: { symbol: string; timeframe: ArchiveTimeframe }) => `${market.symbol} ${market.timeframe}`;
const stateOf = (key: StudyRunState) => studyRunStates.find((state) => state.key === key)!;
const dollars = (value: number) => `$${value.toFixed(2)}`;

const prompts = {
  profile: (name: string) => `Study ${name} from the bar archive. Read its book with book_read, then profile it with pair_profile, sort its days with day_shapes and compare it with related markets with market_relations. Write the book's character, shapes and relations notes with book_note, in your words, short and true to the measurements. Do not write setups yet. Finish with two lines on what kind of market it is.`,
  day: (name: string) => `Screen time on ${name}: study one day. Call study_day, read the day as you would live, commit at each decision with study_note kind "forecast", reveal with study_reveal, and at the close write the tell with study_note kind "tell". Then stop, and give the tell in one line.`,
  finish: (name: string) => `The study day on ${name} is still open. Carry on with study_day from where it stands and finish it with the tell.`,
  measure: (name: string) => `Screen time on ${name} is done for now. Read every tell with study_tells. Group the ones that say the same thing, and for each idea that comes up more than once write it as a condition and measure it on every archived day with study_measure, with study_modifiers for what confirms or cancels it. Most tells will not hold up, and that is the point: count each idea once, and do not rephrase a failed one to try again. Finish with the ideas that held up (q 0.10 or less, most periods agreeing) and those that did not.`,
  carryOn: 'Carry on where you stopped, and finish with what was asked.',
  examDay: (name: string) => `Exam on ${name}: decide one exam day. Call exam_day, decide at each open with exam_decide, and reveal with exam_reveal until the day is scored. Then stop, and say in one line what you decided and how it went.`,
  examFinish: (name: string) => `The exam day on ${name} is still open. Carry on with exam_day from where it stands until it is scored.`,
  book: (name: string) => `Write ${name}'s book from what held up: a book_setup for each idea that held up (it is measured again as it is written), and book_note for the summary (what the market is like and what to trade) and avoid (when not to trade). Leave out what did not hold up. Finish with the summary in a few lines.`,
};

// A stage taken a day per turn: which log counts its days, how many the run wants, and what to say.
interface DailyStage {
  readonly key: string;
  readonly noun: string;
  readonly counted: 'studied' | 'examined';
  readonly tools: readonly AgentToolName[];
  readonly target: (run: StudyRun) => number;
  readonly log: (deps: StudyHostDeps, symbol: string, timeframe: ArchiveTimeframe) => Promise<{ readonly days: readonly { readonly endedAt: number | null }[]; readonly plan: readonly unknown[] } | null>;
  readonly day: (name: string) => string;
  readonly finish: (name: string) => string;
}

const daily: Record<'screenTime' | 'exam', DailyStage> = {
  screenTime: { key: 'screenTime', noun: 'study day', counted: 'studied', tools: studyToolNames, target: (run) => run.days, log: (deps, symbol, timeframe) => deps.screen(symbol, timeframe), day: prompts.day, finish: prompts.finish },
  exam: { key: 'exam', noun: 'exam day', counted: 'examined', tools: examToolNames, target: (run) => run.examDays, log: (deps, symbol, timeframe) => deps.examLog(symbol, timeframe), day: prompts.examDay, finish: prompts.examFinish },
};

function parseRun(value: unknown): StudyRun | null {
  if (value === null) return null;
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.server !== 'string' || !Array.isArray(value.markets) || !studyRunStates.some((state) => state.key === value.state)) throw new Error('not a study run');
  return value as unknown as StudyRun;
}

function budgetOf(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !(value > 0)) throw new Error('The budget is an amount in dollars above 0, or none.');
  return value;
}

// What a reply did, for the run's log: each tool's summary, then the start of what the agent wrote.
function replyLines(message: AgentMessage | undefined): string[] {
  if (!message || message.role !== 'assistant') return [];
  const reply: AgentReply = message;
  const tools = reply.tools.map((tool) => (tool.state === 'failed' ? `${agentTools.find((item) => item.name === tool.name)?.title ?? tool.name} failed: ${tool.error ?? 'no reason given'}` : tool.summary ?? tool.name));
  // Replies are markdown; the log is plain text.
  const text = reply.text.replace(/\*\*|__|`|^#{1,6} |(?<=\s)#{1,6} /gm, '').replace(/\s+/g, ' ').trim();
  return [...tools, ...(text ? [text.length > REPLY_CHARS ? `${text.slice(0, REPLY_CHARS)}…` : text] : [])];
}

export class StudyHost {
  private run: StudyRun | null = null;
  private server: string | null = null;
  private store: JsonStore<StudyRun | null> | null = null;
  private session: { key: string; session: AgentSession; driver: StudyDriver } | null = null;
  private working: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private isCli = false;

  constructor(private readonly deps: StudyHostDeps) {}

  async handle(method: string, params: unknown): Promise<StudyRun | null> {
    await this.load();
    switch (method) {
      case 'study.run': return this.run;
      case 'study.start': return this.start(params);
      case 'study.pause': return this.pause();
      case 'study.resume': return this.resume(params);
      case 'study.cancel': return this.cancel();
      default: throw new Error(`${method} is not a study run method`);
    }
  }

  // Waits for the loop to settle and the run to be on disk; for tests and for quitting.
  async idle(): Promise<void> {
    while (this.working) await this.working;
    await this.saving;
  }

  shutdown(): void {
    this.closeSession();
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  // A run belongs to its server; while one is going it keeps it even if the account changes.
  private async load(): Promise<void> {
    if (this.run?.state === 'running') return;
    const server = await this.deps.server();
    if (server === this.server) return;
    this.server = server;
    this.store = new JsonStore<StudyRun | null>(path.join(this.deps.dir, pathPart(server), 'run.json'), parseRun, () => null);
    const saved = await this.store.load().catch((error: Error) => {
      this.deps.journal(`The study run could not be read and was set aside: ${error.message}`);
      return null;
    });
    this.run = saved?.state === 'running' ? { ...saved, state: 'paused', note: 'The app closed while this run was going. Resume to carry on where it stood.', current: null } : saved;
  }

  private async start(params: unknown): Promise<StudyRun> {
    if (this.run && !stateOf(this.run.state).isOver) throw new Error(this.run.state === 'running' ? 'A study run is already going.' : 'Resume or cancel the stopped run first.');
    const input = isRecord(params) ? params : {};
    const timeframe = archiveTimeframes.find((candidate) => candidate === input.timeframe) ?? (() => { throw new Error(`Choose a timeframe: ${archiveTimeframes.join(', ')}.`); })();
    const symbols = [...new Set((Array.isArray(input.symbols) ? input.symbols : []).filter((symbol): symbol is string => typeof symbol === 'string').map((symbol) => symbol.trim()).filter(Boolean))];
    if (!symbols.length) throw new Error('Name at least one archived market.');
    if (symbols.length > MAX_MARKETS) throw new Error(`A run studies up to ${MAX_MARKETS} markets.`);
    const archived = await this.deps.archived(timeframe);
    const missing = symbols.filter((symbol) => !archived.includes(symbol));
    if (missing.length) throw new Error(`${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not in the bar archive at ${timeframe}; download ${missing.length === 1 ? 'it' : 'them'} first.`);
    const days = typeof input.days === 'number' && Number.isInteger(input.days) && input.days >= 1 && input.days <= MAX_DAYS ? input.days : (() => { throw new Error(`Days of screen time are a whole number from 1 to ${MAX_DAYS}.`); })();
    const examDays = input.examDays === undefined ? 0 : typeof input.examDays === 'number' && Number.isInteger(input.examDays) && input.examDays >= 0 && input.examDays <= MAX_EXAM_DAYS ? input.examDays : (() => { throw new Error(`Exam days are a whole number from 0 to ${MAX_EXAM_DAYS}.`); })();
    const now = this.now();
    this.run = {
      id: randomUUID(),
      server: this.server!,
      markets: symbols.map((symbol) => ({ symbol, timeframe, stage: studyStages[0].key, studied: 0, examined: 0 })),
      days,
      examDays,
      budget: budgetOf(input.budget),
      state: 'running',
      note: null,
      agent: '',
      usage: { inputTokens: 0, outputTokens: 0, cost: null },
      current: null,
      log: [],
      startedAt: now,
      updatedAt: now,
    };
    this.deps.journal(`Study run started: ${symbols.join(', ')} at ${timeframe}, ${days} days of screen time each.`);
    this.update({});
    this.work();
    return this.run;
  }

  private pause(): StudyRun | null {
    if (this.run?.state !== 'running') return this.run;
    this.update({ state: 'paused', note: 'Paused.', current: null });
    this.session?.session.stop('Paused.');
    return this.run;
  }

  private resume(params: unknown): StudyRun | null {
    if (!this.run || !stateOf(this.run.state).canResume) return this.run;
    const budget = isRecord(params) && 'budget' in params ? budgetOf(params.budget) : this.run.budget;
    this.update({ state: 'running', note: null, budget });
    this.work();
    return this.run;
  }

  private cancel(): StudyRun | null {
    if (!this.run || stateOf(this.run.state).isOver) return this.run;
    this.update({ state: 'cancelled', note: null, current: null });
    this.session?.session.stop('Cancelled.');
    return this.run;
  }

  // One loop at a time: a resume waits for a paused loop to finish closing.
  private work(): void {
    const next = (this.working ?? Promise.resolve()).then(() => this.loop()).catch((error: Error) => {
      this.update({ state: 'failed', note: error.message, current: null });
    }).finally(() => {
      if (this.working === next) this.working = null;
    });
    this.working = next;
  }

  private async loop(): Promise<void> {
    try {
      while (this.run?.state === 'running') {
        const index = this.run.markets.findIndex((market) => market.stage !== null);
        if (index < 0) {
          this.update({ state: 'finished', current: null });
          this.deps.journal(`Study run finished: ${this.run.markets.map(nameOf).join(', ')}.`);
          break;
        }
        await this.step(index);
      }
    } finally {
      this.closeSession();
    }
  }

  private async step(index: number): Promise<void> {
    const market = this.run!.markets[index];
    const name = nameOf(market);
    switch (market.stage) {
      case 'profile':
        if (await this.ask(index, `${index}|profile`, prompts.profile(name)) !== 'stopped') this.advance(index);
        return;
      case 'screenTime': return this.dayStage(index, daily.screenTime);
      case 'measure': {
        let outcome = await this.ask(index, `${index}|consolidate`, prompts.measure(name));
        if (outcome === 'limit') outcome = await this.ask(index, `${index}|consolidate`, prompts.carryOn);
        if (outcome !== 'stopped') this.advance(index);
        return;
      }
      case 'book':
        if (await this.ask(index, `${index}|consolidate`, prompts.book(name)) !== 'stopped') this.advance(index);
        return;
      case 'exam':
        if (!this.run!.examDays || !await this.deps.hasBook(market.symbol, market.timeframe)) {
          if (this.run!.examDays) this.log(name, 'No book to examine, so the exam was left out.');
          this.advance(index);
          return;
        }
        return this.dayStage(index, daily.exam);
      case null: return;
    }
  }

  // One day per turn, of screen time or of the exam; a day the agent leaves open is asked to finish once.
  private async dayStage(index: number, stage: DailyStage): Promise<void> {
    const market = this.run!.markets[index];
    const name = nameOf(market);
    const finished = async () => {
      const log = await stage.log(this.deps, market.symbol, market.timeframe);
      return { count: log?.days.filter((day) => day.endedAt !== null).length ?? 0, planned: log?.plan.length ?? Infinity };
    };
    const before = await finished();
    this.setMarket(index, { [stage.counted]: before.count });
    if (before.count >= Math.min(stage.target(this.run!), before.planned)) {
      this.advance(index);
      return;
    }
    const key = `${index}|${stage.key}|${Math.floor(before.count / (this.isCli ? CLI_SESSION_DAYS : CHAT_SESSION_DAYS))}`;
    // The count is read after every turn, even one that ends the run (a spent budget, a pause).
    const dayTurn = async (prompt: string) => {
      const outcome = await this.ask(index, key, prompt, stage.tools);
      const after = await finished();
      this.setMarket(index, { [stage.counted]: after.count });
      return { outcome, isDone: after.count > before.count };
    };
    const first = await dayTurn(stage.day(name));
    if (first.isDone || first.outcome === 'stopped') return;
    const second = await dayTurn(stage.finish(name));
    if (second.isDone || second.outcome === 'stopped') return;
    this.update({ state: 'failed', note: `${name}: the agent left ${stage.noun} ${before.count + 1} unfinished twice. Resume to try again, or choose another model.`, current: null });
  }

  private log(market: string, text: string): void {
    this.update({ log: [...this.run!.log, { time: this.now(), market, text }].slice(-LOG_LINES) });
  }

  private async ask(index: number, key: string, text: string, tools: readonly AgentToolName[] = studyToolNames): Promise<Outcome> {
    if (!this.deps.isWindowReady()) {
      this.update({ state: 'paused', note: 'The OpenTerm5 window is not ready (it may be reloading), and the study tools run there. Resume once it is back.', current: null });
      return 'stopped';
    }
    const { session, driver } = await this.sessionFor(key, tools);
    if (this.run?.state !== 'running') return 'stopped';
    const name = nameOf(this.run.markets[index]);
    const before = session.view().usage;
    this.update({ agent: driver.label, current: 'Waiting for the agent' });
    await session.send(text, null, driver.driver, driver.label);
    const view = session.view();
    this.record(name, before, view);
    if (this.run?.state !== 'running') return 'stopped';
    if (view.error?.startsWith('Stopped after')) return 'limit';
    if (view.error) {
      this.update({ state: 'failed', note: `${name}: ${view.error}`, current: null });
      return 'stopped';
    }
    const { budget, usage } = this.run;
    if (budget !== null && usage.cost !== null && usage.cost >= budget) {
      this.update({ state: 'paused', note: `Paused: ${dollars(usage.cost)} of the ${dollars(budget)} budget is spent. Resume with a higher budget to carry on.`, current: null });
      return 'stopped';
    }
    return 'done';
  }

  // The turn's usage added to the run's, and what it did to the log.
  private record(name: string, before: AgentUsage, view: AgentConversation): void {
    const after = view.usage;
    const { usage, log } = this.run!;
    const cost = after.cost === null ? usage.cost : (usage.cost ?? 0) + after.cost - (before.cost ?? 0);
    const time = this.now();
    const lines = replyLines(view.messages.at(-1)).map((text) => ({ time, market: name, text }));
    this.update({ usage: { inputTokens: usage.inputTokens + after.inputTokens - before.inputTokens, outputTokens: usage.outputTokens + after.outputTokens - before.outputTokens, cost }, log: [...log, ...lines].slice(-LOG_LINES), current: null });
  }

  private async sessionFor(key: string, tools: readonly AgentToolName[]): Promise<{ session: AgentSession; driver: StudyDriver }> {
    if (this.session?.key === key) return this.session;
    this.closeSession();
    const holder: { session?: AgentSession } = {};
    const driver = await this.deps.driver((call, run) => (holder.session ? holder.session.trackTool(call, run) : run()), tools);
    this.isCli = driver.driver.kind === 'cli';
    holder.session = new AgentSession({ instructions: studyInstructions, tools, callTool: this.deps.callTool, emit: (conversation) => this.follow(conversation) });
    this.session = { key, session: holder.session, driver };
    return this.session;
  }

  private closeSession(): void {
    this.session?.session.stop();
    this.session?.driver.dispose();
    this.session = null;
  }

  // What the agent is doing now, from the reply as it streams: shown, not saved.
  private follow(conversation: AgentConversation): void {
    if (this.run?.state !== 'running') return;
    const reply = conversation.messages.at(-1);
    if (!reply || reply.role !== 'assistant' || !reply.isStreaming) return;
    const running = [...reply.tools].reverse().find((tool) => tool.state === 'running');
    const current = running ? agentTools.find((tool) => tool.name === running.name)?.activity ?? running.name : 'Writing';
    if (current === this.run.current) return;
    this.run = { ...this.run, current };
    this.deps.send(this.run);
  }

  private advance(index: number): void {
    const stage = this.run!.markets[index].stage;
    const next = studyStages[studyStages.findIndex((candidate) => candidate.key === stage) + 1]?.key ?? null;
    this.setMarket(index, { stage: next });
  }

  private setMarket(index: number, patch: Partial<StudyRunMarket>): void {
    const markets = this.run!.markets.map((market, at) => (at === index ? { ...market, ...patch } : market));
    this.update({ markets });
  }

  private update(patch: Partial<StudyRun>): void {
    if (!this.run) return;
    this.run = { ...this.run, ...patch, updatedAt: this.now() };
    if (this.store) this.saving = this.store.save(this.run).catch((error: Error) => this.deps.journal(`The study run could not be saved: ${error.message}`));
    this.deps.send(this.run);
  }
}
