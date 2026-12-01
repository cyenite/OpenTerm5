import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameOf, levelsOf } from './levels';
import { knownScope } from './measure';
import { compileExpression } from './expression';
import { buildTape } from './tape';

const HOUR = 3600;
const DAY = 86400;

// Weekdays of H1 bars from 17:00 New York (22:00 UTC in winter). Day n trades between 1 + n / 1000
// and 1.02 + n / 1000 and closes at its top; volume is 1 except where `volume` says otherwise.
function weekdays(count: number, volume: (day: number, hour: number) => number = () => 1) {
  const rows: number[] = [];
  let day = 0;
  for (let start = Date.UTC(2026, 0, 4, 22) / 1000; day < count; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const base = 1 + day / 1000;
    for (let hour = 0; hour < 24; hour++) {
      const price = base + (hour / 23) * 0.02;
      rows.push(start + hour * HOUR, price, price + 0.0005, price - 0.0005, price, volume(day, hour));
    }
    day++;
  }
  return buildTape(Float64Array.from(rows), HOUR, (time) => time);
}

const near = (actual: number, expected: number, label: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} is not ${expected}`);

test('VWAP starts again each day and weighs each bar by its volume', () => {
  const tape = weekdays(2, (_, hour) => (hour === 1 ? 3 : 1));
  const levels = levelsOf(tape);
  near(levels.vwap[0], tape.close[0], 'the first bar is its own average');
  near(levels.vwap[1], (tape.close[0] + 3 * tape.close[1]) / 4, 'the second bar counts three times');
  near(levels.vwap[24], tape.close[24], 'the next day starts again');
  near(levels.vwapSd[0], 0, 'one bar has no spread');
  assert.ok(Number.isNaN(levels.vwapLondon[0]), 'London\'s VWAP is unknown in Asia');
  const londonOpen = Array.from(tape.phase).findIndex((phase) => phase === 1);
  near(levels.vwapLondon[londonOpen], tape.close[londonOpen], 'it starts at the London open');
  near(levels.vwapWeek[24], (levels.vwap[23] * 26 + tape.close[24]) / 27, 'the week runs on across days');
});

test('Saty levels hang off the last complete day\'s close and Wilder\'s ATR to it', () => {
  const tape = weekdays(20);
  const levels = levelsOf(tape);
  const firstOfDay = (day: number) => tape.days[day].first;
  assert.ok(Number.isNaN(levels.satyClose[firstOfDay(0)]), 'no day before the first');
  near(levels.satyClose[firstOfDay(3)], tape.days[2].close, 'the day before\'s close');
  assert.ok(Number.isNaN(levels.satyAtr[firstOfDay(13)]), 'fourteen days build the ATR');
  // Yesterday's close sits inside each day's range, so every true range is the range itself.
  near(levels.satyAtr[firstOfDay(18)], tape.days[17].high - tape.days[17].low, 'constant ranges average to themselves');
  const scope = knownScope(tape);
  const at = firstOfDay(18);
  near(compileExpression('saty.goldenUp', scope).evaluate(at), levels.satyClose[at] + 0.618 * levels.satyAtr[at], 'the golden gate');
  near(compileExpression('saty.triggerDown', scope).evaluate(at), levels.satyClose[at] - 0.236 * levels.satyAtr[at], 'the put trigger');
  assert.ok(Number.isNaN(levels.satyWeekClose[firstOfDay(0)]), 'no week before the first');
  near(levels.satyWeekClose[firstOfDay(5)], tape.days[4].close, 'last week\'s close');
});

test('a higher timeframe is read only once its bar has closed', () => {
  const tape = weekdays(3);
  const daily = frameOf(tape, 'd1')!;
  assert.equal(daily.latest(tape.days[0].first), -1);
  assert.equal(daily.latest(tape.days[1].last), 0, 'yesterday, not today');
  near(daily.values.close(0), tape.days[0].close, 'a day closes at its last bar');
  const hourly = frameOf(tape, 'h1');
  assert.equal(hourly, null, 'an hour is not above an hourly tape');
  const ema = compileExpression('ema(close, 2, d1)', knownScope(tape));
  near(ema.evaluate(tape.days[2].first), (tape.days[0].close + tape.days[1].close) / 2, 'the first two days seed it');
});
