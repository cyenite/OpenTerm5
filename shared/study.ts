import type { AgentUsage } from './agent';
import type { ArchiveTimeframe } from './bar-archive';

// A book holds what the study learned about one market: notes in the agent's words, and setups whose
// numbers were measured by the study tools when they were written, never typed by the agent.

// Declaration order is the order a book is read in.
export const bookSections = [
  { key: 'summary', label: 'Summary' },
  { key: 'character', label: 'Character' },
  { key: 'shapes', label: 'Day shapes' },
  { key: 'relations', label: 'Related markets' },
  { key: 'avoid', label: 'When not to trade' },
] as const;

export type BookSection = (typeof bookSections)[number]['key'];

export const setupStates = [
  { key: 'candidate', label: 'Candidate' },
  { key: 'retired', label: 'Retired' },
] as const;

export type SetupState = (typeof setupStates)[number]['key'];

export interface BookNote {
  readonly section: BookSection;
  readonly text: string;
  readonly updatedAt: number;
}

// What a measurement found, as the tool computed it. `value` is the then rate, the then mean or the
// average R; `q` is among every test on the market when it was measured.
export interface SetupEvidence {
  readonly metric: 'rate' | 'mean' | 'R' | 'events';
  readonly days: number;
  readonly events: number;
  readonly tests: number;
  readonly value: number | null;
  readonly low: number | null;
  readonly high: number | null;
  readonly p: number | null;
  readonly q: number | null;
  readonly agreeing: number;
  readonly periods: number;
  readonly measuredAt: number;
  readonly text: string;
}

export interface BookModifier {
  readonly condition: string;
  readonly note: string;
  // The modifier study's line for this condition, with its q at the time.
  readonly q: number | null;
  readonly text: string;
}

export const MAX_HOLD_DAYS = 20;

// How a trade leaves, in the words every reading of a setup uses.
export const exitWords = (holdDays: number) => (holdDays ? `held up to ${holdDays} trading ${holdDays === 1 ? 'day' : 'days'} after entry, out by that day's last bar` : "out by the day's last bar");

export interface BookSetup {
  readonly name: string;
  readonly description: string;
  readonly when: string;
  readonly then: string | null;
  readonly side: 'long' | 'short' | null;
  readonly stop: string | null;
  readonly target: string | null;
  // Spread and commission per trade, in price, as measured; the exam trades with the same.
  readonly cost: number;
  // Trading days a trade may be held after the day it enters; 0 is a day trade.
  readonly holdDays: number;
  readonly state: SetupState;
  // Why the app retired it, in words the agent may read (no live numbers).
  readonly retiredBecause: string | null;
  readonly addedAt: number;
  readonly updatedAt: number;
  readonly evidence: SetupEvidence;
  readonly modifiers: readonly BookModifier[];
}

// How a setup has done since it was written into the book, and whether that record has drifted from
// what the study measured toward no edge. Declaration order is from the best to the least known.
export const decayStates = [
  { key: 'steady', label: 'Holding up' },
  { key: 'drifting', label: 'Drifting' },
  { key: 'thin', label: 'Too few live events' },
  { key: 'noEdge', label: 'No edge in the study' },
] as const;

export type DecayState = (typeof decayStates)[number]['key'];

export interface SetupLive {
  readonly name: string;
  readonly metric: 'rate' | 'mean' | 'R';
  // The first trading day counted: the day after the setup was written.
  readonly since: number;
  readonly days: number;
  readonly events: number;
  readonly value: number | null;
  readonly expected: number | null;
  // What no edge would be: the all-days rate, or 0.
  readonly reference: number | null;
  readonly statistic: number;
  readonly state: DecayState;
}

// The exam: the last EXAM_DAYS of a market's history, locked the first time a study tool touches the
// market. No study tool reads a bar from `examFrom` on; only the exam does.
export const EXAM_DAYS = 182;

export interface ExamLock {
  readonly symbol: string;
  // A trading day: days since 1970-01-01 of its New York date.
  readonly examFrom: number;
  readonly lockedAt: number;
}

// How a setup did on the exam months against the study months. Declaration order runs from best to worst.
export const examVerdicts = [
  { key: 'held', label: 'Held' },
  { key: 'unclear', label: 'Not confirmed' },
  { key: 'failed', label: 'Did not hold' },
  { key: 'noEdge', label: 'No edge in the study' },
  { key: 'thin', label: 'Too few events' },
] as const;

export type ExamVerdict = (typeof examVerdicts)[number]['key'];

