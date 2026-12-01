import type { ArchiveTimeframe } from '../../../shared/bar-archive';
import { chartToUtc } from '../market-sessions';
import type { ServerClock } from '../server-clock';
import { alignAsOf, correlation, leadLag, logReturns, pick, rollingCorrelation } from './cross-market';
import type { ExpressionScope } from './expression';
import { decisionBar, decisionTimes, forecastSkill, latestForecast } from './forecast';
import { TestLedger } from './ledger';
import { EXAM_DAYS, exitWords, screenSteps, type ExamTradeOrder, type LedgerEntry, type ScreenDecision, type ScreenPeer, type ScreenStep, type SetupLive } from '../../../shared/study';
import { baseRates, dayContext, examDays, sampleStudyDays, screenStep, studyDays, viewFormat, type ScreenView } from './blind';
import { decayState, meanCusum, rateCusum } from './decay';
import { examMetric, examPortfolio, examSetup, type ExamTrade } from './exam';
import { compileKnown, describeMeasurement, evidenceOf, knownScope, measure, MeasureError, outcomeScope, prepare, R_TARGET, simulate, type Measurement, type MeasureRequest, type MeasureScopes } from './measure';
import { tapePhases, type Tape, type TapeOutcomes } from './model';
import { mine, minerFeatures } from './miner';
import { describePool, poolMeasurements } from './pool';
import { describeModifiers, measureModifiers, modifierLine } from './modifiers';
import { CORRELATION_BARS, namedSymbols, STALE_PERIODS, strengthSeries, withPeers, withStrength, type PairCloses } from './peers';
import { describeProfile, pairProfile } from './profile';
import { isSteady, shapesOf, SLOT_MINUTES, SLOTS, withShapes, type DayShapes } from './shapes';
import { namedStructure, withStructure } from './structure-tape';
import { buildTape, tapeOutcomes, tradingDayOf } from './tape';

// The study's computing side, run in a worker so the charts never wait on it. It keeps tapes and the
// test ledger between questions; the window sends the bars it does not have yet.

const FIELDS = 6;
const KEPT = 10;
const DAY_MS = 86_400_000;
const MAX_LAG = 6;
const STRONG = 0.5;
// A lag must correlate this much more strongly than moving together to count as a lead.
const LEAD_MARGIN = 0.02;
// The miner reports its strongest filters only; the rest are still counted as tests.
const SHOWN = 12;
// Markets shown beside a study day, and the fewest days screen time can draw from.
const SCREEN_PEERS = 2;
const PEER_CORRELATION = 0.3;
const MIN_STUDY_DAYS = 40;
// Half hours from 17:00 New York to the London and New York opens in winter (03:00 and 08:00).
const LONDON_SLOT = 19;
const NEW_YORK_SLOT = 29;

// The currencies strength is solved for: the majors, which every forex broker quotes against each other.
export const strengthCurrencies = ['USD', 'EUR', 'JPY', 'GBP', 'CHF', 'AUD', 'CAD', 'NZD'] as const;

// A series of the archive, named by a key that changes with every version of it.
export interface SeriesRef {
  readonly key: string;
  readonly symbol: string;
  readonly period: number;
  readonly timeframe: ArchiveTimeframe;
  // A trading day: the bars from it on are left out, keeping the study out of a locked exam window.
  readonly until?: number;
  // The archive with the broker's newest closed bars after it, for reading today.
  readonly isLive?: boolean;
}

export interface PairRef extends SeriesRef {
  readonly base: string;
  readonly quote: string;
}

export type StudyJob =
  | { readonly kind: 'profile'; readonly base: SeriesRef }
  | { readonly kind: 'shapes'; readonly base: SeriesRef }
  | { readonly kind: 'measure'; readonly base: SeriesRef; readonly market: string; readonly question: string; readonly request: MeasureRequest; readonly peers: readonly SeriesRef[]; readonly pairs: readonly PairRef[] }
  | { readonly kind: 'modifiers'; readonly base: SeriesRef; readonly market: string; readonly question: string; readonly request: MeasureRequest; readonly modifiers: readonly string[]; readonly peers: readonly SeriesRef[]; readonly pairs: readonly PairRef[] }
  | { readonly kind: 'relations'; readonly base: SeriesRef; readonly others: readonly SeriesRef[]; readonly pairs: readonly PairRef[]; readonly currencies: { readonly base: string; readonly quote: string } | null }
  | { readonly kind: 'mine'; readonly base: SeriesRef; readonly market: string; readonly question: string; readonly request: MeasureRequest; readonly peers: readonly SeriesRef[]; readonly pairs: readonly PairRef[]; readonly currencies: readonly string[] }
  | { readonly kind: 'pool'; readonly request: MeasureRequest; readonly items: readonly PoolItem[] }
  | { readonly kind: 'screenPlan'; readonly base: SeriesRef; readonly others: readonly SeriesRef[]; readonly examFrom: number; readonly days: number; readonly named: number; readonly seed: number }
  | { readonly kind: 'exam'; readonly base: SeriesRef; readonly peers: readonly SeriesRef[]; readonly pairs: readonly PairRef[]; readonly examFrom: number; readonly setups: readonly ExamSetupInput[] }
  | { readonly kind: 'examPlan'; readonly base: SeriesRef; readonly others: readonly SeriesRef[]; readonly examFrom: number }
  | { readonly kind: 'bookNow'; readonly base: SeriesRef; readonly digits: number; readonly named: readonly SeriesRef[]; readonly pairs: readonly PairRef[]; readonly examFrom: number | null; readonly setups: readonly ExamBookSetup[]; readonly withRecord: boolean }
  | { readonly kind: 'examDay'; readonly base: SeriesRef; readonly digits: number; readonly peers: readonly ScreenPeerRef[]; readonly named: readonly SeriesRef[]; readonly pairs: readonly PairRef[]; readonly examFrom: number; readonly day: number; readonly step: ScreenStep; readonly number: number; readonly total: number; readonly setups: readonly ExamBookSetup[]; readonly orders: Partial<Readonly<Record<ScreenDecision, ExamTradeOrder>>>; readonly orderCost: number }
  | { readonly kind: 'screenDay'; readonly base: SeriesRef; readonly digits: number; readonly peers: readonly ScreenPeerRef[]; readonly day: number; readonly step: ScreenStep; readonly isNamed: boolean; readonly number: number; readonly total: number };

