import { screenOutcomes, screenSteps, type ScreenDay, type ScreenDecision, type ScreenForecast, type ScreenLog, type ScreenOdds, type ScreenStep } from '../../../shared/study';
import { terminal } from '../session';
import { brier, type ScreenResult } from '../study/blind';
import { describeScreen, summarizeScreen } from '../study/screen-score';
import { archivedRef, symbolSpec } from './archive-tape';
import { studySymbol, studyTimeframe } from './profile-tool';
import { runStudy } from './study-client';
import { fail, type Args } from './tool-support';

// Screen time: study_day serves a market's study days one step at a time, study_note keeps the
// forecast made at each decision and the tell at the close, and study_reveal shows the next part only
// once the forecast is in. Everything is saved as it happens, so a day survives a reload.

const STUDY_DAYS = 80;
const NAMED_DAYS = 20;
const MAX_TEXT = 3000;
// A tell as study_tells lists it; eighty of them must fit one tool result.
const MAX_TELL = 600;

const stepOf = (key: ScreenStep) => screenSteps.find((step) => step.key === key)!;
const percent = (value: number) => `${Math.round(value * 100)}%`;
const oddsText = (odds: ScreenOdds) => screenOutcomes.map(({ key }) => `${key} ${percent(odds[key])}`).join(', ');

// A stable seed per market, so its sample is the same however often it is drawn.
function seedOf(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619) >>> 0;
  return (hash % 2147483646) + 1;
}

async function marketOf(args: Args) {
  const symbol = studySymbol(args);
  const timeframe = studyTimeframe(args);
  return { symbol, timeframe, ...(await archivedRef(symbol, timeframe)) };
}

type Market = Awaited<ReturnType<typeof marketOf>>;

const save = (log: ScreenLog) => terminal.request('study.saveScreen', { log: { ...log, updatedAt: Date.now() } });

async function openLog(market: Market): Promise<ScreenLog> {
  const saved = await terminal.request('study.screen', { symbol: market.symbol, timeframe: market.timeframe });
  if (saved) return saved;
  const others = market.refs.filter((ref) => ref.symbol !== market.symbol);
  const plan = await runStudy({ kind: 'screenPlan', base: market.ref, others, examFrom: market.examFrom, days: STUDY_DAYS, named: NAMED_DAYS, seed: seedOf(`${market.server}|${market.symbol}|${market.timeframe}`) });
  const now = Date.now();
  return save({ server: market.server, symbol: market.symbol, timeframe: market.timeframe, examFrom: plan.examFrom as number, peers: plan.peers as ScreenLog['peers'], baseRates: plan.baseRates as ScreenLog['baseRates'], plan: plan.plan as ScreenLog['plan'], days: [], createdAt: now, updatedAt: now });
}

async function savedLog(market: Market): Promise<{ log: ScreenLog; open: ScreenDay }> {
  const log = await terminal.request('study.screen', { symbol: market.symbol, timeframe: market.timeframe }) ?? fail('Screen time has not started on this market; start it with study_day.');
  const open = log.days.find((day) => day.endedAt === null) ?? fail('No study day is open; start the next with study_day.');
  return { log, open };
}

const withDay = (log: ScreenLog, day: ScreenDay): ScreenLog => ({ ...log, days: log.days.map((candidate) => (candidate.endedAt === null ? day : candidate)) });

async function serve(market: Market, log: ScreenLog, day: ScreenDay, step: ScreenStep): Promise<Record<string, unknown>> {
  const digitsOf = async (symbol: string) => (await symbolSpec(symbol))?.digits ?? 5;
  const peers = await Promise.all(log.peers.flatMap((peer) => {
    const ref = market.refs.find((candidate) => candidate.symbol === peer.symbol);
    return ref ? [digitsOf(peer.symbol).then((digits) => ({ ...ref, digits, correlation: peer.correlation }))] : [];
  }));
  const number = log.plan.findIndex((item) => item.day === day.day) + 1;
  return runStudy({ kind: 'screenDay', base: market.ref, digits: await digitsOf(market.symbol), peers, day: day.day, step, isNamed: day.isNamed, number, total: log.plan.length });
}

function nextStep(day: ScreenDay): string {
  const step = stepOf(day.step);
  if (!step.isDecision) return day.tell ? 'Start the next day with study_day.' : 'Write the tell with study_note kind "tell": what happened, which of your scenarios played, and what was visible at each decision that pointed to it, or that nothing did.';
  if (day.forecasts.some((forecast) => forecast.step === day.step)) return 'Your forecast is in; call study_reveal for the next part.';
  return `Commit at the ${step.label} with study_note kind "forecast": your plan (expected day, scenarios with triggers, invalidation and targets) and odds up, flat and down that the day closes up, within 0.25 daily ATR, or down from here. Then call study_reveal.`;
}

function scored(forecast: ScreenForecast, results: Record<ScreenDecision, ScreenResult>, log: ScreenLog): ScreenForecast {
  const { outcome, move } = results[forecast.step];
  return { ...forecast, outcome, move, brier: brier(forecast.odds, outcome), baseBrier: brier(log.baseRates[forecast.step], outcome) };
}

const scoreLine = (forecast: ScreenForecast) => `${stepOf(forecast.step).label}: you gave ${oddsText(forecast.odds)}; it closed ${forecast.outcome}, Brier ${forecast.brier!.toFixed(3)} (the base rates would score ${forecast.baseBrier!.toFixed(3)}; lower is better).`;

