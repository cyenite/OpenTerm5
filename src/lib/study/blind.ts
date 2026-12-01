import type { Bar } from '@meridian/charts';
import { screenOutcomes, screenSteps, type ScreenDecision, type ScreenOdds, type ScreenOutcome, type ScreenPlanDay, type ScreenStep } from '../../../shared/study';
import { readChart, type ChartReading } from '../agent/chart-read';
import { eventLabel, readingText, type ReadingFormat } from '../agent/reading-text';
import { zoneOffsetMs } from '../server-clock';
import { decisionBar } from './forecast';
import { tapePhases, type Tape, type TapeOutcomes, type TradingDay } from './model';
import { seeded, shapesOf } from './shapes';

// Screen time: study days served as a trader flips through charts, without lookahead and without
// anything a model could remember them by. Blind, the market is "Pair A", prices are rebased so the
// day opens at 100, and times are New York times counted from the study day ("D-1 Mon 19:00"); the
// readings are read_chart's, made from the real bars, so round numbers stay where the real price put
// them. Named days show everything, for the recognition check.

// A close within this many of the day's ATRs of the price at the decision is flat.
export const FLAT_ATR = 0.25;
// Days of history a study day needs before it, for its daily reading.
const HISTORY_DAYS = 30;
const DAY_MS = 86_400_000;
const NEW_YORK = 'America/New_York';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const decisions = screenSteps.filter((step) => step.isDecision);
// What a decision reads, from the widest timeframe down.
const frames = {
  londonOpen: [
    { label: 'D1', seconds: 86_400, bars: 60 },
    { label: 'H4', seconds: 14_400, bars: 120 },
    { label: 'H1', seconds: 3_600, bars: 120 },
    { label: 'M15', seconds: 900, bars: 192 },
  ],
  newYorkOpen: [
    { label: 'H1', seconds: 3_600, bars: 120 },
    { label: 'M15', seconds: 900, bars: 192 },
  ],
} as const;
const peerFrames = [
  { label: 'H1', seconds: 3_600, bars: 120 },
  { label: 'M15', seconds: 900, bars: 192 },
] as const;

