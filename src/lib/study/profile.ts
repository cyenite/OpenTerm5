import { tapePhases, type PhaseRange, type TapePhase, type TradingDay } from './model';

export interface Percentiles {
  readonly p10: number;
  readonly p25: number;
  readonly p50: number;
  readonly p75: number;
  readonly p90: number;
}

export interface HourProfile {
  readonly hour: number;
  readonly rangeAtr: number;
  readonly share: number;
}

export interface PhaseProfile {
  readonly phase: TapePhase;
  readonly rangeAtr: number;
  readonly highShare: number;
  readonly lowShare: number;
}

export interface WeekdayProfile {
  readonly weekday: number;
  readonly days: number;
  readonly rangeAtr: number;
}

export interface DayTypes {
  readonly trend: number;
  readonly range: number;
  readonly mixed: number;
}

export interface AfterSweep {
  readonly days: number;
  readonly continuation: number;
  readonly inside: number;
  readonly reversal: number;
}

export interface AsiaInLondon {
  readonly days: number;
  readonly highOnly: number;
  readonly lowOnly: number;
  readonly both: number;
  readonly neither: number;
  readonly afterHigh: AfterSweep;
  readonly afterLow: AfterSweep;
}

export interface LevelReaction {
  readonly days: number;
  readonly taken: number;
  readonly held: number;
}

export interface PairProfile {
  readonly days: number;
  readonly firstDay: number;
  readonly lastDay: number;
  readonly rangeAtr: Percentiles;
  readonly hours: readonly HourProfile[];
  readonly phases: readonly PhaseProfile[];
  readonly weekdays: readonly WeekdayProfile[];
  readonly dayTypes: DayTypes;
  readonly asiaInLondon: AsiaInLondon;
  readonly previousDayHigh: LevelReaction;
  readonly previousDayLow: LevelReaction;
  readonly previousWeekHigh: LevelReaction;
  readonly previousWeekLow: LevelReaction;
}

type Outcome = 'continuation' | 'inside' | 'reversal';

interface AsiaLondonDay {
  readonly day: TradingDay;
  readonly asia: PhaseRange;
  readonly london: PhaseRange;
}

const HOURS = 24;
const MS_PER_DAY = 86_400_000;
const BUSIEST_HOURS = 6;
const TREND_BODY = 0.6;
const RANGE_BODY = 0.25;
const ASIA = tapePhases.findIndex((phase) => phase.key === 'asia');
const LONDON = tapePhases.findIndex((phase) => phase.key === 'london');
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]) => (values.length === 0 ? NaN : sum(values) / values.length);
const share = (count: number, total: number) => (total === 0 ? NaN : count / total);
const rangeOf = (day: TradingDay) => day.high - day.low;
const rangeAtrOf = (day: TradingDay) => rangeOf(day) / day.atr;

function percentile(sorted: readonly number[], fraction: number): number {
  const position = fraction * (sorted.length - 1);
  const below = Math.floor(position);
  const above = Math.ceil(position);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}

function hourProfile(sample: readonly TradingDay[], hour: number): HourProfile {
  const present = sample.filter((day) => Number.isFinite(day.hours[hour]));
  return {
    hour,
    rangeAtr: mean(present.map((day) => day.hours[hour] / day.atr)),
    share: share(sum(present.map((day) => day.hours[hour])), sum(present.map(rangeOf))),
  };
}

function isWithin(extent: PhaseRange | null | undefined, index: number): boolean {
  return !!extent && index >= extent.first && index <= extent.last;
}

function phaseProfile(sample: readonly TradingDay[], phase: TapePhase): PhaseProfile {
  const index = tapePhases.findIndex((candidate) => candidate.key === phase);
  return {
    phase,
    rangeAtr: mean(sample.flatMap((day) => {
      const extent = day.phases[index];
      return extent ? [(extent.high - extent.low) / day.atr] : [];
    })),
    highShare: share(sample.filter((day) => isWithin(day.phases[index], day.highIndex)).length, sample.length),
    lowShare: share(sample.filter((day) => isWithin(day.phases[index], day.lowIndex)).length, sample.length),
  };
}

