import { screenOutcomes, screenSteps, type ExamBookTrade, type ExamDay, type ExamDecision, type ExamLog, type ExamTradeOrder, type ScreenDecision, type ScreenOdds, type ScreenStep, type StudyBook } from '../../../shared/study';
import { terminal } from '../session';
import { brier, type ScreenResult } from '../study/blind';
import type { ExamBookSetup } from '../study/engine';
import { isNameable, namedSymbols } from '../study/peers';
import { tradingDayOf } from '../study/tape';
import { archivedRefs, pairRefs, symbolSpec } from './archive-tape';
import { tradeCost } from './measure-tool';
import { studySymbol, studyTimeframe } from './profile-tool';
import { runStudy } from './study-client';
import { fail, type Args } from './tool-support';

// The agent's exam: exam_day serves the market's exam days in date order, blind, with the book as it
// stands at each decision; exam_decide keeps the decision at each open; exam_reveal shows the rest only
// once it is in, and scores the day at the close. The overall result is for the user, on the Study page.

const MAX_TEXT = 3000;
// A trade setup is in the mechanical book only if it was a discovery in the study.
const DISCOVERY_Q = 0.1;

const stepOf = (key: ScreenStep) => screenSteps.find((step) => step.key === key)!;
const percent = (value: number) => `${Math.round(value * 100)}%`;
const signedR = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`;
const isMechanical = (setup: StudyBook['setups'][number]) => setup.state === 'candidate' && !!setup.side && setup.evidence.q !== null && setup.evidence.q <= DISCOVERY_Q;

function evidenceLine(setup: StudyBook['setups'][number]): string {
  const { evidence } = setup;
  const value = evidence.value === null ? 'n/a' : evidence.metric === 'R' ? signedR(evidence.value) : evidence.metric === 'mean' ? evidence.value.toFixed(3) : percent(evidence.value);
  const q = evidence.q === null ? 'untested' : evidence.q < 0.001 ? 'q < 0.001' : `q ${evidence.q.toFixed(3)}`;
  return `${value} in the study (${evidence.events} events over ${evidence.days} days), ${q}, ${evidence.agreeing} of ${evidence.periods} periods agree`;
}

export function setupsOf(book: StudyBook): ExamBookSetup[] {
  return book.setups.filter((setup) => setup.state === 'candidate').map((setup) => ({
    name: setup.name,
    description: setup.description,
    request: { when: setup.when, then: setup.then, side: setup.side, stop: setup.stop, target: setup.target, cost: setup.cost, holdDays: setup.holdDays },
    evidence: evidenceLine(setup),
    modifiers: setup.modifiers.map((modifier) => modifier.condition),
    isMechanical: isMechanical(setup),
    since: tradingDayOf(setup.addedAt / 1000) + 1,
  }));
}

// The exam reads past the lock, so it takes whole series, not the study's locked ones.
async function marketOf(args: Args) {
  const symbol = studySymbol(args);
  const timeframe = studyTimeframe(args);
  const book = await terminal.request('study.book', { symbol, timeframe }) ?? fail(`${symbol} ${timeframe} has no book yet; the exam examines a book.`);
  const lock = await terminal.request('study.exam', { symbol }) ?? fail(`${symbol} has never been studied, so it has no exam window.`);
  const { server, refs } = await archivedRefs(timeframe);
  const ref = refs.find((candidate) => candidate.symbol === symbol);
  if (!server || !ref) fail(`No ${timeframe} history of ${symbol} is in the bar archive.`);
  return { symbol, timeframe, server: server!, ref: ref!, refs, book, examFrom: lock.examFrom };
}

type Market = Awaited<ReturnType<typeof marketOf>>;

const save = (log: ExamLog) => terminal.request('study.saveExamLog', { log: { ...log, updatedAt: Date.now() } });

// A changed book starts a new exam: the old one examined a book that no longer exists.
async function openLog(market: Market): Promise<ExamLog> {
  const saved = await terminal.request('study.examLog', { symbol: market.symbol, timeframe: market.timeframe });
  if (saved && saved.bookUpdatedAt === market.book.updatedAt && saved.examFrom === market.examFrom) return saved;
  const others = market.refs.filter((ref) => ref.symbol !== market.symbol);
  const plan = await runStudy({ kind: 'examPlan', base: market.ref, others, examFrom: market.examFrom });
  const now = Date.now();
  return save({
    server: market.server,
    symbol: market.symbol,
    timeframe: market.timeframe,
    examFrom: market.examFrom,
    bookUpdatedAt: market.book.updatedAt,
    mechanical: market.book.setups.filter(isMechanical).map((setup) => setup.name),
    peers: plan.peers as ExamLog['peers'],
    baseRates: plan.baseRates as ExamLog['baseRates'],
    plan: plan.plan as number[],
    days: [],
    createdAt: now,
    updatedAt: now,
  });
}

async function savedLog(market: Market): Promise<{ log: ExamLog; open: ExamDay }> {
  const log = await terminal.request('study.examLog', { symbol: market.symbol, timeframe: market.timeframe });
  if (!log || log.bookUpdatedAt !== market.book.updatedAt) fail('No exam is open on this book; start it with exam_day.');
  const open = log!.days.find((day) => day.endedAt === null) ?? fail('No exam day is open; start the next with exam_day.');
  return { log: log!, open };
}

const withDay = (log: ExamLog, day: ExamDay): ExamLog => ({ ...log, days: log.days.map((candidate) => (candidate.endedAt === null ? day : candidate)) });

async function serve(market: Market, log: ExamLog, day: ExamDay, step: ScreenStep, orders: Partial<Record<ScreenDecision, ExamTradeOrder>> = {}): Promise<Record<string, unknown>> {
  const digitsOf = async (symbol: string) => (await symbolSpec(symbol))?.digits ?? 5;
  const peers = await Promise.all(log.peers.flatMap((peer) => {
    const ref = market.refs.find((candidate) => candidate.symbol === peer.symbol);
    return ref ? [digitsOf(peer.symbol).then((digits) => ({ ...ref, digits, correlation: peer.correlation }))] : [];
  }));
  const setups = setupsOf(market.book);
  const sources = setups.flatMap(({ request, modifiers }) => [request.when, request.then, request.stop, request.target, ...modifiers]);
  const names = namedSymbols(sources, market.refs.filter((ref) => ref.symbol !== market.symbol && isNameable(ref.symbol)).map((ref) => ref.symbol));
  const pairs = sources.some((source) => source?.includes('strength.')) ? await pairRefs(market.refs) : [];
  const { cost } = await tradeCost(market.symbol, undefined);
  return runStudy({
    kind: 'examDay',
    base: market.ref,
    digits: await digitsOf(market.symbol),
    peers,
    named: market.refs.filter((ref) => names.includes(ref.symbol)),
    pairs,
    examFrom: log.examFrom,
    day: day.day,
    step,
    number: log.plan.indexOf(day.day) + 1,
    total: log.plan.length,
    setups,
    orders,
    orderCost: cost,
  });
}

function nextStep(day: ExamDay, log: ExamLog): string {
  const step = stepOf(day.step);
  if (!step.isDecision) return 'The day is scored. Start the next with exam_day.';
  if (day.decisions.some((decision) => decision.step === day.step)) return 'Your decision is in; call exam_reveal for the next part.';
  const book = log.mechanical.length ? ` Mechanical-book setups you may take or pass: ${log.mechanical.join('; ')}.` : ' The mechanical book is empty: no trade setup was a discovery in the study.';
  return `Decide at the ${step.label} with exam_decide: odds up, flat and down that the day closes up, within 0.25 daily ATR, or down from here; your plan; which mechanical-book setups to take if they arm before the next decision (take); and, if you would trade on your own read, one trade (side, stop and target in the prices shown).${book}`;
}

// exam_day: the open exam day at its step, or the next exam day in date order.
export async function examDayTool(args: Args) {
  const market = await marketOf(args);
  let log = await openLog(market);
  let day = log.days.find((candidate) => candidate.endedAt === null);
  if (!day) {
    const next = log.plan[log.days.length];
    if (next === undefined) return { done: true, note: 'Every exam day is decided. The result is on the Study page for the user.' };
    day = { day: next, step: 'londonOpen', prices: {}, decisions: [], bookTrades: [], startedAt: Date.now(), endedAt: null };
    log = await save({ ...log, days: [...log.days, day] });
  }
  const { price, ...shown } = await serve(market, log, day, day.step);
  if (typeof price === 'number' && day.prices[day.step as ScreenDecision] === undefined) {
    day = { ...day, prices: { ...day.prices, [day.step]: price } };
    await save(withDay(log, day));
  }
  return { ...shown, next: nextStep(day, log) };
}

function oddsOf(args: Args): ScreenOdds {
  const values = screenOutcomes.map(({ key }) => args[key]);
  if (!values.every((value) => typeof value === 'number' && value >= 0)) fail('Give up, flat and down as odds of 0 or more.');
  const total = (values as number[]).reduce((sum, value) => sum + value, 0);
  if (Math.abs(total - 1) > 0.02 && Math.abs(total - 100) > 2) fail(`up, flat and down must add up to 1 (or to 100 as percentages); they add up to ${total}.`);
  return Object.fromEntries(screenOutcomes.map(({ key }, index) => [key, (values[index] as number) / total])) as unknown as ScreenOdds;
}

function orderOf(args: Args, price: number): ExamTradeOrder | null {
  if (args.side === undefined || args.side === null) return null;
  const side = args.side === 'long' || args.side === 'short' ? args.side : fail('side must be "long" or "short".');
  const stop = typeof args.stop === 'number' ? args.stop : fail('A trade needs a stop: a price as shown.');
  const target = args.target === undefined || args.target === null ? null : typeof args.target === 'number' ? args.target : fail('target must be a price as shown.');
  const isLong = side === 'long';
  if (isLong ? stop >= price : stop <= price) fail(`A ${side} stop goes ${isLong ? 'below' : 'above'} the price, ${price}.`);
  if (target !== null && (isLong ? target <= price : target >= price)) fail(`A ${side} target goes ${isLong ? 'above' : 'below'} the price, ${price}.`);
  return { side, stop, target };
}

// exam_decide: the decision at the open the exam day stands at.
export async function examDecideTool(args: Args) {
  const market = await marketOf(args);
  const { log, open } = await savedLog(market);
  const step = stepOf(open.step);
  if (!step.isDecision) fail('The day is over and scored; start the next with exam_day.');
  if (open.decisions.some((decision) => decision.step === open.step)) fail(`Your decision at the ${step.label} is in; call exam_reveal.`);
  const price = open.prices[open.step as ScreenDecision] ?? fail('Read the day with exam_day before deciding.');
  const plan = typeof args.plan === 'string' && args.plan.trim() ? args.plan.trim() : fail('plan is required: what you expect and why.');
  if (plan.length > MAX_TEXT) fail(`plan is limited to ${MAX_TEXT} characters.`);
  const take = args.take === undefined ? [] : Array.isArray(args.take) && args.take.every((name) => typeof name === 'string') ? args.take as string[] : fail('take is a list of setup names.');
  const unknown = take.filter((name) => !log.mechanical.includes(name));
  if (unknown.length) fail(`${unknown.join(', ')} ${unknown.length === 1 ? 'is' : 'are'} not in the mechanical book. ${log.mechanical.length ? `It holds: ${log.mechanical.join('; ')}.` : 'It is empty.'}`);
  const odds = oddsOf(args);
  const trade = orderOf(args, price);
  const decision: ExamDecision = { step: open.step as ScreenDecision, odds, plan, take, trade, madeAt: Date.now(), outcome: null, move: null, brier: null, baseBrier: null, tradeR: null };
  const day: ExamDay = { ...open, decisions: [...open.decisions, decision] };
  await save(withDay(log, day));
  const odd = screenOutcomes.map(({ key }) => `${key} ${percent(odds[key])}`).join(', ');
  return { recorded: `Decision at the ${step.label}: ${odd}; taking ${take.length ? take.join('; ') : 'no book setup'}${trade ? `; ${trade.side} with stop ${trade.stop}${trade.target === null ? '' : ` and target ${trade.target}`}` : ''}.`, next: nextStep(day, log) };
}

// exam_reveal: the next part of the open exam day; the close scores it.
export async function examRevealTool(args: Args) {
  const market = await marketOf(args);
  const { log, open } = await savedLog(market);
  const step = stepOf(open.step);
  if (!step.isDecision) fail('The day is over and scored; start the next with exam_day.');
  if (!open.decisions.some((decision) => decision.step === open.step)) fail(`Decide at the ${step.label} with exam_decide first; the day is revealed only after you do.`);
  const following = screenSteps[screenSteps.findIndex((candidate) => candidate.key === open.step) + 1].key;
  const orders = Object.fromEntries(open.decisions.flatMap((decision) => (decision.trade ? [[decision.step, decision.trade]] : [])));
  const { results, bookTrades, offBook, price, ...shown } = await serve(market, log, open, following, stepOf(following).isDecision ? {} : orders);
  if (!results) {
    const day: ExamDay = { ...open, step: following, prices: typeof price === 'number' ? { ...open.prices, [following]: price } : open.prices };
    await save(withDay(log, day));
    return { ...shown, next: nextStep(day, log) };
  }
  const outcomes = results as Record<ScreenDecision, ScreenResult>;
  const trades = offBook as Partial<Record<ScreenDecision, number | null>>;
  const decisions = open.decisions.map((decision) => {
    const { outcome, move } = outcomes[decision.step];
    return { ...decision, outcome, move, brier: brier(decision.odds, outcome), baseBrier: brier(log.baseRates[decision.step], outcome), tradeR: trades[decision.step] ?? null };
  });
  const taken = (bookTrades as Omit<ExamBookTrade, 'isTaken'>[]).map((trade) => ({ ...trade, isTaken: open.decisions.find((decision) => decision.step === trade.decision)?.take.includes(trade.setup) ?? false }));
  const day: ExamDay = { ...open, step: following, decisions, bookTrades: taken, endedAt: Date.now() };
  await save(withDay(log, day));
  const scores = [
    ...decisions.map((decision) => `${stepOf(decision.step).label}: it closed ${decision.outcome}, your Brier ${decision.brier!.toFixed(3)} against ${decision.baseBrier!.toFixed(3)} for the base rates${decision.trade ? `; your ${decision.trade.side} made ${decision.tradeR === null ? 'no trade (the stop was on the wrong side at entry)' : signedR(decision.tradeR)}` : ''}.`),
    ...taken.map((trade) => `${trade.setup} armed under your ${stepOf(trade.decision).label} decision and made ${signedR(trade.r)}; you ${trade.isTaken ? 'took' : 'passed'} it.`),
  ];
  return { ...shown, scores, next: nextStep(day, log) };
}