const ratio = (value: number) => Number(value.toFixed(2));
const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}`;
const percent = (value: number) => `${Math.round(value * 100)}%`;
const pad = (value: number) => String(value).padStart(2, '0');
const labelOf = (step: ScreenStep) => screenSteps.find((candidate) => candidate.key === step)!.label;

export interface ScreenSeries {
  readonly tape: Tape;
  readonly symbol: string;
  readonly digits: number;
}

export interface ScreenPeerSeries extends ScreenSeries {
  readonly correlation: number;
}

export interface ScreenView {
  // What the day is called: "Study day" in screen time, "Exam day" in the exam.
  readonly title: string;
  readonly base: ScreenSeries;
  readonly outcomes: TapeOutcomes;
  readonly peers: readonly ScreenPeerSeries[];
  readonly day: TradingDay;
  readonly isNamed: boolean;
  readonly number: number;
  readonly total: number;
}

export interface ScreenResult {
  readonly outcome: ScreenOutcome;
  readonly move: number;
}

// A day that can be served: complete, with history behind it and both decisions on the tape.
function isServable(day: TradingDay, index: number, outcomes: TapeOutcomes): boolean {
  return index >= HISTORY_DAYS && day.isComplete && day.atr > 0 && decisions.every(({ key }) => {
    const bar = decisionBar(day, key);
    return bar !== null && Number.isFinite(outcomes.closeChange[bar]);
  });
}

export function studyDays(tape: Tape, outcomes: TapeOutcomes, examFrom: number): TradingDay[] {
  return tape.days.filter((day, index) => day.day < examFrom && isServable(day, index, outcomes));
}

export function examDays(tape: Tape, outcomes: TapeOutcomes, examFrom: number): TradingDay[] {
  return tape.days.filter((day, index) => day.day >= examFrom && isServable(day, index, outcomes));
}

export function screenResult(outcomes: TapeOutcomes, day: TradingDay, decision: ScreenDecision): ScreenResult {
  const move = outcomes.closeChange[decisionBar(day, decision)!] / day.atr;
  return { outcome: move > FLAT_ATR ? 'up' : move < -FLAT_ATR ? 'down' : 'flat', move };
}

export function baseRates(outcomes: TapeOutcomes, days: readonly TradingDay[]): Record<ScreenDecision, ScreenOdds> {
  const rates = (decision: ScreenDecision): ScreenOdds => {
    const results = days.map((day) => screenResult(outcomes, day, decision).outcome);
    return Object.fromEntries(screenOutcomes.map(({ key }) => [key, results.filter((result) => result === key).length / results.length])) as unknown as ScreenOdds;
  };
  return { londonOpen: rates('londonOpen'), newYorkOpen: rates('newYorkOpen') };
}

// The Brier score of odds over the three outcomes: 0 is a sure and right forecast, 2 a sure and wrong one.
export function brier(odds: ScreenOdds, outcome: ScreenOutcome): number {
  return screenOutcomes.reduce((sum, { key }) => sum + (odds[key] - (key === outcome ? 1 : 0)) ** 2, 0);
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

// A sample stratified by day shape and by the day's range against its ATR (in thirds), so dull days
// come in their share; drawn in a random order, with the named days spread evenly through it.
export function sampleStudyDays(tape: Tape, days: readonly TradingDay[], count: number, named: number, seed: number): ScreenPlanDay[] {
  const random = seeded(seed);
  const shapes = shapesOf(tape);
  const shapeOf = new Map(shapes ? shapes.days.map((day, index) => [day.day, shapes.assignment[index]] as const) : []);
  const widths = days.map((day) => (day.high - day.low) / day.atr).sort((left, right) => left - right);
  const third = (day: TradingDay) => {
    const width = (day.high - day.low) / day.atr;
    return width <= widths[Math.floor(widths.length / 3)] ? 0 : width <= widths[Math.floor((2 * widths.length) / 3)] ? 1 : 2;
  };
  const strata = new Map<string, TradingDay[]>();
  for (const day of days) {
    const key = `${shapeOf.get(day.day) ?? 0}|${third(day)}`;
    strata.set(key, [...(strata.get(key) ?? []), day]);
  }
  const total = Math.min(count, days.length);
  const quotas = [...strata].map(([key, members]) => ({ key, members, exact: (members.length * total) / days.length }));
  const counts = new Map(quotas.map((quota) => [quota.key, Math.floor(quota.exact)]));
  const short = total - [...counts.values()].reduce((sum, value) => sum + value, 0);
  [...quotas].sort((left, right) => (right.exact % 1) - (left.exact % 1) || left.key.localeCompare(right.key)).slice(0, short).forEach((quota) => counts.set(quota.key, counts.get(quota.key)! + 1));
  const picked = quotas.flatMap((quota) => shuffle(quota.members, random).slice(0, counts.get(quota.key)));
  return shuffle(picked, random).map((day, index) => ({ day: day.day, isNamed: Math.floor(((index + 1) * named) / total) > Math.floor((index * named) / total) }));
}

// The last bar at or before a time, by binary search; -1 before the first.
function atOrBefore(times: Float64Array, time: number): number {
  let low = 0;
  let high = times.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (times[middle] <= time) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

// Bars of a timeframe built from the tape's on the broker's clock, as its charts are: the last `count`
// of them ending with the tape bar `until`, in chart milliseconds.
function framesUntil(tape: Tape, until: number, seconds: number, count: number): Bar[] {
  const bars: Bar[] = [];
  for (let index = until; index >= 0; index--) {
    const time = Math.floor(tape.time[index] / seconds) * seconds * 1000;
    const last = bars[bars.length - 1];
    if (last && last.time === time) {
      bars[bars.length - 1] = { ...last, open: tape.open[index], high: Math.max(last.high, tape.high[index]), low: Math.min(last.low, tape.low[index]), volume: (last.volume ?? 0) + tape.volume[index] };
    } else {
      if (bars.length === count) break;
      bars.push({ time, open: tape.open[index], high: tape.high[index], low: tape.low[index], close: tape.close[index], volume: tape.volume[index] });
    }
  }
  return bars.reverse();
}

function readFrame(tape: Tape, until: number, frame: { seconds: number; bars: number }, since: number | null = null): ChartReading | null {
  if (frame.seconds < tape.period) return null;
  return readChart(framesUntil(tape, until, frame.seconds, frame.bars), frame.seconds * 1000, since);
}

export function viewFormat(view: ScreenView, series: ScreenSeries, day: TradingDay): ReadingFormat {
  const { tape } = view.base;
  const time = (chartMs: number) => {
    const at = Math.max(0, atOrBefore(tape.time, chartMs / 1000));
    const utcMs = (tape.utc[at] + chartMs / 1000 - tape.time[at]) * 1000;
    const local = new Date(utcMs + zoneOffsetMs(NEW_YORK, utcMs));
    const clock = `${WEEKDAYS[local.getUTCDay()]} ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
    if (view.isNamed) return `${local.toISOString().slice(0, 10)} ${clock}`;
    const offset = Math.floor(local.getTime() / DAY_MS) - view.day.day;
    return `D${offset === 0 ? '' : offset > 0 ? `+${offset}` : offset} ${clock}`;
  };
  const scale = 100 / day.open;
  const price = view.isNamed ? (value: number) => Number(value.toFixed(series.digits)) : (value: number) => Number((value * scale).toFixed(3));
  return { price, time };
}

