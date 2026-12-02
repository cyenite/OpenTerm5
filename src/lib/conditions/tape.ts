import { marketSessions } from '../market-sessions';
import { zoneOffsetMs } from '../server-clock';
import { tapePhases, type PhaseRange, type Tape, type TapeOutcomes, type TradingDay } from './model';

const DAY = 86400;
const HOUR = 3600;
const FIELDS = 6;
const ATR_PERIOD = 14;
const HORIZONS = [30, 60, 120] as const;

const london = marketSessions.find((session) => session.key === 'london')!;
const newYork = marketSessions.find((session) => session.key === 'newYork')!;
// The trading day starts when New York closes, so shifting by this turns 17:00 New York into midnight.
const DAY_SHIFT = (24 - newYork.closeHour) * HOUR;
const NEW_YORK_OPEN = (newYork.openHour * HOUR + DAY_SHIFT) / 60;
const LAST_HOUR = ((newYork.closeHour - 1) * HOUR + DAY_SHIFT) / 60;
// Forex opens at 17:00 New York and index CFDs an hour later; a day that starts later is a sliver.
const LATEST_START = 180;
// A day with fewer minutes of bars than this is not a previous day, nor part of the average range.
const SHORTEST_DAY = 240;

interface Zones {
  readonly london: number;
  readonly newYork: number;
}

// Daylight saving changes early on Sunday mornings, while forex is shut, so one reading per UTC day
// serves every bar in it (a symbol that trades at the weekend can be an hour off for a few hours).
function zoneReader(): (utc: number) => Zones {
  const cache = new Map<number, Zones>();
  return (utc) => {
    const key = Math.floor(utc / DAY);
    let zones = cache.get(key);
    if (!zones) {
      const noon = (key * DAY + 12 * HOUR) * 1000;
      zones = { london: zoneOffsetMs(london.zone, noon) / 1000, newYork: zoneOffsetMs(newYork.zone, noon) / 1000 };
      cache.set(key, zones);
    }
    return zones;
  };
}

// The trading day a UTC time falls in, numbered as the tape numbers them (days since 1970-01-01 of the
// New York date of the day that starts at 17:00 New York).
export function tradingDayOf(utc: number): number {
  return Math.floor((utc + zoneOffsetMs(newYork.zone, utc * 1000) / 1000 + DAY_SHIFT) / DAY);
}

function trueRange(high: number, low: number, previousClose: number): number {
  return Number.isNaN(previousClose) ? high - low : Math.max(high - low, Math.abs(high - previousClose), Math.abs(low - previousClose));
}

function phaseRange(tape: Pick<Tape, 'open' | 'high' | 'low' | 'close'>, first: number, last: number): PhaseRange {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (let index = first; index <= last; index++) {
    low = Math.min(low, tape.low[index]);
    high = Math.max(high, tape.high[index]);
  }
  return { low, high, open: tape.open[first], last, close: tape.close[last], first };
}