// A setup of the book as the agent's exam shows it, and whether the mechanical book trades it.
export interface ExamBookSetup {
  readonly name: string;
  readonly description: string;
  readonly request: MeasureRequest;
  readonly evidence: string;
  readonly modifiers: readonly string[];
  readonly isMechanical: boolean;
  // The first trading day after the setup was written: where its live record starts.
  readonly since: number;
}

// A setup of the book for the exam; `isTraded` puts a trade setup in the mechanical book.
export interface ExamSetupInput {
  readonly name: string;
  readonly request: MeasureRequest;
  readonly isTraded: boolean;
}

// A related market shown beside a study day, with how it moves against the one studied.
export interface ScreenPeerRef extends SeriesRef {
  readonly digits: number;
  readonly correlation: number;
}

// One market of a pooled question, with its own cost per trade and where its test is logged.
export interface PoolItem {
  readonly base: SeriesRef;
  readonly cost: number;
  readonly market: string;
  readonly question: string;
}

// A refusal the agent should read and act on, as against a fault.
export class StudyError extends Error {}

const fail = (message: string): never => { throw new StudyError(message); };
const date = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const percent = (value: number) => (Number.isNaN(value) ? 'n/a' : `${Math.round(value * 100)}%`);
const signed = (value: number) => (Number.isNaN(value) ? 'n/a' : `${value >= 0 ? '+' : ''}${value.toFixed(2)}`);
const median = (values: readonly number[]) => {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : Number.NaN;
};
const complete = (tape: Tape) => tape.days.filter((day) => day.isComplete && Number.isFinite(day.atr) && day.atr > 0);

interface Closes {
  readonly times: Float64Array;
  readonly closes: Float64Array;
}

interface Held {
  readonly tape: Tape;
  readonly outcomes: TapeOutcomes;
}

// The tapes a job uses, held for the whole job so the cache cannot drop one halfway.
type Holding = (ref: SeriesRef) => Held;

export class StudyEngine {
  readonly ledger = new TestLedger();
  // Tests recorded by the job running now, handed back so the window can keep them on disk.
  private recorded: LedgerEntry[] = [];
  private readonly tapes = new Map<string, { tape: Tape; outcomes: TapeOutcomes }>();
  private readonly closes = new Map<string, Closes>();
  private readonly strengths = new Map<string, Float64Array[]>();
  private clock: ServerClock | null = null;

  // Tests from earlier runs, so every new result is judged among all of them.
  load(entries: readonly LedgerEntry[]): void {
    for (const entry of entries) this.ledger.record(entry.market, entry.question, { then: entry.then, trade: entry.trade });
  }

  private note(market: string, question: string, tested: { then: number | null; trade: number | null }): void {
    this.ledger.record(market, question, tested);
    this.recorded.push({ market, question, ...tested });
  }

  // Keys whose bars the job needs and this engine does not hold.
  missing(job: StudyJob): string[] {
    const { tapes, closes } = needs(job);
    return [...new Set([...tapes.filter((ref) => !this.tapes.has(ref.key)), ...closes.filter((ref) => !this.closes.has(ref.key) && !this.tapes.has(ref.key))].map((ref) => ref.key))];
  }

  // Jobs must run one at a time: `missing` is only true until another job changes the cache.
  run(job: StudyJob, clock: ServerClock, rows: ReadonlyMap<string, Float64Array>): Record<string, unknown> {
    this.clock = clock;
    const { tapes, closes } = needs(job);
    const held = new Map(tapes.map((ref) => [ref.key, this.tapeOf(ref, clock, rows)] as const));
    for (const ref of closes) this.closesOf(ref, rows);
    const holding: Holding = (ref) => held.get(ref.key) ?? fail(`${ref.symbol} was not loaded for this question.`);
    this.recorded = [];
    const result = this.dispatch(job, holding, rows);
    return this.recorded.length ? { ...result, recorded: this.recorded } : result;
  }

  private dispatch(job: StudyJob, holding: Holding, rows: ReadonlyMap<string, Float64Array>): Record<string, unknown> {
    switch (job.kind) {
      case 'profile': return this.profile(job.base, holding);
      case 'shapes': return this.shapes(job.base, holding);
      case 'measure': return this.measure(job, holding);
      case 'modifiers': return this.modifiers(job, holding);
      case 'relations': return this.relations(job, holding, rows);
      case 'mine': return this.mine(job, holding);
      case 'pool': return this.pool(job, holding);
      case 'screenPlan': return this.screenPlan(job, holding, rows);
      case 'screenDay': return this.screenDay(job, holding);
      case 'exam': return this.exam(job, holding);
      case 'examPlan': return this.examPlan(job, holding, rows);
      case 'examDay': return this.examDay(job, holding);
      case 'bookNow': return this.bookNow(job, holding);
    }
  }

