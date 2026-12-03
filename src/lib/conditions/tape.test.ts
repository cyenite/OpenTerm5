import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tapePhases } from './model';
import { buildTape, tapeOutcomes } from './tape';

const HOUR = 3600;
const DAY = 86400;

interface TestBar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

const at = (year: number, month: number, day: number, hour = 0, minute = 0) => Date.UTC(year, month - 1, day, hour, minute) / 1000;
const dayOf = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day) / 1000 / DAY;
const flat = (time: number, price = 1): TestBar => ({ time, open: price, high: price + 0.001, low: price - 0.001, close: price });
const rowsOf = (bars: readonly TestBar[]) => Float64Array.from(bars.flatMap((bar) => [bar.time, bar.open, bar.high, bar.low, bar.close, 10]));
const identity = (time: number) => time;

function every(from: number, until: number, period: number, make: (time: number, index: number) => TestBar = (time) => flat(time)): TestBar[] {
  const bars: TestBar[] = [];
  for (let time = from; time < until; time += period) bars.push(make(time, bars.length));
  return bars;
}

test('a winter day runs from 17:00 New York, with London from 08:00 London and New York from 08:00 New York', () => {
  const tape = buildTape(rowsOf(every(at(2026, 1, 11, 22), at(2026, 1, 12, 22), 300)), 300, identity);
  const index = (hour: number, minute = 0) => tape.time.indexOf(at(2026, 1, 12, hour, minute));
  assert.equal(tape.days.length, 1);
  assert.equal(tape.days[0].day, dayOf(2026, 1, 12));
  assert.equal(tape.days[0].weekday, 1);
  assert.equal(tape.minute[0], 0);
  assert.equal(tapePhases[tape.phase[index(7, 55)]].key, 'asia');
  assert.equal(tapePhases[tape.phase[index(8)]].key, 'london');
  assert.equal(tapePhases[tape.phase[index(12, 55)]].key, 'london');
  assert.equal(tapePhases[tape.phase[index(13)]].key, 'newYork');
  assert.equal(tape.days[0].isComplete, true);
});

test('between the American and British clock changes London opens at 04:00 New York', () => {
  const tape = buildTape(rowsOf(every(at(2026, 3, 15, 21), at(2026, 3, 16, 21), 300)), 300, identity);
  const phaseAt = (hour: number, minute = 0) => tapePhases[tape.phase[tape.time.indexOf(at(2026, 3, 16, hour, minute))]].key;
  assert.equal(tape.days.length, 1);
  assert.equal(tape.minute[tape.time.indexOf(at(2026, 3, 16, 8))], 660);
  assert.equal(phaseAt(7, 55), 'asia');
  assert.equal(phaseAt(8), 'london');
  assert.equal(phaseAt(11, 55), 'london');
  assert.equal(phaseAt(12), 'newYork');
});

test('broker times are turned into UTC before the day is read', () => {
  const offset = 2 * HOUR;
  const bars = every(at(2026, 1, 11, 22) + offset, at(2026, 1, 12, 22) + offset, 300);
  const tape = buildTape(rowsOf(bars), 300, (time) => time - offset);
  assert.equal(tape.days.length, 1);
  assert.equal(tape.utc[0], at(2026, 1, 11, 22));
  assert.equal(tape.time[0], at(2026, 1, 11, 22) + offset);
});

test('a day keeps its extremes, phase ranges and hourly ranges, and the known session ranges follow them', () => {
  const bars = every(at(2026, 1, 11, 22), at(2026, 1, 12, 22), 300, (time) => {
    const utcHour = new Date(time * 1000).getUTCHours();
    const price = utcHour === 3 ? 1.01 : utcHour === 10 ? 0.98 : utcHour === 15 ? 1.03 : 1;
    return flat(time, price);
  });
  const tape = buildTape(rowsOf(bars), 300, identity);
  const [day] = tape.days;
  const [asia, londonRange, newYorkRange] = day.phases;
  assert.equal(day.high, 1.031);
  assert.equal(day.low, 0.979);
  assert.equal(tape.time[day.highIndex], at(2026, 1, 12, 15));
  assert.equal(tape.time[day.lowIndex], at(2026, 1, 12, 10));
  assert.equal(asia?.high, 1.011);
  assert.equal(londonRange?.low, 0.979);
  assert.equal(newYorkRange?.high, 1.031);
  assert.ok(Math.abs(day.hours[22] - 0.002) < 1e-12, '03:00 UTC is 22:00 New York, a flat hour');
  assert.ok(Math.abs(day.hours[9] - 0.002) < 1e-12);
  assert.ok(day.hours.every((range) => Number.isFinite(range)));
  const asiaBar = tape.time.indexOf(at(2026, 1, 12, 7));
  const londonBar = tape.time.indexOf(at(2026, 1, 12, 9));
  const newYorkBar = tape.time.indexOf(at(2026, 1, 12, 14));
  assert.ok(Number.isNaN(tape.asiaHigh[asiaBar]));
  assert.equal(tape.asiaHigh[londonBar], 1.011);
  assert.ok(Number.isNaN(tape.londonLow[londonBar]));
  assert.equal(tape.londonLow[newYorkBar], 0.979);
  assert.equal(tape.dayHigh[londonBar], 1.011);
  assert.equal(tape.dayHigh[newYorkBar], 1.011, 'the running high does not know the 15:00 spike yet');
  assert.equal(tape.dayHigh[tape.time.indexOf(at(2026, 1, 12, 16))], 1.031);
  assert.equal(tape.dayOpen[newYorkBar], 1);
});