// Bars of one series, oldest first (rows of time, open, high, low, close, volume on the broker's
// clock), at a period of at most an hour. `toUtc` turns a broker time into UTC, both epoch seconds;
// the broker's offset changes only on whole hours, so it is asked once per hour of bars.
export function buildTape(rows: Float64Array, period: number, toUtc: (time: number) => number): Tape {
  if (rows.length % FIELDS !== 0) throw new RangeError('Rows are not a whole number of bars');
  if (!Number.isInteger(period) || period <= 0 || period > HOUR) throw new RangeError('The tape needs bars of an hour or less');
  const length = rows.length / FIELDS;
  const zones = zoneReader();
  const brokerOffsets = new Map<number, number>();
  const column = (field: number) => Float64Array.from({ length }, (_, index) => rows[index * FIELDS + field]);
  const time = column(0);
  const open = column(1);
  const high = column(2);
  const low = column(3);
  const close = column(4);
  const volume = column(5);
  const utc = new Float64Array(length);
  const atr = new Float64Array(length);
  const day = new Int32Array(length);
  const phase = new Int8Array(length);
  const minute = new Int16Array(length);
  const dayNumbers = new Int32Array(length);
  let total = 0;
  const ranges = new Float64Array(length);
  for (let index = 0; index < length; index++) {
    const hour = Math.floor(time[index] / HOUR);
    let offset = brokerOffsets.get(hour);
    if (offset === undefined) {
      offset = time[index] - toUtc(time[index]);
      brokerOffsets.set(hour, offset);
    }
    const at = time[index] - offset;
    const offsets = zones(at);
    const shifted = at + offsets.newYork + DAY_SHIFT;
    const number = Math.floor(shifted / DAY);
    const minutes = Math.floor((shifted - number * DAY) / 60);
    const londonOpen = (london.openHour * HOUR - (offsets.london - offsets.newYork) + DAY_SHIFT) / 60;
    utc[index] = at;
    minute[index] = minutes;
    dayNumbers[index] = number;
    phase[index] = minutes < londonOpen ? 0 : minutes < NEW_YORK_OPEN ? 1 : 2;
    ranges[index] = trueRange(high[index], low[index], index ? close[index - 1] : Number.NaN);
    total += ranges[index];
    if (index >= ATR_PERIOD) total -= ranges[index - ATR_PERIOD];
    atr[index] = Math.max(total / Math.min(index + 1, ATR_PERIOD), Number.EPSILON);
  }
  const days = tradingDays({ open, high, low, close }, dayNumbers, minute, phase);
  const dayOpen = new Float64Array(length).fill(Number.NaN);
  const dayHigh = new Float64Array(length).fill(Number.NaN);
  const dayLow = new Float64Array(length).fill(Number.NaN);
  const asiaHigh = new Float64Array(length).fill(Number.NaN);
  const asiaLow = new Float64Array(length).fill(Number.NaN);
  const londonHigh = new Float64Array(length).fill(Number.NaN);
  const londonLow = new Float64Array(length).fill(Number.NaN);
  days.forEach((tradingDay, dayIndex) => {
    const [asia, londonRange] = tradingDay.phases;
    let runningLow = Number.POSITIVE_INFINITY;
    let runningHigh = Number.NEGATIVE_INFINITY;
    for (let index = tradingDay.first; index <= tradingDay.last; index++) {
      runningLow = Math.min(runningLow, low[index]);
      runningHigh = Math.max(runningHigh, high[index]);
      day[index] = dayIndex;
      dayOpen[index] = tradingDay.open;
      dayHigh[index] = runningHigh;
      dayLow[index] = runningLow;
      if (asia && phase[index] > 0) {
        asiaHigh[index] = asia.high;
        asiaLow[index] = asia.low;
      }
      if (londonRange && phase[index] > 1) {
        londonHigh[index] = londonRange.high;
        londonLow[index] = londonRange.low;
      }
    }
  });
  return { period, length, time, utc, open, high, low, close, volume, day, phase, minute, atr, dayOpen, dayHigh, dayLow, asiaHigh, asiaLow, londonHigh, londonLow, days };
}

