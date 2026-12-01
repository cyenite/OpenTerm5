import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownScope, measure, MeasureError, outcomeScope, type MeasureRequest } from './measure';
import { namedSymbols, strengthSeries, withPeers, withStrength } from './peers';
import { buildTape, tapeOutcomes } from './tape';

const HOUR = 3600;
const DAY = 86400;

interface Day {
  readonly price: (utcHour: number, dayIndex: number) => number;
  readonly isMissing?: (utcHour: number, dayIndex: number) => boolean;
}

// Twenty January weekdays of H1 bars, 22:00 to 22:00 UTC (17:00 to 17:00 New York).
function market({ price, isMissing }: Day) {
  const rows: number[] = [];
  let dayIndex = 0;
  for (let start = Date.UTC(2026, 0, 4, 22) / 1000; dayIndex < 20; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (let hour = 0; hour < 24; hour++) {
      const time = start + hour * HOUR;
      const utcHour = new Date(time * 1000).getUTCHours();
      if (isMissing?.(utcHour, dayIndex)) continue;
      const value = price(utcHour, dayIndex);
      rows.push(time, value, value + 0.001, value - 0.001, value, 10);
    }
    dayIndex++;
  }
  const tape = buildTape(Float64Array.from(rows), HOUR, (time) => time);
  return { tape, outcomes: tapeOutcomes(tape) };
}

const wave = (hour: number, day: number) => 1 + 0.002 * Math.sin(hour + day * 3);

test('another market is read at its bar at or before this one, and unknown once its bar is stale', () => {
  const base = market({ price: wave });
  const peer = market({ price: (hour, day) => 2 * wave(hour, day), isMissing: (hour, day) => day === 16 && hour >= 10 && hour <= 14 });
  const scope = withPeers(base.tape, knownScope(base.tape), [{ symbol: 'GBPUSD', ...peer }], false);
  // The day's first bar is 22:00 UTC, so a UTC hour is (hour + 2) % 24 hours after it.
  const at = (day: number, hour: number) => base.tape.time.indexOf(base.tape.time[base.tape.days[day].first] + ((hour + 2) % 24) * HOUR);
  const close = scope.values['GBPUSD.close'];
  assert.equal(close(at(5, 9)), 2 * wave(9, 5));
  assert.equal(close(at(16, 10)), 2 * wave(9, 16), 'a missing bar takes the one before it');
  assert.equal(close(at(16, 12)), 2 * wave(9, 16), 'still within three bars');
  assert.ok(Number.isNaN(close(at(16, 13))), 'four bars old is stale');
  assert.ok(Number.isNaN(scope.values['GBPUSD.asia.low'](at(5, 3))), 'the Asian range is unknown during Asia');
  assert.ok(Number.isFinite(scope.values['GBPUSD.asia.low'](at(5, 9))));
  assert.ok(scope.series.has('GBPUSD.close'));
  assert.ok(Math.abs(scope.values['GBPUSD.corr'](at(10, 12)) - 1) < 1e-9, 'a market that is twice this one moves with it');
  assert.equal(scope.values['GBPUSD.final.close'], undefined, 'outcomes are only offered to then');
  const after = withPeers(base.tape, outcomeScope(base.tape, base.outcomes), [{ symbol: 'GBPUSD', ...peer }], true);
  assert.equal(after.values['GBPUSD.final.close'](at(5, 9)), peer.tape.days[5].close);
});

test('a condition can ask whether another market confirmed a sweep, and cannot see its future', () => {
  // On even days this market dips below its Asian low in London; the other one dips too on days that are multiples of four.
  const dip = (dips: (day: number) => boolean) => (hour: number, day: number) => (hour === 9 && dips(day) ? 0.99 : 1);
  const base = market({ price: dip((day) => day % 2 === 0) });
  const peer = market({ price: dip((day) => day % 4 === 0) });
  const peers = [{ symbol: 'GBPUSD', ...peer }];
  const scopes = { known: withPeers(base.tape, knownScope(base.tape), peers, false), outcome: withPeers(base.tape, outcomeScope(base.tape, base.outcomes), peers, true) };
  const request = (when: string): MeasureRequest => ({ when, then: null, side: null, stop: null, target: null, cost: 0, holdDays: 0 });
  const swept = measure(base.tape, base.outcomes, request('phase == london and low < asia.low'), scopes);
  const divergent = measure(base.tape, base.outcomes, request('phase == london and low < asia.low and GBPUSD.day.low >= GBPUSD.asia.low'), scopes);
  assert.equal(swept.events.hits, 3, 'even days among the six sampled days 14 to 19');
  assert.equal(divergent.events.hits, 2, 'day 16 is a multiple of four, so the other market confirmed it');
  assert.throws(() => measure(base.tape, base.outcomes, request('GBPUSD.up60 > 0'), scopes), (error: Error) => error instanceof MeasureError && /only known after the bar/.test(error.message));
});

test('the markets a condition names are found by their symbol prefix', () => {
  const candidates = ['GBPUSD', 'EURGBP', 'XAUUSD'];
  assert.deepEqual(namedSymbols(['low < asia.low and GBPUSD.day.low >= GBPUSD.asia.low', null, 'EURGBP.close'], candidates), ['GBPUSD', 'EURGBP']);
  assert.deepEqual(namedSymbols(['asia.low < prev.low and strength.USD > 0'], candidates), []);
});

test('currency strength sums each currency\'s move against the basket from the day\'s first bar', () => {
  const eur = (hour: number, day: number) => 0.001 * Math.sin(hour * 0.7 + day);
  const gbp = (hour: number, day: number) => 0.001 * Math.cos(hour * 0.3 + day);
  // Currencies' log levels summing to zero: USD carries minus the others.
  const level = { EUR: eur, GBP: gbp, USD: (hour: number, day: number) => -eur(hour, day) - gbp(hour, day) };
  const pair = (base: keyof typeof level, quote: keyof typeof level) => market({ price: (hour, day) => Math.exp(level[base](hour, day) - level[quote](hour, day)) });
  const eurusd = pair('EUR', 'USD');
  const pairs = [['EUR', 'USD', eurusd], ['GBP', 'USD', pair('GBP', 'USD')], ['EUR', 'GBP', pair('EUR', 'GBP')]] as const;
  const strengths = strengthSeries(eurusd.tape, ['USD', 'EUR', 'GBP'], pairs.map(([base, quote, { tape }]) => ({ base, quote, times: tape.time, closes: tape.close })));
  const day = eurusd.tape.days[6];
  const index = day.first + 9;
  const hourOf = (at: number) => new Date(eurusd.tape.time[at] * 1000).getUTCHours();
  const expected = 100 * (eur(hourOf(index), 6) - eur(new Date((eurusd.tape.time[day.first] - HOUR) * 1000).getUTCHours(), 5));
  assert.ok(Math.abs(strengths[1][index] - expected) < 1e-9, `EUR moved ${strengths[1][index]} against ${expected}`);
  assert.ok(Math.abs(strengths[0][index] + strengths[1][index] + strengths[2][index]) < 1e-9, 'the currencies balance');
  const scope = withStrength(knownScope(eurusd.tape), ['USD', 'EUR', 'GBP'], strengths);
  assert.equal(scope.values['strength.EUR'](index), strengths[1][index]);
});
