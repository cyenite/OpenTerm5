import assert from 'node:assert/strict';
import test from 'node:test';
import type { PhaseRange, TradingDay } from './model';
import { describeProfile, pairProfile } from './profile';

const NO_HOURS = Array.from({ length: 24 }, () => NaN);

function day(overrides: Partial<TradingDay> = {}): TradingDay {
  return {
    day: 0,
    week: 0,
    weekday: 1,
    low: 0,
    high: 10,
    last: 5,
    open: 0,
    close: 5,
    first: 0,
    lowIndex: 0,
    highIndex: 0,
    atr: 1,
    previousLow: NaN,
    previousHigh: NaN,
    previousClose: NaN,
    previousWeekLow: NaN,
    previousWeekHigh: NaN,
    isComplete: true,
    phases: [null, null, null],
    hours: NO_HOURS,
    ...overrides,
  };
}

const phase = (low: number, high: number, first: number, last: number): PhaseRange => ({ low, high, open: low, close: high, first, last });

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

const profileOf = (days: readonly TradingDay[]) => {
  const profile = pairProfile(days);
  assert.ok(profile);
  return profile;
};

test('there is no profile without a complete day that has a positive ATR', () => {
  assert.equal(pairProfile([]), null);
  assert.equal(pairProfile([day({ isComplete: false })]), null);
  assert.equal(pairProfile([day({ atr: NaN })]), null);
  assert.equal(pairProfile([day({ atr: 0 })]), null);
  assert.equal(pairProfile([day({ atr: -1 })]), null);
});

test('only complete days with an ATR are counted, and the first and last day are among them', () => {
  const profile = profileOf([
    day({ day: 5, atr: NaN }),
    day({ day: 10 }),
    day({ day: 30, isComplete: false }),
    day({ day: 20 }),
    day({ day: 15 }),
  ]);
  assert.equal(profile.days, 3);
  assert.equal(profile.firstDay, 10);
  assert.equal(profile.lastDay, 20);
});

test('daily range percentiles interpolate between closest ranks in units of ATR', () => {
  const ranges = [5, 1, 4, 2, 3];
  const profile = profileOf(ranges.map((range) => day({ high: range * 2, low: 0, atr: 2 })));
  near(profile.rangeAtr.p10, 1.4);
  near(profile.rangeAtr.p25, 2);
  near(profile.rangeAtr.p50, 3);
  near(profile.rangeAtr.p75, 4);
  near(profile.rangeAtr.p90, 4.6);
  const single = profileOf([day({ high: 7, atr: 2 })]);
  assert.deepEqual(single.rangeAtr, { p10: 3.5, p25: 3.5, p50: 3.5, p75: 3.5, p90: 3.5 });
  const pair = profileOf([day({ high: 4 }), day({ high: 8 })]);
  near(pair.rangeAtr.p25, 5);
  near(pair.rangeAtr.p50, 6);
});

test('inputs are left as they were', () => {
  const days = [day({ high: 9 }), day({ high: 3 })];
  const before = structuredClone(days);
  describeProfile(profileOf(days));
  assert.deepEqual(days, before);
});

test('an hour is a mean of its range in ATR and a share of the range of the days that have it', () => {
  const withHours = (values: Record<number, number>) => Array.from({ length: 24 }, (_, hour) => values[hour] ?? NaN);
  const profile = profileOf([
    day({ high: 10, atr: 2, hours: withHours({ 8: 4 }) }),
    day({ high: 20, atr: 4, hours: withHours({ 8: 2, 9: 8 }) }),
  ]);
  assert.deepEqual(profile.hours.map((entry) => entry.hour), Array.from({ length: 24 }, (_, hour) => hour));
  near(profile.hours[8].rangeAtr, 1.25);
  near(profile.hours[8].share, 6 / 30);
  near(profile.hours[9].rangeAtr, 2);
  near(profile.hours[9].share, 8 / 20);
  assert.ok(Number.isNaN(profile.hours[10].rangeAtr));
  assert.ok(Number.isNaN(profile.hours[10].share));
});