  // The book's setups on the exam months, the only job that reads them: each measured on the study's
  // days and on the exam's with the same names (shapes fitted on the study's days alone), and the
  // trade setups in the mechanical book traded as written. Nothing is added to the test ledger.
  private exam(job: Extract<StudyJob, { kind: 'exam' }>, holding: Holding) {
    const { tape, outcomes } = holding(job.base);
    const sources = job.setups.flatMap(({ request }) => [request.when, request.then, request.stop, request.target]);
    const scopes = this.scopesFor(job.base, job.peers, job.pairs, sources, holding, job.examFrom);
    const examDays = complete(tape).filter((day) => day.day >= job.examFrom);
    const trades: ExamTrade[] = [];
    const setups = job.setups.flatMap((setup) => {
      const result = examSetup(setup.name, setup.request, measure(tape, outcomes, setup.request, scopes, { until: job.examFrom }), measure(tape, outcomes, setup.request, scopes, { from: job.examFrom }));
      if (result && setup.isTraded && setup.request.side) {
        const prepared = prepare(tape, setup.request, scopes, { from: job.examFrom });
        const simulated = simulate(tape, prepared.eventOf, setup.request, prepared.known);
        trades.push(...simulated.trades.map((trade) => ({ day: simulated.dayOf(trade), time: trade.openTime, r: trade.r })));
      }
      return result ? [result] : [];
    });
    const traded = job.setups.filter((setup) => setup.isTraded && setup.request.side).length;
    return { days: examDays.length, firstDay: examDays[0]?.day ?? null, lastDay: examDays.at(-1)?.day ?? null, setups, portfolio: examPortfolio(trades, traded) };
  }

  // Locks the exam window, draws the study days and picks the markets shown beside them: the one that
  // moves most closely with this one and the one that moves most closely against it, as a trader
  // watches a partner and an opposite; the next closest fills a side that has neither.
  private screenPlan(job: Extract<StudyJob, { kind: 'screenPlan' }>, holding: Holding, rows: ReadonlyMap<string, Float64Array>) {
    const { tape, outcomes } = holding(job.base);
    const { examFrom } = job;
    const days = studyDays(tape, outcomes, examFrom);
    if (days.length < MIN_STUDY_DAYS) fail(`${job.base.symbol} has ${days.length} complete days before the exam window (the last ${EXAM_DAYS} days, from ${date(examFrom)}); screen time needs ${MIN_STUDY_DAYS}. Download more history or wait for the archive to grow.`);
    const peers = this.peersFor(job.base, tape, job.others, rows, examFrom);
    return { examFrom, plan: sampleStudyDays(tape, days, job.days, job.named, job.seed), baseRates: baseRates(outcomes, days), peers, studyDays: days.length, from: date(days[0].day), to: date(days[days.length - 1].day) };
  }

  // The markets shown beside a day: the one that moves most closely with this one over the study's
  // days and the one that moves most closely against it, as a trader watches a partner and an
  // opposite; the next closest fills a side that has neither.
  private peersFor(base: SeriesRef, tape: Tape, others: readonly SeriesRef[], rows: ReadonlyMap<string, Float64Array>, until: number): ScreenPeer[] {
    const sample = complete(tape).filter((day) => day.day < until);
    const baseDaily = logReturns(Float64Array.from(sample, (day) => tape.close[day.last]));
    const ranked = others.map((other) => {
      const { times, closes } = this.closesOf(other, rows);
      const aligned = pick(closes, alignAsOf(tape.time, times, STALE_PERIODS * base.period));
      return { symbol: other.symbol, correlation: correlation(baseDaily, logReturns(Float64Array.from(sample, (day) => aligned[day.last]))) };
    }).filter((peer) => Number.isFinite(peer.correlation)).sort((left, right) => Math.abs(right.correlation) - Math.abs(left.correlation));
    const sides = [true, false].flatMap((isWith) => ranked.filter((peer) => peer.correlation > 0 === isWith && Math.abs(peer.correlation) >= PEER_CORRELATION).slice(0, 1));
    return [...sides, ...ranked.filter((peer) => !sides.includes(peer))].slice(0, SCREEN_PEERS);
  }

  // The exam days in date order, the study's base rates for scoring forecasts, and the peers, from the
  // full series: only the exam reads past the lock.
  private examPlan(job: Extract<StudyJob, { kind: 'examPlan' }>, holding: Holding, rows: ReadonlyMap<string, Float64Array>) {
    const { tape, outcomes } = holding(job.base);
    const days = examDays(tape, outcomes, job.examFrom);
    if (!days.length) fail(`${job.base.symbol} has no complete day in its exam window yet.`);
    return { plan: days.map((day) => day.day), baseRates: baseRates(outcomes, studyDays(tape, outcomes, job.examFrom)), peers: this.peersFor(job.base, tape, job.others, rows, job.examFrom) };
  }

  // The book on today's bars, up to the last closed one: which setups have armed today and when, which
  // of their modifiers hold now, and for an armed trade setup its entry, stop and target. Shapes are
  // fitted before the exam window, as the book's were. Times are New York time.
  private bookNow(job: Extract<StudyJob, { kind: 'bookNow' }>, holding: Holding) {
    const { tape, outcomes } = holding(job.base);
    if (!tape.length) fail(`${job.base.symbol} has no bars.`);
    const last = tape.length - 1;
    const day = tape.days[tape.day[last]];
    const view: ScreenView = { title: 'Today', base: { tape, symbol: job.base.symbol, digits: job.digits }, outcomes, peers: [], day, isNamed: true, number: 0, total: 0 };
    const format = viewFormat(view, view.base, day);
    const sources = job.setups.flatMap(({ request, modifiers }) => [request.when, request.then, request.stop, request.target, ...modifiers]);
    const scopes = this.scopesFor(job.base, job.named, job.pairs, sources, holding, job.examFrom ?? Infinity);
    const price = (value: number) => (Number.isFinite(value) ? value.toFixed(job.digits) : 'n/a');
    const setups = job.setups.map((setup) => {
      const when = compileKnown('when', setup.request.when, scopes.known);
      let event: number | null = null;
      for (let index = day.first; index <= last && event === null; index++) if (when.evaluate(index) === 1) event = index;
      const modifiers = setup.modifiers.map((modifier) => `${modifier}: ${compileKnown('modifier', modifier, scopes.known).evaluate(last) === 1 ? 'holds now' : 'does not hold now'}`);
      const levels = event !== null && setup.request.side && setup.request.stop ? this.levelsAt(tape, event, setup.request, scopes, price) : null;
      return {
        name: setup.name,
        description: setup.description,
        when: setup.request.when,
        ...(setup.request.then ? { then: setup.request.then } : {}),
        ...(setup.request.side ? { trade: `${setup.request.side}, stop ${setup.request.stop}${setup.request.target ? `, target ${setup.request.target}` : ''}, ${exitWords(setup.request.holdDays)}` } : {}),
        evidence: setup.evidence,
        isArmed: event !== null,
        today: event === null ? 'not armed yet' : `armed at ${format.time(tape.time[event] * 1000)}`,
        ...(levels ? { levels } : {}),
        ...(modifiers.length ? { modifiers } : {}),
        ...(job.withRecord && job.examFrom !== null ? { live: this.liveRecord(tape, outcomes, setup, scopes, job.examFrom) } : {}),
      };
    });
    const phase = tapePhases[tape.phase[last]].label;
    return { day: day.day, lastBar: format.time(tape.time[last] * 1000), phase, today: dayContext(view.base, day, last, format), setups };
  }