export interface ExamSide {
  readonly days: number;
  readonly events: number;
  // The then rate, the then mean or the average R; with a 95% interval.
  readonly value: number | null;
  readonly low: number | null;
  readonly high: number | null;
  // What the value is judged against: the all-days rate, or 0 for a mean and for R.
  readonly reference: number | null;
  readonly p: number | null;
}

export interface ExamSetupResult {
  readonly name: string;
  readonly metric: 'rate' | 'mean' | 'R';
  readonly study: ExamSide;
  readonly exam: ExamSide;
  readonly verdict: ExamVerdict;
}

// Every trade setup that was a discovery, traded as written on the exam months: the mechanical book.
export interface ExamPortfolio {
  readonly setups: number;
  readonly trades: number;
  readonly totalR: number;
  readonly averageR: number | null;
  // A 95% bootstrap interval on the average R.
  readonly low: number | null;
  readonly high: number | null;
  readonly winRate: number | null;
  readonly maxDrawdownR: number;
}

export interface BookExam {
  readonly ranAt: number;
  readonly examFrom: number;
  readonly firstDay: number | null;
  readonly lastDay: number | null;
  // The book as it stood: an exam of an older book says so.
  readonly bookUpdatedAt: number;
  readonly setups: readonly ExamSetupResult[];
  readonly portfolio: ExamPortfolio | null;
}

export interface StudyBook {
  readonly server: string;
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly notes: readonly BookNote[];
  readonly setups: readonly BookSetup[];
  // For the user only: never in what the agent reads of the book, so the book is not tuned to its exam.
  readonly exams: readonly BookExam[];
  // Notify the user when one of its setups arms on a live bar.
  readonly isWatched: boolean;
  // Each re-study keeps the book as it stood and starts the next version.
  readonly version: number;
}

// Screen time: study days served one step at a time, blind (as "Pair A", prices rebased, dates hidden)
// or named for the recognition check. Declaration order is the order of a study day.
export const screenSteps = [
  { key: 'londonOpen', label: 'London open', isDecision: true },
  { key: 'newYorkOpen', label: 'New York open', isDecision: true },
  { key: 'close', label: 'Close', isDecision: false },
] as const;

export type ScreenStep = (typeof screenSteps)[number]['key'];
export type ScreenDecision = Extract<(typeof screenSteps)[number], { isDecision: true }>['key'];

// Where the day closes from the decision, in the day's ATR. Declaration order is the order odds are given in.
export const screenOutcomes = [
  { key: 'up', label: 'Up' },
  { key: 'flat', label: 'Flat' },
  { key: 'down', label: 'Down' },
] as const;

export type ScreenOutcome = (typeof screenOutcomes)[number]['key'];
export type ScreenOdds = Readonly<Record<ScreenOutcome, number>>;

// A forecast made at a decision, scored once the day is revealed.
export interface ScreenForecast {
  readonly step: ScreenDecision;
  readonly odds: ScreenOdds;
  readonly plan: string;
  readonly madeAt: number;
  readonly outcome: ScreenOutcome | null;
  // The day's close minus the price at the decision, in the day's ATR.
  readonly move: number | null;
  readonly brier: number | null;
  readonly baseBrier: number | null;
}

export interface ScreenDay {
  // The trading day, as days since 1970-01-01 of its New York date; never shown on a blind day.
  readonly day: number;
  readonly isNamed: boolean;
  readonly step: ScreenStep;
  readonly forecasts: readonly ScreenForecast[];
  readonly tell: string | null;
  readonly startedAt: number;
  readonly endedAt: number | null;
}

export interface ScreenPeer {
  readonly symbol: string;
  readonly correlation: number;
}

export interface ScreenPlanDay {
  readonly day: number;
  readonly isNamed: boolean;
}