test('days carry the previous day, the previous week and a 14-day average true range of the days before', () => {
  const bars: TestBar[] = [];
  let weekday = 0;
  for (let start = at(2026, 1, 4, 22); bars.length < 24 * 25; start += DAY) {
    const date = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (date === 0 || date === 6) continue;
    weekday++;
    const range = 0.001 * weekday;
    bars.push(...every(start, start + DAY, HOUR, (time) => ({ time, open: 1, high: 1 + range, low: 1 - range, close: 1 })));
  }
  const tape = buildTape(rowsOf(bars), HOUR, identity);
  const { days } = tape;
  assert.equal(days.length, 25);
  assert.ok(Number.isNaN(days[0].previousHigh));
  assert.equal(days[1].previousHigh, days[0].high);
  assert.equal(days[1].previousClose, 1);
  assert.ok(days.slice(0, 14).every((day) => Number.isNaN(day.atr)));
  const expected = days.slice(0, 14).reduce((sum, day) => sum + (day.high - day.low), 0) / 14;
  assert.ok(Math.abs(days[14].atr - expected) < 1e-12);
  assert.ok(days.slice(0, 5).every((day) => Number.isNaN(day.previousWeekHigh)));
  assert.equal(days[5].weekday, 1);
  assert.equal(days[5].previousWeekHigh, Math.max(...days.slice(0, 5).map((day) => day.high)));
  assert.equal(days[9].previousWeekLow, Math.min(...days.slice(0, 5).map((day) => day.low)));
  assert.equal(days[10].previousWeekHigh, days[9].high);
});

test('outcomes look ahead by time, stop at gaps and the end, and run to the day close', () => {
  const friday = every(at(2026, 1, 15, 22), at(2026, 1, 16, 22), 300, (time, index) => flat(time, 1 + index * 0.0001));
  const monday = every(at(2026, 1, 18, 22), at(2026, 1, 19, 12), 300, (time) => flat(time, 2));
  const tape = buildTape(rowsOf([...friday, ...monday]), 300, identity);
  const outcomes = tapeOutcomes(tape);
  const last = friday.length - 1;
  assert.ok(Math.abs(outcomes.up30[0] - (friday[6].high - friday[0].close)) < 1e-12);
  assert.ok(Math.abs(outcomes.down30[0] - (friday[0].close - friday[1].low)) < 1e-12);
  assert.ok(Math.abs(outcomes.up120[0] - (friday[24].high - friday[0].close)) < 1e-12);
  assert.ok(Number.isNaN(outcomes.up30[last]), 'the weekend leaves no bar within 30 minutes');
  assert.ok(Math.abs(outcomes.upToClose[0] - (friday[last].high - friday[0].close)) < 1e-12);
  assert.ok(Math.abs(outcomes.closeChange[0] - (friday[last].close - friday[0].close)) < 1e-12);
  assert.ok(Number.isNaN(outcomes.upToClose[last]));
  assert.equal(outcomes.closeChange[last], 0);
  assert.equal(tape.days[1].isComplete, false);
  assert.ok(Number.isNaN(outcomes.closeChange[friday.length]), 'the day still forming has no close yet');
  assert.ok(Number.isNaN(outcomes.up30[tape.length - 1]), 'the window passes the end of the series');
});

test('the tape refuses rows that are not whole bars and periods over an hour', () => {
  assert.throws(() => buildTape(new Float64Array(7), 300, identity), /whole number of bars/);
  assert.throws(() => buildTape(new Float64Array(0), 4 * HOUR, identity), /an hour or less/);
  assert.equal(buildTape(new Float64Array(0), 300, identity).days.length, 0);
});

test('a year of M5 bars builds in well under a few seconds', () => {
  const bars = every(at(2025, 1, 5, 22), at(2025, 1, 5, 22) + 100_000 * 300, 300, (time, index) => flat(time, 1 + Math.sin(index / 50) * 0.01));
  const started = performance.now();
  const tape = buildTape(rowsOf(bars), 300, identity);
  tapeOutcomes(tape);
  assert.ok(performance.now() - started < 8000);
  assert.ok(tape.days.length > 300);
});

test('a day is complete only when it runs from its first hours to its last hour', () => {
  const sliver = every(at(2026, 1, 11, 21), at(2026, 1, 11, 22), 300);
  const whole = every(at(2026, 1, 11, 22), at(2026, 1, 12, 22), 300);
  const halfDay = every(at(2026, 1, 12, 22), at(2026, 1, 13, 18), 300);
  const tape = buildTape(rowsOf([...sliver, ...whole, ...halfDay]), 300, identity);
  assert.deepEqual(tape.days.map((day) => [day.weekday, day.isComplete]), [[0, false], [1, true], [2, false]]);
});

test('a sliver of a day is neither the previous day nor part of the average range', () => {
  const friday = every(at(2026, 1, 8, 22), at(2026, 1, 9, 22), 300, (time) => flat(time, 1.2));
  const sliver = every(at(2026, 1, 11, 21), at(2026, 1, 11, 22), 300, (time) => flat(time, 5));
  const monday = every(at(2026, 1, 11, 22), at(2026, 1, 12, 22), 300);
  const tape = buildTape(rowsOf([...friday, ...sliver, ...monday]), 300, identity);
  const [, sunday, mondayDay] = tape.days;
  assert.equal(sunday.weekday, 0);
  assert.ok(Math.abs(mondayDay.previousHigh - 1.201) < 1e-12);
  assert.equal(mondayDay.previousClose, 1.2);
});