  // A setup's record since it was written, on complete days, against what the study measured before
  // the exam window, and the decay monitor's verdict on it.
  private liveRecord(tape: Tape, outcomes: TapeOutcomes, setup: ExamBookSetup, scopes: MeasureScopes, examFrom: number): SetupLive | null {
    const { request } = setup;
    let study: Measurement;
    try {
      study = measure(tape, outcomes, request, scopes, { until: examFrom });
    } catch (error) {
      if (error instanceof MeasureError) return null;
      throw error;
    }
    const metric = examMetric(request, study);
    if (!metric) return null;
    let days = 0;
    let values: number[] = [];
    try {
      const prepared = prepare(tape, request, scopes, { from: setup.since });
      days = prepared.sample.length;
      values = metric === 'R'
        ? [...simulate(tape, prepared.eventOf, request, prepared.known).trades].sort((left, right) => left.openTime - right.openTime).map((trade) => trade.r)
        : prepared.sample.map((day) => prepared.thenAt(day)).filter((value) => !Number.isNaN(value));
    } catch (error) {
      if (!(error instanceof MeasureError)) throw error;
    }
    const trades = study.trades;
    const expected = metric === 'rate' ? study.thenRate?.rate ?? null : metric === 'mean' ? study.thenSpread?.mean ?? null : trades?.averageR ?? null;
    const reference = metric === 'rate' ? study.baseline : 0;
    const spread = metric === 'mean' ? (study.thenMean?.error ?? 0) * Math.sqrt(study.thenSpread?.n ?? 0) : (trades?.test?.error ?? 0) * Math.sqrt(trades?.count ?? 0);
    const path = expected === null || reference === null ? [] : metric === 'rate' ? rateCusum(values, expected, reference) : meanCusum(values, expected, reference, spread);
    return {
      name: setup.name,
      metric,
      since: setup.since,
      days,
      events: values.length,
      value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      expected,
      reference,
      statistic: path.at(-1) ?? 0,
      state: decayState(metric, expected, reference, path),
    };
  }

  // Where an armed trade setup's trade stands: the next bar's open (or the price now, while that bar
  // has not opened), the stop and the target as the setup writes them.
  private levelsAt(tape: Tape, event: number, request: MeasureRequest, scopes: MeasureScopes, price: (value: number) => string): string {
    const isOpen = event + 1 < tape.length;
    const entry = isOpen ? tape.open[event + 1] : tape.close[event];
    const stop = compileKnown('stop', request.stop!, scopes.known).evaluate(event);
    const multiple = request.target ? R_TARGET.exec(request.target) : null;
    const target = !request.target ? Number.NaN : multiple ? entry + Number(multiple[1]) * (entry - stop) : compileKnown('target', request.target, scopes.known).evaluate(event);
    return `entry ${price(entry)}${isOpen ? '' : ' (the next bar has not opened; this is the last close)'}, stop ${price(stop)}${Number.isFinite(target) ? `, target ${price(target)}` : ''}`;
  }