test('a phase reports its mean range and how often the day high and low fell inside it', () => {
  const profile = profileOf([
    day({ atr: 2, highIndex: 12, lowIndex: 5, phases: [phase(0, 4, 0, 9), phase(1, 10, 10, 19), phase(2, 6, 20, 29)] }),
    day({ atr: 2, highIndex: 20, lowIndex: 9, phases: [phase(0, 6, 0, 9), phase(1, 3, 10, 19), phase(2, 8, 20, 29)] }),
    day({ atr: 2, highIndex: 15, lowIndex: 3, phases: [phase(0, 2, 0, 9), null, null] }),
  ]);
  assert.deepEqual(profile.phases.map((entry) => entry.phase), ['asia', 'london', 'newYork']);
  const [asia, london, newYork] = profile.phases;
  near(asia.rangeAtr, (2 + 3 + 1) / 3);
  near(asia.highShare, 0);
  near(asia.lowShare, 1);
  near(london.rangeAtr, (4.5 + 1) / 2);
  near(london.highShare, 1 / 3);
  near(london.lowShare, 0);
  near(newYork.rangeAtr, (2 + 3) / 2);
  near(newYork.highShare, 1 / 3);
  near(newYork.lowShare, 0);
});

test('a phase no day traded in has no range', () => {
  const profile = profileOf([day({ highIndex: 4, lowIndex: 4, phases: [phase(0, 1, 0, 9), null, null] })]);
  assert.ok(Number.isNaN(profile.phases[1].rangeAtr));
  assert.equal(profile.phases[1].highShare, 0);
});

test('weekdays Monday to Friday are always listed, in order, with the weekend only when it traded', () => {
  const week = [
    day({ weekday: 5, high: 6 }),
    day({ weekday: 1, high: 4 }),
    day({ weekday: 1, high: 8 }),
    day({ weekday: 3, high: 10 }),
  ];
  const weekdays = profileOf(week).weekdays;
  assert.deepEqual(weekdays.map((entry) => entry.weekday), [1, 2, 3, 4, 5]);
  assert.deepEqual(weekdays.map((entry) => entry.days), [2, 0, 1, 0, 1]);
  near(weekdays[0].rangeAtr, 6);
  assert.ok(Number.isNaN(weekdays[1].rangeAtr));
  near(weekdays[4].rangeAtr, 6);
  const withSunday = profileOf([...week, day({ weekday: 0, high: 2 })]).weekdays;
  assert.deepEqual(withSunday.map((entry) => entry.weekday), [0, 1, 2, 3, 4, 5]);
  near(withSunday[0].rangeAtr, 2);
  const withBoth = profileOf([...week, day({ weekday: 6 }), day({ weekday: 0 })]).weekdays;
  assert.deepEqual(withBoth.map((entry) => entry.weekday), [0, 1, 2, 3, 4, 5, 6]);
  const incompleteSaturday = profileOf([...week, day({ weekday: 6, isComplete: false })]).weekdays;
  assert.deepEqual(incompleteSaturday.map((entry) => entry.weekday), [1, 2, 3, 4, 5]);
});

test('a day is a trend from 60% of its range in body, a range up to 25%, and mixed between', () => {
  const body = (close: number) => day({ open: 0, close, low: 0, high: 10 });
  const types = (days: readonly TradingDay[]) => profileOf(days).dayTypes;
  assert.deepEqual(types([body(6)]), { trend: 1, range: 0, mixed: 0 });
  assert.deepEqual(types([body(5.5)]), { trend: 0, range: 0, mixed: 1 });
  assert.deepEqual(types([body(2.5)]), { trend: 0, range: 1, mixed: 0 });
  assert.deepEqual(types([body(3)]), { trend: 0, range: 0, mixed: 1 });
  assert.deepEqual(types([body(-6)]), { trend: 1, range: 0, mixed: 0 });
  assert.deepEqual(types([body(0)]), { trend: 0, range: 1, mixed: 0 });
  assert.deepEqual(types([day({ open: 5, close: 5, low: 5, high: 5 })]), { trend: 0, range: 1, mixed: 0 });
  const mixedSample = types([body(6), body(-6), body(2.5), body(0), body(5.5), body(3), body(9)]);
  near(mixedSample.trend, 3 / 7);
  near(mixedSample.range, 2 / 7);
  near(mixedSample.mixed, 2 / 7);
});