const clockOf = (label: string) => label.slice(-5);

function seriesName(view: ScreenView, series: ScreenSeries, index: number | null): string {
  if (view.isNamed) return series.symbol;
  return index === null ? 'Pair A' : `Peer ${index + 1}`;
}

function relation(view: ScreenView, correlation: number): string {
  const strength = Math.abs(correlation) >= 0.7 ? 'closely' : Math.abs(correlation) >= 0.4 ? 'loosely' : 'barely';
  return `${correlation >= 0 ? `usually moves with ${view.isNamed ? view.base.symbol : 'Pair A'}` : `usually moves against ${view.isNamed ? view.base.symbol : 'Pair A'}`}, ${strength} (daily correlation ${signed(correlation)})`;
}

// What a trader knows of the day at a bar: where it opened, the sessions so far, and yesterday's and last week's extremes.
export function dayContext(series: ScreenSeries, day: TradingDay, bar: number, format: ReadingFormat): string[] {
  const { tape } = series;
  const { price, time } = format;
  const close = tape.close[bar];
  const lines = [
    `Opened ${price(day.open)} at ${time(tape.time[day.first] * 1000)}; now ${price(close)} (${signed((close - day.open) / day.atr)} daily ATR), day so far ${price(tape.dayLow[bar])} to ${price(tape.dayHigh[bar])}; daily ATR ${price(day.atr)}.`,
  ];
  tapePhases.forEach((phase, index) => {
    const range = day.phases[index];
    if (!range || range.last > bar) return;
    const width = range.high - range.low;
    // At the tape's last bar (live, today) the session it is in has not ended yet.
    const isOpen = range.last === bar && bar === tape.length - 1;
    lines.push(`${phase.label}${isOpen ? ' so far' : ''}: ${price(range.low)} to ${price(range.high)} (${ratio(width / day.atr)} daily ATR); price ${width > 0 ? percent((close - range.low) / width) : 'n/a'} of the way up it.`);
  });
  if (Number.isFinite(day.previousHigh)) lines.push(`Previous day: high ${price(day.previousHigh)}, low ${price(day.previousLow)}, close ${price(day.previousClose)}.`);
  if (Number.isFinite(day.previousWeekHigh)) lines.push(`Previous week: high ${price(day.previousWeekHigh)}, low ${price(day.previousWeekLow)}.`);
  return lines;
}