  // One step of an exam day. At a decision: the blind reading and the book as it stands at that bar
  // (which setups have armed today, which of their modifiers hold). At the close: the rest of the day,
  // each mechanical-book trade that armed after the first decision with the decision it fell under,
  // and the agent's off-book trades, all simulated from the bars after their decision.
  private examDay(job: Extract<StudyJob, { kind: 'examDay' }>, holding: Holding) {
    const { tape, outcomes } = holding(job.base);
    const day = tape.days.find((candidate) => candidate.day === job.day) ?? fail('This exam day is no longer in the archive.');
    const peers = job.peers.map((peer) => ({ tape: holding(peer).tape, symbol: peer.symbol, digits: peer.digits, correlation: peer.correlation }));
    const view: ScreenView = { title: 'Exam day', base: { tape, symbol: job.base.symbol, digits: job.digits }, outcomes, peers, day, isNamed: false, number: job.number, total: job.total };
    const shown = screenStep(view, job.step);
    const sources = job.setups.flatMap(({ request, modifiers }) => [request.when, request.then, request.stop, request.target, ...modifiers]);
    const scopes = this.scopesFor(job.base, job.named, job.pairs, sources, holding, job.examFrom);
    const eventOf = (setup: ExamBookSetup) => prepare(tape, setup.request, scopes, { from: day.day, until: day.day + 1 }).eventOf.get(day) ?? null;
    const scale = 100 / day.open;
    const step = screenSteps.find((candidate) => candidate.key === job.step)!;
    if (step.isDecision) {
      const bar = decisionBar(day, job.step as ScreenDecision)!;
      const { time } = viewFormat(view, view.base, day);
      const bookNow = job.setups.map((setup) => {
        const event = eventOf(setup);
        const modifiers = setup.modifiers.map((modifier) => `${modifier}: ${compileKnown('modifier', modifier, scopes.known).evaluate(bar) === 1 ? 'holds now' : 'does not hold now'}`);
        return {
          name: setup.name,
          description: setup.description,
          when: setup.request.when,
          ...(setup.request.then ? { then: setup.request.then } : {}),
          ...(setup.request.side ? { trade: `${setup.request.side}, stop ${setup.request.stop}${setup.request.target ? `, target ${setup.request.target}` : ''}, ${exitWords(setup.request.holdDays)}` } : {}),
          evidence: setup.evidence,
          today: event !== null && event <= bar ? `armed at ${time(tape.time[event] * 1000)}` : 'not armed yet',
          ...(setup.isMechanical ? { mechanical: 'in the mechanical book: traded if it arms after this decision, unless you pass it' } : {}),
          ...(modifiers.length ? { modifiers } : {}),
        };
      });
      return { ...shown, price: Number((tape.close[bar] * scale).toFixed(3)), bookNow };
    }
    const london = decisionBar(day, 'londonOpen')!;
    const newYork = decisionBar(day, 'newYorkOpen')!;
    const bookTrades = job.setups.filter((setup) => setup.isMechanical && setup.request.side).flatMap((setup) => {
      const event = eventOf(setup);
      if (event === null || event <= london) return [];
      const trade = simulate(tape, new Map([[day, event]]), setup.request, scopes.known).trades[0];
      return trade ? [{ setup: setup.name, decision: (event <= newYork ? 'londonOpen' : 'newYorkOpen') as ScreenDecision, r: trade.r }] : [];
    });
    const offBook = Object.fromEntries(Object.entries(job.orders).map(([decision, order]) => {
      const price = (value: number) => String(value / scale);
      const request: MeasureRequest = { when: 'true', then: null, side: order!.side, stop: price(order!.stop), target: order!.target === null ? null : price(order!.target), cost: job.orderCost, holdDays: 0 };
      const trade = simulate(tape, new Map([[day, decisionBar(day, decision as ScreenDecision)!]]), request, scopes.known).trades[0];
      return [decision, trade ? trade.r : null];
    }));
    return { ...shown, bookTrades, offBook };
  }

  private screenDay(job: Extract<StudyJob, { kind: 'screenDay' }>, holding: Holding) {
    const { tape, outcomes } = holding(job.base);
    const day = tape.days.find((candidate) => candidate.day === job.day) ?? fail('This study day is no longer in the archive.');
    const peers = job.peers.map((peer) => ({ tape: holding(peer).tape, symbol: peer.symbol, digits: peer.digits, correlation: peer.correlation }));
    return screenStep({ title: 'Study day', base: { tape, symbol: job.base.symbol, digits: job.digits }, outcomes, peers, day, isNamed: job.isNamed, number: job.number, total: job.total }, job.step);
  }

  private tapeOf(ref: SeriesRef, clock: ServerClock, rows: ReadonlyMap<string, Float64Array>): Held {
    const kept = this.tapes.get(ref.key);
    if (kept) {
      this.tapes.delete(ref.key);
      this.tapes.set(ref.key, kept);
      return kept;
    }
    const tape = buildTape(this.rowsOf(ref, rows), ref.period, (time) => chartToUtc(clock, time * 1000) / 1000);
    const entry = { tape, outcomes: tapeOutcomes(tape) };
    this.tapes.set(ref.key, entry);
    this.closes.set(ref.key, { times: tape.time, closes: tape.close });
    for (const old of [...this.tapes.keys()].slice(0, Math.max(0, this.tapes.size - KEPT))) this.tapes.delete(old);
    return entry;
  }

  private closesOf(ref: SeriesRef, rows: ReadonlyMap<string, Float64Array>): Closes {
    const kept = this.closes.get(ref.key);
    if (kept) return kept;
    const given = this.rowsOf(ref, rows);
    const bars = given.length / FIELDS;
    const entry = { times: Float64Array.from({ length: bars }, (_, index) => given[index * FIELDS]), closes: Float64Array.from({ length: bars }, (_, index) => given[index * FIELDS + 4]) };
    this.closes.set(ref.key, entry);
    return entry;
  }