test('London takes the Asian high, low, both or neither only by trading strictly beyond them', () => {
  const asia = phase(100, 110, 0, 9);
  const london = (low: number, high: number) => phase(low, high, 10, 19);
  const withLondon = (low: number, high: number, close: number, overrides: Partial<TradingDay> = {}) => day({ close, phases: [asia, london(low, high), null], ...overrides });
  const profile = profileOf([
    withLondon(102, 112, 113),
    withLondon(102, 112, 120),
    withLondon(102, 112, 95),
    withLondon(102, 112, 110),
    withLondon(98, 108, 97),
    withLondon(98, 108, 111),
    withLondon(98, 108, 100),
    withLondon(98, 112, 105),
    withLondon(102, 108, 105),
    withLondon(100, 110, 105),
    day({ phases: [asia, null, null] }),
    day({ phases: [null, london(98, 112), null] }),
    withLondon(98, 112, 105, { isComplete: false }),
  ]);
  const found = profile.asiaInLondon;
  assert.equal(found.days, 10);
  near(found.highOnly, 0.4);
  near(found.lowOnly, 0.3);
  near(found.both, 0.1);
  near(found.neither, 0.2);
  assert.equal(found.afterHigh.days, 4);
  near(found.afterHigh.continuation, 0.5);
  near(found.afterHigh.reversal, 0.25);
  near(found.afterHigh.inside, 0.25);
  assert.equal(found.afterLow.days, 3);
  near(found.afterLow.continuation, 1 / 3);
  near(found.afterLow.reversal, 1 / 3);
  near(found.afterLow.inside, 1 / 3);
});

test('with no day that took only one side there is nothing after it to report', () => {
  const asia = phase(100, 110, 0, 9);
  const found = profileOf([day({ phases: [asia, phase(98, 112, 10, 19), null] })]).asiaInLondon;
  assert.equal(found.both, 1);
  assert.deepEqual(found.afterHigh.days, 0);
  assert.ok(Number.isNaN(found.afterHigh.continuation));
  assert.ok(Number.isNaN(found.afterLow.inside));
  const none = profileOf([day()]).asiaInLondon;
  assert.equal(none.days, 0);
  assert.ok(Number.isNaN(none.highOnly));
  assert.ok(Number.isNaN(none.neither));
});

test('a previous day high is taken above it and held when the close stays above, among the days taking it', () => {
  const high = (peak: number, close: number, overrides: Partial<TradingDay> = {}) => day({ previousHigh: 100, high: peak, close, ...overrides });
  const profile = profileOf([
    high(101, 102),
    high(101, 99),
    high(100, 100),
    high(99, 99),
    high(105, 105, { previousHigh: NaN }),
    high(105, 105, { isComplete: false }),
    high(105, 105, { open: 101 }),
  ]);
  assert.equal(profile.previousDayHigh.days, 4, 'a day opening above the level cannot take it');
  near(profile.previousDayHigh.taken, 0.5);
  near(profile.previousDayHigh.held, 0.5);
  assert.equal(profile.previousDayLow.days, 0);
});

test('a previous day low is taken below it and held when the close stays below', () => {
  const low = (trough: number, close: number, overrides: Partial<TradingDay> = {}) => day({ previousLow: 50, open: 60, low: trough, high: 70, close, ...overrides });
  const profile = profileOf([low(49, 48), low(49, 51), low(49, 50), low(50, 40), low(60, 40), low(40, 40, { previousLow: NaN })]);
  assert.equal(profile.previousDayLow.days, 5);
  near(profile.previousDayLow.taken, 3 / 5);
  near(profile.previousDayLow.held, 1 / 3);
});

test('the previous week levels read the week fields, not the previous day ones', () => {
  const profile = profileOf([
    day({ previousHigh: 1000, previousLow: -1000, previousWeekHigh: 8, previousWeekLow: 2, open: 5, high: 10, low: 0, close: 9 }),
    day({ previousHigh: 1000, previousLow: -1000, previousWeekHigh: 8, previousWeekLow: 2, open: 5, high: 10, low: 0, close: 1 }),
    day({ previousHigh: 1000, previousLow: -1000, previousWeekHigh: 20, previousWeekLow: -5, open: 5, high: 10, low: 0, close: 1 }),
  ]);
  assert.equal(profile.previousWeekHigh.days, 3);
  near(profile.previousWeekHigh.taken, 2 / 3);
  near(profile.previousWeekHigh.held, 0.5);
  assert.equal(profile.previousWeekLow.days, 3);
  near(profile.previousWeekLow.taken, 2 / 3);
  near(profile.previousWeekLow.held, 0.5);
  assert.equal(profile.previousDayHigh.taken, 0);
  assert.ok(Number.isNaN(profile.previousDayHigh.held));
});