function degreeSummary(reading: ChartReading, format: ReadingFormat): Record<string, string> {
  return Object.fromEntries(reading.structure.degrees.map((degree) => {
    const last = degree.events.at(-1);
    return [degree.degree, `${degree.trend ?? 'no trend yet'}${last ? `; last ${eventLabel(last)} at ${format.time(last.time)}` : ''}; momentum ${degree.momentum}`];
  }));
}

function peerReading(view: ScreenView, peer: ScreenPeerSeries, index: number, baseBar: number) {
  const day = peer.tape.days.find((candidate) => candidate.day === view.day.day);
  const bar = atOrBefore(peer.tape.time, view.base.tape.time[baseBar]);
  const name = seriesName(view, peer, index);
  if (!day || bar < day.first) return { name, relation: relation(view, peer.correlation), note: 'No bars for this day.' };
  const format = viewFormat(view, peer, day);
  return {
    name,
    relation: relation(view, peer.correlation),
    day: dayContext(peer, day, bar, format),
    ...Object.fromEntries(peerFrames.filter((frame) => frame.seconds >= peer.tape.period).map((frame) => {
      const reading = readFrame(peer.tape, bar, frame);
      return [frame.label, reading ? degreeSummary(reading, format) : 'too few bars'];
    })),
  };
}

function decisionRead(view: ScreenView, decision: ScreenDecision) {
  const bar = decisionBar(view.day, decision)!;
  const format = viewFormat(view, view.base, view.day);
  return {
    decision: `${labelOf(decision)}, after the bar ending ${clockOf(format.time((view.base.tape.time[bar] + view.base.tape.period) * 1000))}.`,
    day: dayContext(view.base, view.day, bar, format),
    readings: Object.fromEntries(frames[decision].filter((frame) => frame.seconds >= view.base.tape.period).map((frame) => {
      const reading = readFrame(view.base.tape, bar, frame);
      return [frame.label, reading ? readingText(reading, format) : 'too few bars'];
    })),
    peers: view.peers.map((peer, index) => peerReading(view, peer, index, bar)),
  };
}