// One market's screen time: the sample and exam window fixed when it began, and the days studied in
// the sample's order (the last may still be open).
export interface ScreenLog {
  readonly server: string;
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
  // The exam window's first day: no study day is drawn from it or after it.
  readonly examFrom: number;
  readonly peers: readonly ScreenPeer[];
  // Each decision's outcome shares over the study window: the forecast of someone with no read at all.
  readonly baseRates: Readonly<Record<ScreenDecision, ScreenOdds>>;
  readonly plan: readonly ScreenPlanDay[];
  readonly days: readonly ScreenDay[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

// The agent's exam: every exam day served blind in date order, decided at each decision with the book
// as it stands at that bar, scored from the bars after it.
export interface ExamTradeOrder {
  readonly side: 'long' | 'short';
  // Prices as the agent saw them: rebased so the day opened at 100.
  readonly stop: number;
  readonly target: number | null;
}

export interface ExamDecision {
  readonly step: ScreenDecision;
  readonly odds: ScreenOdds;
  readonly plan: string;
  // Mechanical-book setups to take if they arm before the next decision.
  readonly take: readonly string[];
  // An off-book trade, entered at the next bar's open and out by the day's last bar.
  readonly trade: ExamTradeOrder | null;
  readonly madeAt: number;
  readonly outcome: ScreenOutcome | null;
  readonly move: number | null;
  readonly brier: number | null;
  readonly baseBrier: number | null;
  readonly tradeR: number | null;
}

// A mechanical-book trade that armed after the first decision: the agent took it or passed.
export interface ExamBookTrade {
  readonly setup: string;
  readonly decision: ScreenDecision;
  readonly r: number;
  readonly isTaken: boolean;
}

export interface ExamDay {
  readonly day: number;
  readonly step: ScreenStep;
  // The price at each decision as served (rebased), to check an off-book stop is on the right side.
  readonly prices: Partial<Readonly<Record<ScreenDecision, number>>>;
  readonly decisions: readonly ExamDecision[];
  readonly bookTrades: readonly ExamBookTrade[];
  readonly startedAt: number;
  readonly endedAt: number | null;
}

export interface ExamLog {
  readonly server: string;
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
  readonly examFrom: number;
  // The book examined: a changed book starts a new exam.
  readonly bookUpdatedAt: number;
  readonly mechanical: readonly string[];
  readonly peers: readonly ScreenPeer[];
  // Each decision's outcome shares over the study's days, for the forecasts' Brier scores.
  readonly baseRates: Readonly<Record<ScreenDecision, ScreenOdds>>;
  readonly plan: readonly number[];
  readonly days: readonly ExamDay[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

// A market the study has a book or screen time for.
export interface StudyMarketSummary {
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
  readonly updatedAt: number;
  readonly setups: number;
  readonly discoveries: number;
  readonly studied: number;
  readonly planned: number;
  readonly isWatched: boolean;
}

export interface LedgerEntry {
  readonly market: string;
  readonly question: string;
  readonly then: number | null;
  readonly trade: number | null;
}

// A study run: the app drives the agent through each market's stages, unattended. Declaration order
// is the order a market goes through them.
export const studyStages = [
  { key: 'profile', label: 'Character' },
  { key: 'screenTime', label: 'Screen time' },
  { key: 'measure', label: 'Measuring the tells' },
  { key: 'book', label: 'Writing the book' },
  { key: 'exam', label: 'The exam' },
] as const;

export type StudyStage = (typeof studyStages)[number]['key'];

export const studyRunStates = [
  { key: 'running', label: 'Running', canResume: false, isOver: false },
  { key: 'paused', label: 'Paused', canResume: true, isOver: false },
  { key: 'failed', label: 'Stopped by an error', canResume: true, isOver: false },
  { key: 'finished', label: 'Finished', canResume: false, isOver: true },
  { key: 'cancelled', label: 'Cancelled', canResume: false, isOver: true },
] as const;

export type StudyRunState = (typeof studyRunStates)[number]['key'];

export interface StudyRunMarket {
  readonly symbol: string;
  readonly timeframe: ArchiveTimeframe;
  // The stage it is at; null once it has been through them all.
  readonly stage: StudyStage | null;
  readonly studied: number;
  readonly examined: number;
}

export interface StudyRunLine {
  readonly time: number;
  readonly market: string;
  readonly text: string;
}

export interface StudyRun {
  readonly id: string;
  readonly server: string;
  readonly markets: readonly StudyRunMarket[];
  // Days of screen time each market should have studied when its run moves on.
  readonly days: number;
  // Exam days the agent should have decided; 0 leaves the agent's exam out.
  readonly examDays: number;
  // US dollars; null for no limit.
  readonly budget: number | null;
  readonly state: StudyRunState;
  // Why it paused or stopped.
  readonly note: string | null;
  readonly agent: string;
  readonly usage: AgentUsage;
  // What the agent is doing now, while it runs.
  readonly current: string | null;
  readonly log: readonly StudyRunLine[];
  readonly startedAt: number;
  readonly updatedAt: number;
}

export interface StudyRunStart {
  readonly symbols: readonly string[];
  readonly timeframe: ArchiveTimeframe;
  readonly days: number;
  readonly examDays: number;
  readonly budget: number | null;
}