test('nothing taken leaves nothing to hold, and no known level leaves nothing at all', () => {
  const never = profileOf([day({ previousHigh: 50, high: 10 })]);
  assert.equal(never.previousDayHigh.days, 1);
  assert.equal(never.previousDayHigh.taken, 0);
  assert.ok(Number.isNaN(never.previousDayHigh.held));
  const unknown = profileOf([day()]);
  assert.equal(unknown.previousWeekLow.days, 0);
  assert.ok(Number.isNaN(unknown.previousWeekLow.taken));
  assert.ok(Number.isNaN(unknown.previousWeekLow.held));
});

test('the description gives each part of the profile on its own line, in order', () => {
  const morning = day({
    day: 0, weekday: 4, high: 10, atr: 2, open: 0, close: 6, highIndex: 12, lowIndex: 3, previousHigh: 8,
    phases: [phase(0, 4, 0, 9), phase(1, 10, 10, 19), null],
  });
  const evening = day({
    day: 31, weekday: 1, high: 20, atr: 5, open: 0, close: 10, highIndex: 15, lowIndex: 25, previousLow: 1,
    phases: [phase(0, 10, 0, 9), phase(2, 12, 10, 19), null],
  });
  const lines = describeProfile(profileOf([morning, evening])).split('\n');
  const expected = [
    'Days: 2 (1970-01-01 to 1970-02-01), complete days with a 14-day ATR',
    'Daily range in ATR: p10 4.10, p25 4.25, median 4.50, p75 4.75, p90 4.90',
    'Sessions (New York time): Asia 17:00 to the London open, London to 08:00, New York 08:00 to 17:00',
    "  Asia: range 2.00 ATR; day's high 0%, low 50%",
    "  London: range 3.25 ATR; day's high 100%, low 0%",
    "  New York: range n/a ATR; day's high 0%, low 0%",
    'Busiest hours (New York): n/a',
    'Weekdays: Mon 4.00 ATR (1 days), Tue n/a ATR (0 days), Wed n/a ATR (0 days), Thu 5.00 ATR (1 days), Fri n/a ATR (0 days)',
    'Day types: trend 50%, range 0%, mixed 50%',
    'London vs the Asian range (2 days): takes the high only 100%, the low only 0%, both 0%, neither 0%',
    '  after taking only the low (0 days): closes below it n/a, back inside n/a, above the Asian high n/a',
    '  after taking only the high (2 days): closes above it 50%, back inside 50%, below the Asian low 0%',
    'Previous day high (1 days opening below it): traded above on 100%, closed above it on 0% of those',
    'Previous day low (0 days opening above it): traded below on n/a, closed below it on n/a of those',
    'Previous week high (0 days opening below it): traded above on n/a, closed above it on n/a of those',
    'Previous week low (0 days opening above it): traded below on n/a, closed below it on n/a of those',
  ];
  assert.deepEqual(lines, expected);
});

test('the busiest hours are the six with the most range, highest first, skipping hours without data', () => {
  const hours = Array.from({ length: 24 }, (_, hour) => (hour < 10 ? NaN : (hour - 9) / 2));
  const lines = describeProfile(profileOf([day({ hours })])).split('\n');
  assert.equal(
    lines.find((line) => line.startsWith('Busiest hours')),
    'Busiest hours (New York): 23:00 7.00 ATR (70%), 22:00 6.50 ATR (65%), 21:00 6.00 ATR (60%), 20:00 5.50 ATR (55%), 19:00 5.00 ATR (50%), 18:00 4.50 ATR (45%)',
  );
  const sparse = Array.from({ length: 24 }, (_, hour) => (hour === 8 ? 2 : hour === 9 ? 1 : NaN));
  assert.equal(
    describeProfile(profileOf([day({ hours: sparse })])).split('\n').find((line) => line.startsWith('Busiest hours')),
    'Busiest hours (New York): 08:00 2.00 ATR (20%), 09:00 1.00 ATR (10%)',
  );
});

test('weekend days are named in the description when they traded', () => {
  const text = describeProfile(profileOf([day({ weekday: 0, high: 3 }), day({ weekday: 6, high: 4 })]));
  assert.ok(text.includes('Weekdays: Sun 3.00 ATR (1 days), Mon n/a ATR (0 days)'));
  assert.ok(text.includes('Fri n/a ATR (0 days), Sat 4.00 ATR (1 days)'));
});