// A session once it is over: its range and when each end was made, what it took, how it went hour by
// hour, its structure events on M15, and where it closed from the decision before it.
function sessionReveal(view: ScreenView, phaseIndex: number, from: ScreenDecision): string[] {
  const { tape } = view.base;
  const { day } = view;
  const range = day.phases[phaseIndex];
  const format = viewFormat(view, view.base, day);
  const { price, time } = format;
  const label = tapePhases[phaseIndex].label;
  if (!range) return [`${label}: no bars.`];
  const at = (index: number) => time(tape.time[index] * 1000);
  let highAt = range.first;
  let lowAt = range.first;
  for (let index = range.first; index <= range.last; index++) {
    if (tape.high[index] > tape.high[highAt]) highAt = index;
    if (tape.low[index] < tape.low[lowAt]) lowAt = index;
  }
  const before = range.first - 1;
  const known = [
    ...day.phases.slice(0, phaseIndex).flatMap((earlier, index) => (earlier ? [{ name: `the ${tapePhases[index].label} high`, level: earlier.high, isHigh: true }, { name: `the ${tapePhases[index].label} low`, level: earlier.low, isHigh: false }] : [])),
    ...(Number.isFinite(day.previousHigh) ? [{ name: 'the previous day\'s high', level: day.previousHigh, isHigh: true }, { name: 'the previous day\'s low', level: day.previousLow, isHigh: false }] : []),
    ...(Number.isFinite(day.previousWeekHigh) ? [{ name: 'the previous week\'s high', level: day.previousWeekHigh, isHigh: true }, { name: 'the previous week\'s low', level: day.previousWeekLow, isHigh: false }] : []),
  ];
  const taken = known.flatMap(({ name, level, isHigh }) => {
    // Equal is not taken: the Asian high is the day's high until something trades above it.
    const wasTaken = isHigh ? tape.dayHigh[before] > level : tape.dayLow[before] < level;
    if (wasTaken) return [];
    for (let index = range.first; index <= range.last; index++) {
      if (isHigh ? tape.high[index] > level : tape.low[index] < level) return [`${name} (${price(level)}) at ${clockOf(at(index))}`];
    }
    return [];
  });
  const hours: string[] = [];
  for (let index = range.first; index <= range.last; index++) {
    const isLastOfHour = index === range.last || Math.floor(tape.minute[index + 1] / 60) !== Math.floor(tape.minute[index] / 60);
    if (isLastOfHour) hours.push(`${clockOf(time((tape.time[index] + tape.period) * 1000))} ${price(tape.close[index])}`);
  }
  const decisionAt = decisionBar(day, from)!;
  const m15 = readFrame(tape, range.last, { seconds: 900, bars: 192 }, tape.time[range.first] * 1000);
  const events = m15 ? m15.structure.degrees.flatMap((degree) => degree.events.map((event) => `${degree.degree} ${eventLabel(event)} at ${clockOf(time(event.time))}`)) : [];
  return [
    `${label} session, ${clockOf(at(range.first))} to ${clockOf(time((tape.time[range.last] + tape.period) * 1000))}: high ${price(range.high)} at ${clockOf(at(highAt))}, low ${price(range.low)} at ${clockOf(at(lowAt))}, closed ${price(range.close)} (${signed((range.close - tape.close[decisionAt]) / day.atr)} daily ATR from the ${labelOf(from)}).`,
    taken.length ? `Took ${taken.join('; ')}.` : 'Took none of the levels set before it.',
    `Hourly closes: ${hours.join(', ')}.`,
    events.length ? `On M15: ${events.join('; ')}.` : 'No structure events on M15.',
  ];
}

function headline(view: ScreenView, step: ScreenStep): string {
  const weekday = DAY_NAMES[new Date(view.day.day * DAY_MS).getUTCDay()];
  const who = view.isNamed ? `named: ${view.base.symbol} on ${weekday} ${new Date(view.day.day * DAY_MS).toISOString().slice(0, 10)}, real prices and dates` : `blind: Pair A on a ${weekday}; prices rebased so the day opened at 100, times in New York time counted from the day D`;
  return `${view.title} ${view.number} of ${view.total}, ${who}. ${labelOf(step)}.`;
}

// One step of a study day: the reading at a decision (with the session just ended, at New York), or
// the rest of the day and how each decision's forecast came out.
export function screenStep(view: ScreenView, step: ScreenStep): Record<string, unknown> {
  if (step === 'londonOpen') return { headline: headline(view, step), ...decisionRead(view, 'londonOpen') };
  if (step === 'newYorkOpen') return { headline: headline(view, step), london: sessionReveal(view, 1, 'londonOpen'), ...decisionRead(view, 'newYorkOpen') };
  const { tape } = view.base;
  const { day } = view;
  const { price, time } = viewFormat(view, view.base, day);
  const results = Object.fromEntries(decisions.map(({ key }) => [key, screenResult(view.outcomes, day, key)])) as Record<ScreenDecision, ScreenResult>;
  return {
    headline: headline(view, step),
    newYork: sessionReveal(view, 2, 'newYorkOpen'),
    day: `Open ${price(day.open)}, high ${price(day.high)} at ${time(tape.time[day.highIndex] * 1000)}, low ${price(day.low)} at ${time(tape.time[day.lowIndex] * 1000)}, close ${price(day.close)}.`,
    outcomes: decisions.map(({ key, label }) => `From the ${label} the day closed ${signed(results[key].move)} daily ATR: ${results[key].outcome} (flat is within ${FLAT_ATR}).`),
    results,
  };
}