function weekdayProfiles(sample: readonly TradingDay[]): WeekdayProfile[] {
  const present = new Set(sample.map((day) => day.weekday));
  return [0, 1, 2, 3, 4, 5, 6]
    .filter((weekday) => (weekday >= 1 && weekday <= 5) || present.has(weekday))
    .map((weekday) => {
      const matching = sample.filter((day) => day.weekday === weekday);
      return { weekday, days: matching.length, rangeAtr: mean(matching.map(rangeAtrOf)) };
    });
}

function dayTypes(sample: readonly TradingDay[]): DayTypes {
  const kinds = sample.map((day) => {
    const body = Math.abs(day.close - day.open);
    const range = rangeOf(day);
    if (body <= RANGE_BODY * range) return 'range';
    return body >= TREND_BODY * range ? 'trend' : 'mixed';
  });
  const count = (kind: string) => kinds.filter((candidate) => candidate === kind).length;
  return { trend: share(count('trend'), kinds.length), range: share(count('range'), kinds.length), mixed: share(count('mixed'), kinds.length) };
}

function afterSweep(outcomes: readonly Outcome[]): AfterSweep {
  const count = (outcome: Outcome) => outcomes.filter((candidate) => candidate === outcome).length;
  return {
    days: outcomes.length,
    continuation: share(count('continuation'), outcomes.length),
    inside: share(count('inside'), outcomes.length),
    reversal: share(count('reversal'), outcomes.length),
  };
}

function asiaInLondon(sample: readonly TradingDay[]): AsiaInLondon {
  const paired = sample.flatMap((day): AsiaLondonDay[] => {
    const asia = day.phases[ASIA];
    const london = day.phases[LONDON];
    return asia && london ? [{ day, asia, london }] : [];
  });
  const takesHigh = ({ asia, london }: AsiaLondonDay) => london.high > asia.high;
  const takesLow = ({ asia, london }: AsiaLondonDay) => london.low < asia.low;
  const highOnly = paired.filter((entry) => takesHigh(entry) && !takesLow(entry));
  const lowOnly = paired.filter((entry) => takesLow(entry) && !takesHigh(entry));
  const both = paired.filter((entry) => takesHigh(entry) && takesLow(entry));
  const neither = paired.filter((entry) => !takesHigh(entry) && !takesLow(entry));
  return {
    days: paired.length,
    highOnly: share(highOnly.length, paired.length),
    lowOnly: share(lowOnly.length, paired.length),
    both: share(both.length, paired.length),
    neither: share(neither.length, paired.length),
    afterHigh: afterSweep(highOnly.map(({ day, asia }): Outcome => (day.close > asia.high ? 'continuation' : day.close < asia.low ? 'reversal' : 'inside'))),
    afterLow: afterSweep(lowOnly.map(({ day, asia }): Outcome => (day.close < asia.low ? 'continuation' : day.close > asia.high ? 'reversal' : 'inside'))),
  };
}

// Only days that open on the near side can take a level; a day that opens beyond it is continuation.
function levelReaction(sample: readonly TradingDay[], level: (day: TradingDay) => number, side: 'high' | 'low'): LevelReaction {
  const known = sample.filter((day) => Number.isFinite(level(day)) && (side === 'high' ? day.open < level(day) : day.open > level(day)));
  const taken = known.filter((day) => (side === 'high' ? day.high > level(day) : day.low < level(day)));
  const held = taken.filter((day) => (side === 'high' ? day.close > level(day) : day.close < level(day)));
  return { days: known.length, taken: share(taken.length, known.length), held: share(held.length, taken.length) };
}