  // A series' rows, cut where its exam window starts when it has one.
  private rowsOf(ref: SeriesRef, rows: ReadonlyMap<string, Float64Array>): Float64Array {
    const given = rows.get(ref.key) ?? fail(`The bars of ${ref.symbol} did not arrive.`);
    if (ref.until === undefined) return given;
    const clock = this.clock ?? fail('The broker clock was not given.');
    const until = ref.until;
    let low = 0;
    let high = given.length / FIELDS;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (tradingDayOf(chartToUtc(clock, given[middle * FIELDS] * 1000) / 1000) < until) low = middle + 1;
      else high = middle;
    }
    return given.subarray(0, low * FIELDS);
  }

  private profile(base: SeriesRef, holding: Holding) {
    const { tape } = holding(base);
    const profile = pairProfile(tape.days) ?? fail(`${base.symbol} has fewer than 15 complete days in the archive; a profile needs a 14-day average range.`);
    return { days: profile.days, profile: describeProfile(profile) };
  }

  private strengthsFor(base: SeriesRef, tape: Tape, pairs: readonly PairRef[]): Float64Array[] {
    if (pairs.length < 3) fail(`Currency strength needs the major currency pairs in the bar archive; only ${pairs.length} are there.`);
    const key = [base.key, ...pairs.map((pair) => pair.key)].join(',');
    const kept = this.strengths.get(key);
    if (kept) return kept;
    const closes: PairCloses[] = pairs.map((pair) => ({ base: pair.base, quote: pair.quote, ...this.closes.get(pair.key)! }));
    const strengths = strengthSeries(tape, strengthCurrencies, closes);
    this.strengths.clear();
    this.strengths.set(key, strengths);
    return strengths;
  }

  private scopes(job: Extract<StudyJob, { kind: 'measure' | 'modifiers' | 'mine' }>, holding: Holding, extra: readonly string[]): MeasureScopes {
    return this.scopesFor(job.base, job.peers, job.pairs, [job.request.when, job.request.then, job.request.stop, job.request.target, ...extra], holding);
  }

  // The tape's own names plus every market a condition names ("GBPUSD.asia.low"), the structure and
  // shapes it names, and the currencies' strength when it asks for them ("strength.USD"). Shapes are
  // fitted on the days before `until`.
  private scopesFor(base: SeriesRef, peerRefs: readonly SeriesRef[], pairs: readonly PairRef[], sources: readonly (string | null)[], holding: Holding, until = Infinity): MeasureScopes {
    const { tape, outcomes } = holding(base);
    const peers = peerRefs.map((ref) => ({ symbol: ref.symbol, ...holding(ref) }));
    const keys = namedStructure(sources);
    const isShaped = sources.some((source) => /\bshape\b/.test(source ?? ''));
    const extend = (isOutcome: boolean) => (own: Tape, scope: ExpressionScope) => {
      const structured = withStructure(own, scope, keys);
      return isShaped ? withShapes(own, structured, isOutcome, until) : structured;
    };
    let known = withPeers(tape, extend(false)(tape, knownScope(tape)), peers, false, extend(false));
    let outcome = withPeers(tape, extend(true)(tape, outcomeScope(tape, outcomes)), peers, true, extend(true));
    if (sources.some((source) => source?.includes('strength.'))) {
      const strengths = this.strengthsFor(base, tape, pairs);
      known = withStrength(known, strengthCurrencies, strengths);
      outcome = withStrength(outcome, strengthCurrencies, strengths);
    }
    return { known, outcome };
  }

  private measure(job: Extract<StudyJob, { kind: 'measure' }>, holding: Holding) {
    const { tape, outcomes } = holding(job.base);
    const measurement = measure(tape, outcomes, job.request, this.scopes(job, holding, []));
    this.note(job.market, job.question, { then: measurement.thenP, trade: measurement.trades?.test?.p ?? null });
    const standing = this.ledger.standing(job.market, job.question);
    const result = describeMeasurement(measurement, job.request, standing);
    return { days: measurement.days, events: measurement.events.hits, result, evidence: evidenceOf(measurement, standing, result, Date.now()) };
  }

  private modifiers(job: Extract<StudyJob, { kind: 'modifiers' }>, holding: Holding) {
    const { tape } = holding(job.base);
    const study = measureModifiers(tape, job.request, job.modifiers, this.scopes(job, holding, job.modifiers));
    const questions = study.effects.map((effect) => JSON.stringify([job.question, 'modifier', effect.modifier]));
    study.effects.forEach((effect, index) => this.note(job.market, questions[index], study.metric === 'R' ? { then: null, trade: effect.p } : { then: effect.p, trade: null }));
    const standings = questions.map((question) => this.ledger.standing(job.market, question));
    const q = standings.map((standing) => (study.metric === 'R' ? standing.tradeQ : standing.thenQ));
    return {
      modifiers: job.modifiers.length,
      effects: q.filter((value) => (value ?? 1) <= 0.1).length,
      result: describeModifiers(study, job.request, q, standings.at(-1)?.tests ?? 0),
      lines: study.effects.map((effect, index) => ({ modifier: effect.modifier, q: q[index], text: modifierLine(study.metric, effect, q[index]) })),
    };
  }

  private mine(job: Extract<StudyJob, { kind: 'mine' }>, holding: Holding) {
    const { tape } = holding(job.base);
    const input = { peers: job.peers.map((peer) => peer.symbol), currencies: job.pairs.length >= 3 ? job.currencies : [] };
    const { numeric, categorical } = minerFeatures(input);
    const study = mine(tape, job.request, this.scopes(job, holding, [...numeric, ...categorical]), input);
    const questions = study.effects.map((effect) => JSON.stringify([job.question, 'mined', effect.modifier]));
    study.effects.forEach((effect, index) => this.note(job.market, questions[index], study.metric === 'R' ? { then: null, trade: effect.p } : { then: effect.p, trade: null }));
    const standings = questions.map((question) => this.ledger.standing(job.market, question));
    const q = standings.map((standing) => (study.metric === 'R' ? standing.tradeQ : standing.thenQ));
    const discoveries = q.filter((value) => (value ?? 1) <= 0.1).length;
    const tests = standings.at(-1)?.tests ?? 0;
    const header = `Mined ${study.effects.length} filters on this setup, each split of a feature and the strongest in pairs; every one is a test, so q judges each among all ${tests} tests on this market. ${discoveries ? `${discoveries} ${discoveries === 1 ? 'is a discovery' : 'are discoveries'} at a 10% false discovery rate.` : 'None is a discovery at a 10% false discovery rate: the best here is what chance alone gives among this many tries.'}`;
    return { filters: study.effects.length, effects: discoveries, result: `${header}
${describeModifiers(study, job.request, q, tests, SHOWN)}` };
  }

  // The same setup measured on each market (its own names, structure and shapes only), each logged on its
  // own market, then pooled.
  private pool(job: Extract<StudyJob, { kind: 'pool' }>, holding: Holding) {
    const sources = [job.request.when, job.request.then, job.request.stop, job.request.target];
    const keys = namedStructure(sources);
    const isShaped = sources.some((source) => /\bshape\b/.test(source ?? ''));
    const measured = job.items.map((item) => {
      const { tape, outcomes } = holding(item.base);
      const extend = (isOutcome: boolean, scope: ExpressionScope) => {
        const structured = withStructure(tape, scope, keys);
        return isShaped ? withShapes(tape, structured, isOutcome) : structured;
      };
      const request = { ...job.request, cost: item.cost };
      const measurement = measure(tape, outcomes, request, { known: extend(false, knownScope(tape)), outcome: extend(true, outcomeScope(tape, outcomes)) });
      this.note(item.market, item.question, { then: measurement.thenP, trade: measurement.trades?.test?.p ?? null });
      return { symbol: item.base.symbol, measurement };
    });
    const metric = job.request.side ? 'R' : measured[0]?.measurement.thenType === 'boolean' ? 'rate' : measured[0]?.measurement.thenType === 'number' ? 'mean' : fail('Give then, or a trade (side and stop), to pool.');
    const study = poolMeasurements(measured, metric) ?? fail('Fewer than two markets had a result to pool.');
    const subject = metric === 'R' ? `"${job.request.when}", a ${job.request.side} trade's average R,` : metric === 'rate' ? `"${job.request.when}", how often "${job.request.then}",` : `"${job.request.when}", the mean of "${job.request.then}",`;
    return { markets: study.members.length, p: study.p, result: describePool(study, subject) };
  }

  private shapes(base: SeriesRef, holding: Holding) {
    const { tape } = holding(base);
    const shapes = shapesOf(tape) ?? fail(`${base.symbol} has fewer than 30 complete days in the archive; shapes need more.`);
    return { shapes: shapes.count, days: shapes.days.length, result: describeShapes(base.symbol, tape, shapes) };
  }

  private relations(job: Extract<StudyJob, { kind: 'relations' }>, holding: Holding, rows: ReadonlyMap<string, Float64Array>) {
    const { tape } = holding(job.base);
    if (!job.others.length) fail('No other market of this timeframe is in the bar archive for this broker; relations need at least one.');
    const sample = complete(tape);
    if (sample.length < 15) fail(`${job.base.symbol} has too few complete days in the archive to compare.`);
    const baseReturns = logReturns(tape.close);
    const baseDaily = logReturns(Float64Array.from(sample, (day) => tape.close[day.last]));
    const lines = job.others.map((other) => {
      const { times, closes } = this.closesOf(other, rows);
      const aligned = pick(closes, alignAsOf(tape.time, times, STALE_PERIODS * job.base.period));
      const otherReturns = logReturns(aligned);
      const daily = correlation(baseDaily, logReturns(Float64Array.from(sample, (day) => aligned[day.last])));
      const rolling = Array.from(rollingCorrelation(baseReturns, otherReturns, CORRELATION_BARS)).filter(Number.isFinite);
      const typical = median(rolling);
      const steady = rolling.length ? rolling.filter((value) => (typical >= 0 ? value >= STRONG : value <= -STRONG)).length / rolling.length : Number.NaN;
      const lags = leadLag(baseReturns, otherReturns, MAX_LAG);
      const together = lags.find((lag) => lag.lag === 0)!;
      const best = lags.reduce((top, lag) => (Math.abs(lag.correlation) > Math.abs(top.correlation) ? lag : top), together);
      const lead = best.lag !== 0 && Math.abs(best.correlation) > Math.abs(together.correlation) + LEAD_MARGIN ? `; ${best.lag > 0 ? other.symbol : job.base.symbol} moves first, by ${Math.abs(best.lag)} bar${Math.abs(best.lag) === 1 ? '' : 's'} (${signed(best.correlation)} against ${signed(together.correlation)} together)` : '';
      return { rank: Number.isNaN(daily) ? -1 : Math.abs(daily), text: `  ${other.symbol}: daily ${signed(daily)}, intraday ${signed(typical)} (beyond ${typical >= 0 ? '+' : '-'}${STRONG} ${percent(steady)} of the time)${lead}` };
    }).sort((left, right) => right.rank - left.rank);
    const text = [
      `${job.base.symbol} against ${job.others.length} archived markets over ${sample.length} days (${date(sample[0].day)} to ${date(sample[sample.length - 1].day)}). Correlation of returns: daily, and intraday over the last ${CORRELATION_BARS} bars (median, and how much of the time it is beyond ${STRONG}). A market that moves first correlates more strongly a few bars later than together.`,
      ...lines.map((line) => line.text),
      ...this.drivers(job, tape, sample),
    ].join('\n');
    return { markets: job.others.length, relations: text };
  }

  // Whose move it is: for a pair of two major currencies, how much of a typical day's move each side made.
  private drivers(job: Extract<StudyJob, { kind: 'relations' }>, tape: Tape, sample: ReturnType<typeof complete>): string[] {
    const currencies: readonly string[] = strengthCurrencies;
    if (!job.currencies || !currencies.includes(job.currencies.base) || !currencies.includes(job.currencies.quote) || job.pairs.length < 3) return [];
    const strengths = this.strengthsFor(job.base, tape, job.pairs);
    const moveOf = (currency: string) => {
      const series = strengths[currencies.indexOf(currency)];
      const moves = sample.map((day) => Math.abs(series[day.last])).filter(Number.isFinite);
      return moves.length ? moves.reduce((sum, value) => sum + value, 0) / moves.length : Number.NaN;
    };
    const baseMove = moveOf(job.currencies.base);
    const quoteMove = moveOf(job.currencies.quote);
    const share = quoteMove / (baseMove + quoteMove);
    return [`Whose move: on a typical day ${percent(1 - share)} of ${job.base.symbol}'s move is ${job.currencies.base} and ${percent(share)} is ${job.currencies.quote} (average move against the basket by the close: ${job.currencies.base} ${baseMove.toFixed(2)}%, ${job.currencies.quote} ${quoteMove.toFixed(2)}%), from ${job.pairs.length} archived pairs.`];
  }
}