function tradingDays(prices: Pick<Tape, 'open' | 'high' | 'low' | 'close'>, dayNumbers: Int32Array, minute: Int16Array, phase: Int8Array): TradingDay[] {
  const spans: { first: number; last: number }[] = [];
  for (let index = 0; index < dayNumbers.length; index++) {
    if (index && dayNumbers[index] === dayNumbers[index - 1]) spans[spans.length - 1].last = index;
    else spans.push({ first: index, last: index });
  }
  const days: TradingDay[] = [];
  const fullDays: TradingDay[] = [];
  const trueRanges: number[] = [];
  let lastWeek: { week: number; low: number; high: number } | null = null;
  let thisWeek: { week: number; low: number; high: number } | null = null;
  for (const { first, last } of spans) {
    const number = dayNumbers[first];
    const week = Math.floor((number + 3) / 7);
    const whole = phaseRange(prices, first, last);
    let lowIndex = first;
    let highIndex = first;
    const hourLows = new Array<number>(24).fill(Number.POSITIVE_INFINITY);
    const hourHighs = new Array<number>(24).fill(Number.NEGATIVE_INFINITY);
    for (let index = first; index <= last; index++) {
      if (prices.low[index] < prices.low[lowIndex]) lowIndex = index;
      if (prices.high[index] > prices.high[highIndex]) highIndex = index;
      const hour = Math.floor(((minute[index] * 60 + 24 * HOUR - DAY_SHIFT) % DAY) / HOUR);
      hourLows[hour] = Math.min(hourLows[hour], prices.low[index]);
      hourHighs[hour] = Math.max(hourHighs[hour], prices.high[index]);
    }
    const phases = tapePhases.map((_, key) => {
      let phaseFirst = -1;
      let phaseLast = -1;
      for (let index = first; index <= last; index++) {
        if (phase[index] !== key) continue;
        if (phaseFirst < 0) phaseFirst = index;
        phaseLast = index;
      }
      return phaseFirst < 0 ? null : phaseRange(prices, phaseFirst, phaseLast);
    });
    if (thisWeek && thisWeek.week !== week) lastWeek = thisWeek;
    if (!thisWeek || thisWeek.week !== week) thisWeek = { week, low: whole.low, high: whole.high };
    else thisWeek = { week, low: Math.min(thisWeek.low, whole.low), high: Math.max(thisWeek.high, whole.high) };
    const previous = fullDays.at(-1);
    const recent = trueRanges.slice(-ATR_PERIOD);
    const tradingDay: TradingDay = {
      day: number,
      week,
      weekday: (number + 4) % 7,
      low: whole.low,
      high: whole.high,
      last,
      open: whole.open,
      close: whole.close,
      first,
      lowIndex,
      highIndex,
      atr: recent.length === ATR_PERIOD ? recent.reduce((sum, range) => sum + range, 0) / ATR_PERIOD : Number.NaN,
      previousLow: previous?.low ?? Number.NaN,
      previousHigh: previous?.high ?? Number.NaN,
      previousClose: previous?.close ?? Number.NaN,
      previousWeekLow: lastWeek?.low ?? Number.NaN,
      previousWeekHigh: lastWeek?.high ?? Number.NaN,
      isComplete: minute[first] < LATEST_START && minute[last] >= LAST_HOUR,
      phases,
      hours: hourHighs.map((hourHigh, hour) => (Number.isFinite(hourHigh) ? hourHigh - hourLows[hour] : Number.NaN)),
    };
    days.push(tradingDay);
    if (minute[last] - minute[first] < SHORTEST_DAY) continue;
    trueRanges.push(trueRange(whole.high, whole.low, previous?.close ?? Number.NaN));
    fullDays.push(tradingDay);
  }
  return days;
}

export function tapeOutcomes(tape: Tape): TapeOutcomes {
  const { length, time, high, low, close, days } = tape;
  const make = () => new Float64Array(length).fill(Number.NaN);
  const windows = HORIZONS.map(() => ({ up: make(), down: make() }));
  const upToClose = make();
  const downToClose = make();
  const closeChange = make();
  const end = length ? time[length - 1] : 0;
  for (let index = 0; index < length; index++) {
    HORIZONS.forEach((minutes, key) => {
      const until = time[index] + minutes * 60;
      if (until > end) return;
      let next = index + 1;
      let windowLow = Number.POSITIVE_INFINITY;
      let windowHigh = Number.NEGATIVE_INFINITY;
      for (; next < length && time[next] <= until; next++) {
        windowLow = Math.min(windowLow, low[next]);
        windowHigh = Math.max(windowHigh, high[next]);
      }
      if (next === index + 1) return;
      windows[key].up[index] = windowHigh - close[index];
      windows[key].down[index] = close[index] - windowLow;
    });
  }
  days.forEach((tradingDay, dayIndex) => {
    if (dayIndex === days.length - 1 && !tradingDay.isComplete) return;
    let laterLow = Number.POSITIVE_INFINITY;
    let laterHigh = Number.NEGATIVE_INFINITY;
    for (let index = tradingDay.last; index >= tradingDay.first; index--) {
      closeChange[index] = tradingDay.close - close[index];
      if (index < tradingDay.last) {
        upToClose[index] = laterHigh - close[index];
        downToClose[index] = close[index] - laterLow;
      }
      laterLow = Math.min(laterLow, low[index]);
      laterHigh = Math.max(laterHigh, high[index]);
    }
  });
  const [thirty, sixty, twoHours] = windows;
  return { up30: thirty.up, up60: sixty.up, up120: twoHours.up, down30: thirty.down, down60: sixty.down, down120: twoHours.down, upToClose, downToClose, closeChange };
}
