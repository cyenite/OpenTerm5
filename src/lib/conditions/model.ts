// The trading day runs from 17:00 to 17:00 New York, split into three phases that do not overlap:
// Asia from the day's start to the London open (08:00 London), London to the New York open (08:00
// New York), New York to the day's end. Declaration order is their order through the day.
export const tapePhases = [
  { key: 'asia', label: 'Asia' },
  { key: 'london', label: 'London' },
  { key: 'newYork', label: 'New York' },
] as const;

export type TapePhase = (typeof tapePhases)[number]['key'];

export interface PhaseRange {
  readonly low: number;
  readonly high: number;
  readonly open: number;
  readonly last: number;
  readonly close: number;
  readonly first: number;
}

// Prices are the symbol's; `first`, `last`, `highIndex` and `lowIndex` are bar indices into the tape.
export interface TradingDay {
  // Days since 1970-01-01 of the trading day's New York date (the day that starts at 17:00 the evening before).
  readonly day: number;
  // Monday-based week number, so a week's days share it.
  readonly week: number;
  // 1 Monday to 5 Friday; 0 and 6 only on brokers that trade at the weekend.
  readonly weekday: number;
  readonly low: number;
  readonly high: number;
  readonly last: number;
  readonly open: number;
  readonly close: number;
  readonly first: number;
  readonly lowIndex: number;
  readonly highIndex: number;
  // The simple 14-day average true range of the days before this one; NaN for the first 14 days.
  // Days with under four hours of bars (a sliver before or after a weekend) are skipped for this and
  // for the previous day's levels.
  readonly atr: number;
  // NaN on the first day of the series, and for the previous week in its first week.
  readonly previousLow: number;
  readonly previousHigh: number;
  readonly previousClose: number;
  readonly previousWeekLow: number;
  readonly previousWeekHigh: number;
  // Bars run from the day's first three hours to its last hour (16:00 New York): not the day still
  // forming, not a half day, not a sliver before or after a weekend.
  readonly isComplete: boolean;
  // Indexed like tapePhases; null when the day has no bars in that phase.
  readonly phases: readonly (PhaseRange | null)[];
  // High minus low of each New York clock hour (index 0 is 00:00), NaN for hours without bars.
  readonly hours: readonly number[];
}

// One column per field, one entry per bar. Prices and outcomes are the symbol's prices; times are
// epoch seconds (`time` on the broker's clock as on the charts, `utc` real UTC).
export interface Tape {
  readonly period: number;
  readonly length: number;
  readonly time: Float64Array;
  readonly utc: Float64Array;
  readonly open: Float64Array;
  readonly high: Float64Array;
  readonly low: Float64Array;
  readonly close: Float64Array;
  readonly volume: Float64Array;
  // Index into the tape's days.
  readonly day: Int32Array;
  // Index into tapePhases.
  readonly phase: Int8Array;
  // Minutes since the trading day began at 17:00 New York, 0 to 1439.
  readonly minute: Int16Array;
  // The simple 14-bar average true range at the bar, as the agent's chart readings use.
  readonly atr: Float64Array;
  // What a trader knows at the bar: the day so far, and session ranges once they have ended
  // (NaN before, and NaN for the previous day and week until there is one).
  readonly dayOpen: Float64Array;
  readonly dayHigh: Float64Array;
  readonly dayLow: Float64Array;
  readonly asiaHigh: Float64Array;
  readonly asiaLow: Float64Array;
  readonly londonHigh: Float64Array;
  readonly londonLow: Float64Array;
  readonly days: readonly TradingDay[];
}

// What happened after each bar, kept apart from the tape so nothing that reads the tape as known can
// see it. Distances in price from the bar's close: the furthest move up and down within the next 30,
// 60 and 120 minutes (gaps such as weekends shorten the window) and to the end of the trading day;
// NaN where the window passes the end of the series. `closeChange` is the day's close minus the bar's.
export interface TapeOutcomes {
  readonly up30: Float64Array;
  readonly up60: Float64Array;
  readonly up120: Float64Array;
  readonly down30: Float64Array;
  readonly down60: Float64Array;
  readonly down120: Float64Array;
  readonly upToClose: Float64Array;
  readonly downToClose: Float64Array;
  readonly closeChange: Float64Array;
}