// What a job reads: full tapes, or only times and closes.
function needs(job: StudyJob): { tapes: SeriesRef[]; closes: SeriesRef[] } {
  switch (job.kind) {
    case 'profile':
    case 'shapes': return { tapes: [job.base], closes: [] };
    case 'measure':
    case 'modifiers': {
      const sources = [job.request.when, job.request.then, job.request.stop, job.request.target, ...(job.kind === 'modifiers' ? job.modifiers : [])];
      return { tapes: [job.base, ...job.peers], closes: sources.some((source) => source?.includes('strength.')) ? [...job.pairs] : [] };
    }
    case 'relations': return { tapes: [job.base], closes: [...job.others, ...(job.currencies ? job.pairs : [])] };
    case 'mine': return { tapes: [job.base, ...job.peers], closes: [...job.pairs] };
    case 'pool': return { tapes: job.items.map((item) => item.base), closes: [] };
    case 'screenPlan': return { tapes: [job.base], closes: [...job.others] };
    case 'screenDay': return { tapes: [job.base, ...job.peers], closes: [] };
    case 'examPlan': return { tapes: [job.base], closes: [...job.others] };
    case 'bookNow': return { tapes: [job.base, ...job.named], closes: job.setups.some(({ request, modifiers }) => [request.when, request.then, request.stop, request.target, ...modifiers].some((source) => source?.includes('strength.'))) ? [...job.pairs] : [] };
    case 'examDay': return { tapes: [job.base, ...job.peers, ...job.named], closes: job.setups.some(({ request, modifiers }) => [request.when, request.then, request.stop, request.target, ...modifiers].some((source) => source?.includes('strength.'))) ? [...job.pairs] : [] };
    case 'exam': return { tapes: [job.base, ...job.peers], closes: job.setups.some(({ request }) => [request.when, request.then, request.stop, request.target].some((source) => source?.includes('strength.'))) ? [...job.pairs] : [] };
  }
}

