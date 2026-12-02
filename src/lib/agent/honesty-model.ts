// The honesty check. A strategy's clear rules are traded mechanically over all the history kept, so
// the user sees how much of a result the rules alone would have made: in three periods in turn, with
// a month-block bootstrap interval on the average R and a plain verdict. After a run, the AI's own
// trades are set against the rules' over the same days, to show whether its judgment helped.

export type RuleSide = 'buy' | 'sell';

export interface RuleTrade {
  // The trading day (days since 1970 of its New York date) and the entry time on the chart's clock.
  readonly day: number;
  readonly time: number;
  readonly side: RuleSide;
  readonly r: number;
}

export interface Interval {
  readonly low: number;
  readonly high: number;
}

// Declaration order is the order the periods run in.
export const honestyPeriods = [
  { key: 'learn', label: 'First third' },
  { key: 'confirm', label: 'Second third' },
  { key: 'check', label: 'Last third' },
] as const;

export const honestyVerdicts = [
  { key: 'holds', label: 'Holds', text: 'The rules made money in every third of the history, and the interval on their average stays above zero.' },
  { key: 'unproven', label: 'Positive but unproven', text: 'The rules made money overall, but not in every third, or not clearly enough to rule out luck.' },
  { key: 'noEdge', label: 'No edge', text: 'The rules did not make money after costs, or too few trades to say they did.' },
] as const;

export type HonestyVerdict = (typeof honestyVerdicts)[number]['key'];

export interface PeriodResult {
  readonly key: (typeof honestyPeriods)[number]['key'];
  readonly to: number;
  readonly from: number;
  readonly trades: number;
  readonly totalR: number;
  readonly averageR: number | null;
}

export interface HonestyResult {
  readonly trades: number;
  readonly totalR: number;
  readonly winRate: number | null;
  readonly averageR: number | null;
  readonly interval: Interval | null;
  readonly periods: readonly PeriodResult[];
  readonly verdict: HonestyVerdict;
}

// Under this many trades a result cannot tell skill from luck, whatever its numbers.
export const ENOUGH_TRADES = 100;
const FEWEST_TRADES = 30;
const DRAWS = 2000;
const DAY_MS = 86_400_000;

export const verdictOf = (key: HonestyVerdict) => honestyVerdicts.find((verdict) => verdict.key === key)!;
const mean = (values: readonly number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

// A small seeded generator, so the same trades always give the same interval.
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const monthOf = (day: number) => {
  const date = new Date(day * DAY_MS);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};

// A 95% interval on the average R from whole months drawn with replacement: months, not trades,
// because trades in the same month share its market, so treating them as independent would
// overstate the certainty.
export function monthBlockInterval(trades: readonly RuleTrade[], draws = DRAWS, seed = 1): Interval | null {
  const byMonth = new Map<number, number[]>();
  for (const trade of trades) byMonth.set(monthOf(trade.day), [...(byMonth.get(monthOf(trade.day)) ?? []), trade.r]);
  const months = [...byMonth.values()];
  if (months.length < 2) return null;
  const random = generator(seed);
  const averages: number[] = [];
  for (let draw = 0; draw < draws; draw++) {
    let total = 0;
    let count = 0;
    for (let pick = 0; pick < months.length; pick++) {
      const month = months[Math.floor(random() * months.length)];
      for (const r of month) total += r;
      count += month.length;
    }
    if (count) averages.push(total / count);
  }
  averages.sort((first, second) => first - second);
  const at = (share: number) => averages[Math.min(averages.length - 1, Math.max(0, Math.round(share * (averages.length - 1))))];
  return { low: at(0.025), high: at(0.975) };
}

// The history from its first trading day to its last, in thirds by calendar day.
export function periodsOf(trades: readonly RuleTrade[], firstDay: number, lastDay: number): PeriodResult[] {
  const span = (lastDay - firstDay + 1) / honestyPeriods.length;
  return honestyPeriods.map(({ key }, index) => {
    const from = Math.round(firstDay + index * span);
    const to = index === honestyPeriods.length - 1 ? lastDay : Math.round(firstDay + (index + 1) * span) - 1;
    const rs = trades.filter((trade) => trade.day >= from && trade.day <= to).map((trade) => trade.r);
    return { key, to, from, trades: rs.length, totalR: rs.reduce((sum, r) => sum + r, 0), averageR: mean(rs) };
  });
}

export function honestyOf(trades: readonly RuleTrade[], firstDay: number, lastDay: number): HonestyResult {
  const rs = trades.map((trade) => trade.r);
  const averageR = mean(rs);
  const interval = monthBlockInterval(trades);
  const periods = periodsOf(trades, firstDay, lastDay);
  const isEveryPeriodUp = periods.every((period) => period.averageR !== null && period.averageR > 0);
  const verdict: HonestyVerdict = averageR === null || averageR <= 0 || trades.length < FEWEST_TRADES || (interval !== null && interval.high <= 0)
    ? 'noEdge'
    : interval !== null && interval.low > 0 && isEveryPeriodUp && trades.length >= ENOUGH_TRADES ? 'holds' : 'unproven';
  return {
    trades: trades.length,
    totalR: rs.reduce((sum, r) => sum + r, 0),
    winRate: rs.length ? rs.filter((r) => r > 0).length / rs.length : null,
    averageR,
    interval,
    periods,
    verdict,
  };
}

export interface Comparison {
  // AI trades the rules also took (same trading day and side), and their R as the AI traded them.
  readonly shared: number;
  readonly sharedR: number;
  // Trades the AI took that the rules did not, and those the rules took that the AI passed.
  readonly added: number;
  readonly addedR: number;
  readonly skipped: number;
  readonly skippedR: number;
  readonly aiR: number;
  readonly rulesR: number;
}

// Each AI trade is matched to at most one rules trade of the same day and side.
export function compareWithRules(ai: readonly RuleTrade[], rules: readonly RuleTrade[]): Comparison {
  const left = [...rules];
  let shared = 0;
  let sharedR = 0;
  let added = 0;
  let addedR = 0;
  for (const trade of ai) {
    const match = left.findIndex((candidate) => candidate.day === trade.day && candidate.side === trade.side);
    if (match >= 0) {
      left.splice(match, 1);
      shared++;
      sharedR += trade.r;
    } else {
      added++;
      addedR += trade.r;
    }
  }
  return {
    shared,
    sharedR,
    added,
    addedR,
    skipped: left.length,
    skippedR: left.reduce((sum, trade) => sum + trade.r, 0),
    aiR: ai.reduce((sum, trade) => sum + trade.r, 0),
    rulesR: rules.reduce((sum, trade) => sum + trade.r, 0),
  };
}