export function pairProfile(days: readonly TradingDay[]): PairProfile | null {
  const sample = days.filter((day) => day.isComplete && Number.isFinite(day.atr) && day.atr > 0);
  if (sample.length === 0) return null;
  const ranges = sample.map(rangeAtrOf).sort((first, second) => first - second);
  const dayNumbers = sample.map((day) => day.day);
  return {
    days: sample.length,
    firstDay: Math.min(...dayNumbers),
    lastDay: Math.max(...dayNumbers),
    rangeAtr: { p10: percentile(ranges, 0.1), p25: percentile(ranges, 0.25), p50: percentile(ranges, 0.5), p75: percentile(ranges, 0.75), p90: percentile(ranges, 0.9) },
    hours: Array.from({ length: HOURS }, (_, hour) => hourProfile(sample, hour)),
    phases: tapePhases.map((phase) => phaseProfile(sample, phase.key)),
    weekdays: weekdayProfiles(sample),
    dayTypes: dayTypes(sample),
    asiaInLondon: asiaInLondon(sample),
    previousDayHigh: levelReaction(sample, (day) => day.previousHigh, 'high'),
    previousDayLow: levelReaction(sample, (day) => day.previousLow, 'low'),
    previousWeekHigh: levelReaction(sample, (day) => day.previousWeekHigh, 'high'),
    previousWeekLow: levelReaction(sample, (day) => day.previousWeekLow, 'low'),
  };
}

const ratio = (value: number) => (Number.isNaN(value) ? 'n/a' : value.toFixed(2));
const percent = (value: number) => (Number.isNaN(value) ? 'n/a' : `${Math.round(value * 100)}%`);
const date = (day: number) => new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

function levelLine(label: string, reaction: LevelReaction, direction: 'above' | 'below'): string {
  return `${label} (${reaction.days} days opening ${direction === 'above' ? 'below' : 'above'} it): traded ${direction} on ${percent(reaction.taken)}, closed ${direction} it on ${percent(reaction.held)} of those`;
}

export function describeProfile(profile: PairProfile): string {
  const { asiaInLondon: london, rangeAtr: range, dayTypes: types } = profile;
  const busiest = profile.hours
    .filter((entry) => !Number.isNaN(entry.rangeAtr))
    .sort((first, second) => second.rangeAtr - first.rangeAtr || first.hour - second.hour)
    .slice(0, BUSIEST_HOURS)
    .map((entry) => `${hourLabel(entry.hour)} ${ratio(entry.rangeAtr)} ATR (${percent(entry.share)})`);
  return [
    `Days: ${profile.days} (${date(profile.firstDay)} to ${date(profile.lastDay)}), complete days with a 14-day ATR`,
    `Daily range in ATR: p10 ${ratio(range.p10)}, p25 ${ratio(range.p25)}, median ${ratio(range.p50)}, p75 ${ratio(range.p75)}, p90 ${ratio(range.p90)}`,
    'Sessions (New York time): Asia 17:00 to the London open, London to 08:00, New York 08:00 to 17:00',
    ...profile.phases.map((entry) => `  ${tapePhases.find((phase) => phase.key === entry.phase)!.label}: range ${ratio(entry.rangeAtr)} ATR; day's high ${percent(entry.highShare)}, low ${percent(entry.lowShare)}`),
    `Busiest hours (New York): ${busiest.join(', ') || 'n/a'}`,
    `Weekdays: ${profile.weekdays.map((entry) => `${WEEKDAY_NAMES[entry.weekday]} ${ratio(entry.rangeAtr)} ATR (${entry.days} days)`).join(', ')}`,
    `Day types: trend ${percent(types.trend)}, range ${percent(types.range)}, mixed ${percent(types.mixed)}`,
    `London vs the Asian range (${london.days} days): takes the high only ${percent(london.highOnly)}, the low only ${percent(london.lowOnly)}, both ${percent(london.both)}, neither ${percent(london.neither)}`,
    `  after taking only the low (${london.afterLow.days} days): closes below it ${percent(london.afterLow.continuation)}, back inside ${percent(london.afterLow.inside)}, above the Asian high ${percent(london.afterLow.reversal)}`,
    `  after taking only the high (${london.afterHigh.days} days): closes above it ${percent(london.afterHigh.continuation)}, back inside ${percent(london.afterHigh.inside)}, below the Asian low ${percent(london.afterHigh.reversal)}`,
    levelLine('Previous day high', profile.previousDayHigh, 'above'),
    levelLine('Previous day low', profile.previousDayLow, 'below'),
    levelLine('Previous week high', profile.previousWeekHigh, 'above'),
    levelLine('Previous week low', profile.previousWeekLow, 'below'),
  ].join('\n');
}