// The symbols a measuring job's conditions name, among the archived ones.
export function peersOf(sources: readonly (string | null)[], symbols: readonly string[]): string[] {
  return namedSymbols(sources, symbols);
}

export function isExpected(error: unknown): boolean {
  return error instanceof StudyError || error instanceof MeasureError;
}

// The New York clock at the end of a half hour, and the session it falls in.
function slotTime(slot: number): string {
  const minutes = (17 * 60 + (slot + 1) * SLOT_MINUTES) % 1440;
  const hour = Math.floor(minutes / 60);
  const session = slot < LONDON_SLOT + 1 ? 'Asia' : slot < NEW_YORK_SLOT + 1 ? 'London' : 'New York';
  return `${String(hour).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')} (${session})`;
}

function separation(silhouette: number): string {
  if (silhouette >= 0.5) return 'clearly separated';
  if (silhouette >= 0.25) return 'reasonably separated';
  return 'weakly separated: days blend from one shape into the next';
}

function shapeLine(shapes: DayShapes, shape: number): string {
  const members = [...shapes.assignment.keys()].filter((index) => shapes.assignment[index] === shape);
  const at = (slot: number) => members.reduce((sum, index) => sum + shapes.paths[index][slot], 0) / members.length;
  const extreme = (choose: (values: number[]) => number) => median(members.map((index) => {
    const path = Array.from(shapes.paths[index]);
    return path.indexOf(choose(path));
  }));
  const periods = shapes.byPeriod.map((period) => percent(period[shape])).join(', ');
  return `  Shape ${shape + 1}, ${percent(members.length / shapes.days.length)} of days (${periods} by period${isSteady(shapes, shape) ? '' : ', not steady'}): by the London open ${signed(at(LONDON_SLOT))}, by the New York open ${signed(at(NEW_YORK_SLOT))}, at the close ${signed(at(SLOTS - 1))}; high usually by ${slotTime(extreme((path) => Math.max(...path)))}, low by ${slotTime(extreme((path) => Math.min(...path)))}; most typical day ${date(shapes.days[shapes.medoids[shape]].day)}`;
}

function describeShapes(symbol: string, tape: Tape, shapes: DayShapes): string {
  const skills = decisionTimes.map((time) => forecastSkill(tape, shapes, time.key));
  const forecast = latestForecast(tape, shapes);
  return [
    `${symbol}: ${shapes.days.length} complete days (${date(shapes.days[0].day)} to ${date(shapes.days[shapes.days.length - 1].day)}) sort into ${shapes.count} shapes, silhouette ${shapes.silhouette.toFixed(2)}: ${separation(shapes.silhouette)}. Paths are the close minus the day's open in 14-day average ranges, the day running from 17:00 New York (times below are New York, sessions as in winter).`,
    ...Array.from({ length: shapes.count }, (_, shape) => shapeLine(shapes, shape)),
    'Calling the shape early, walk forward (trained on earlier periods, scored on later ones) from the Asian range, the move so far, the position against yesterday\'s levels, yesterday\'s shape and the weekday:',
    ...skills.map((skill, index) => (skill ? `  at the ${decisionTimes[index].label}: right ${percent(skill.accuracy)} of ${skill.days} days, against ${percent(skill.pathAccuracy)} for the shape nearest the path so far and ${percent(skill.baseAccuracy)} for always the commonest shape; ${skill.accuracy > skill.pathAccuracy && skill.pathP <= 0.05 ? `it adds to what the chart already shows (McNemar p ${skill.pathP.toFixed(3)})` : `it adds nothing clear to what the chart already shows (McNemar p ${skill.pathP.toFixed(3)})`}; log loss ${skill.logLoss.toFixed(2)} against ${skill.baseLogLoss.toFixed(2)} for the shapes' frequencies` : `  at the ${decisionTimes[index].label}: too few days to score`)),
    ...(forecast ? [`Latest day ${date(forecast.day)}, at the ${decisionTimes.find((time) => time.key === forecast.time)!.label}: ${forecast.probabilities.map((probability, shape) => ({ probability, shape })).sort((left, right) => right.probability - left.probability).slice(0, 3).map(({ probability, shape }) => `shape ${shape + 1} ${percent(probability)}`).join(', ')}`] : []),
    'In conditions, prev.shape is the previous complete day\'s shape and, in then, final.shape is the day\'s own, numbered as here.',
  ].join('\n');
}