// study_day: the open day's current step, or the next day of the sample (drawn the first time).
export async function studyDayTool(args: Args) {
  const market = await marketOf(args);
  let log = await openLog(market);
  let day = log.days.find((candidate) => candidate.endedAt === null);
  if (!day) {
    const next = log.plan[log.days.length];
    if (!next) return { done: true, summary: describeScreen(summarizeScreen(log)) };
    day = { day: next.day, isNamed: next.isNamed, step: 'londonOpen', forecasts: [], tell: null, startedAt: Date.now(), endedAt: null };
    log = await save({ ...log, days: [...log.days, day] });
  }
  const { results: _results, ...shown } = await serve(market, log, day, day.step);
  const scores = day.forecasts.filter((forecast) => forecast.brier !== null).map(scoreLine);
  return { ...shown, ...(scores.length ? { scores } : {}), next: nextStep(day) };
}

function oddsOf(args: Args): ScreenOdds {
  const values = screenOutcomes.map(({ key }) => args[key]);
  if (!values.every((value) => typeof value === 'number' && value >= 0)) fail('Give up, flat and down as odds of 0 or more.');
  const total = (values as number[]).reduce((sum, value) => sum + value, 0);
  const isFraction = Math.abs(total - 1) <= 0.02;
  if (!isFraction && Math.abs(total - 100) > 2) fail(`up, flat and down must add up to 1 (or to 100 as percentages); they add up to ${total}.`);
  return Object.fromEntries(screenOutcomes.map(({ key }, index) => [key, (values[index] as number) / total])) as unknown as ScreenOdds;
}

// study_note: the forecast at the decision the day stands at, or the tell once it is over.
export async function studyNoteTool(args: Args) {
  const market = await marketOf(args);
  const { log, open } = await savedLog(market);
  const text = typeof args.text === 'string' && args.text.trim() ? args.text.trim() : fail('text is required: your plan, or the tell.');
  if (text.length > MAX_TEXT) fail(`text is limited to ${MAX_TEXT} characters.`);
  const step = stepOf(open.step);
  if (args.kind === 'forecast') {
    if (!step.isDecision) fail('The day is over; write the tell with kind "tell".');
    if (open.forecasts.some((forecast) => forecast.step === open.step)) fail(`Your forecast at the ${step.label} is already in; call study_reveal.`);
    const odds = oddsOf(args);
    const day: ScreenDay = { ...open, forecasts: [...open.forecasts, { step: open.step as ScreenDecision, odds, plan: text, madeAt: Date.now(), outcome: null, move: null, brier: null, baseBrier: null }] };
    await save(withDay(log, day));
    return { recorded: `Forecast at the ${step.label}: ${oddsText(odds)}.`, next: nextStep(day) };
  }
  if (args.kind === 'tell') {
    if (step.isDecision) fail(`The day is not over: commit at the ${step.label} and reveal it first.`);
    const day: ScreenDay = { ...open, tell: text, endedAt: Date.now() };
    const saved = await save(withDay(log, day));
    return { recorded: 'Tell kept.', progress: describeScreen(summarizeScreen(saved)), next: nextStep(day) };
  }
  return fail('kind must be "forecast" or "tell".');
}

// study_tells: every finished day's tell, with how its forecasts came out, for grouping into ideas.
export async function studyTellsTool(args: Args) {
  const market = await marketOf(args);
  const log = await terminal.request('study.screen', { symbol: market.symbol, timeframe: market.timeframe }) ?? fail('Screen time has not started on this market; study days with study_day first.');
  const days = log.days.map((day, index) => ({ day, number: index + 1 })).filter(({ day }) => day.endedAt !== null && day.tell);
  const outcome = (forecast: ScreenForecast) => `${stepOf(forecast.step).label} closed ${forecast.outcome} (${forecast.move! >= 0 ? '+' : ''}${forecast.move!.toFixed(2)} daily ATR), Brier ${forecast.brier!.toFixed(3)}`;
  return {
    days: days.length,
    summary: describeScreen(summarizeScreen(log)),
    tells: days.map(({ day, number }) => `Day ${number}${day.isNamed ? ' (named)' : ''}: ${day.forecasts.filter((forecast) => forecast.outcome !== null).map(outcome).join('; ')}. Tell: ${day.tell!.length > MAX_TELL ? `${day.tell!.slice(0, MAX_TELL)}…` : day.tell}`),
  };
}

// study_reveal: the next part of the open day, once the forecast for where it stands is in.
export async function studyRevealTool(args: Args) {
  const market = await marketOf(args);
  const { log, open } = await savedLog(market);
  const step = stepOf(open.step);
  if (!step.isDecision) fail('The day is fully revealed; write the tell with study_note kind "tell".');
  if (!open.forecasts.some((forecast) => forecast.step === open.step)) fail(`Commit at the ${step.label} with study_note kind "forecast" first; the day is revealed only after you do.`);
  const following = screenSteps[screenSteps.findIndex((candidate) => candidate.key === open.step) + 1].key;
  const { results, ...shown } = await serve(market, log, open, following);
  const forecasts = results ? open.forecasts.map((forecast) => scored(forecast, results as Record<ScreenDecision, ScreenResult>, log)) : open.forecasts;
  const day: ScreenDay = { ...open, step: following, forecasts };
  await save(withDay(log, day));
  return { ...shown, ...(results ? { scores: forecasts.map(scoreLine) } : {}), next: nextStep(day) };
}
