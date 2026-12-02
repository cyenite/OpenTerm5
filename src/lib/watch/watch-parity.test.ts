import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownScope } from '../conditions/measure';
import { buildTape } from '../conditions/tape';
import { WatchEngine, type WatchTape } from './watch-engine';
import type { WatchInput } from './watch-model';

const M5 = 300;
// Monday 2025-12-01 08:00 UTC: M5 bars swinging round 100 so conditions turn on and off.
const START = Date.UTC(2025, 11, 1, 8) / 1000;
const BARS = 240;

function rows(count: number): Float64Array {
  const out = new Float64Array(count * 6);
  for (let index = 0; index < count; index++) {
    const close = 100 + 3 * Math.sin(index / 7) + (index % 5) * 0.2;
    out.set([START + index * M5, close - 0.1, close + 0.4, close - 0.4, close, 10], index * 6);
  }
  return out;
}

const tapeOf = (count: number): WatchTape => {
  const tape = buildTape(rows(count), M5, (time) => time);
  return { tape, scope: knownScope(tape) };
};

const endOf = (bar: number) => (START + (bar + 1) * M5) * 1000;

const watches: WatchInput[] = [
  { name: 'Above 102', when: 'close > 102', note: 'n', isRepeating: true },
  { name: 'Over its average', when: 'crossesAbove(close, sma(close, 20))', note: 'n', isRepeating: true },
  { name: 'Dip, for 30 bars', when: 'close < 97.5', note: 'n', expires: '30 bars', isRepeating: true },
];

// What fired, bar by bar, as `[watch, end time]`, and what lapsed.
function record(engine: WatchEngine, check: (bar: number) => void, from: number) {
  const fired: [string, number][] = [];
  const expired: [string, number][] = [];
  for (let bar = from; bar < BARS; bar++) {
    check(bar);
    const result = engine.check(endOf(bar));
    fired.push(...result.fired.map((item): [string, number] => [item.watch.name, item.time]));
    expired.push(...result.expired.map((watch): [string, number] => [watch.name, endOf(bar)]));
  }
  return { fired, expired };
}

test('watches fire on the same closes live, as bars arrive one by one, as they do replayed', () => {
  const setAt = 40;
  const full = tapeOf(BARS);
  const replayed = new WatchEngine(() => full, () => ({ flat: 1 }), 'M5');
  for (const watch of watches) replayed.add(watch, endOf(setAt));
  const replay = record(replayed, () => undefined, setAt + 1);

  let growing = tapeOf(setAt + 1);
  const liveEngine = new WatchEngine(() => growing, () => ({ flat: 1 }), 'M5');
  for (const watch of watches) liveEngine.add(watch, endOf(setAt));
  const live = record(liveEngine, (bar) => {
    growing = tapeOf(bar + 1);
    liveEngine.rebind();
  }, setAt + 1);

  assert.ok(replay.fired.length >= 6, 'the series gives each watch something to do');
  assert.deepEqual(live.fired, replay.fired);
  assert.deepEqual(live.expired, replay.expired);
});

test('a live check that falls behind several bars catches up on every close it passed', () => {
  const full = tapeOf(BARS);
  const replayed = new WatchEngine(() => full, () => ({ flat: 1 }), 'M5');
  replayed.add(watches[0], endOf(40));
  const everyBar = record(replayed, () => undefined, 41).fired;
  let growing = tapeOf(41);
  const late = new WatchEngine(() => growing, () => ({ flat: 1 }), 'M5');
  late.add(watches[0], endOf(40));
  const fired: [string, number][] = [];
  let lastBar = 40;
  // The app looks only every 10 bars here, as a busy or sleeping machine might, and checks again at
  // the same clock until nothing more fires, since a watch reports one close at a time.
  for (let bar = 50; bar < BARS; bar += 10) {
    growing = tapeOf(bar + 1);
    late.rebind();
    for (let found = late.check(endOf(bar)).fired; found.length; found = late.check(endOf(bar)).fired) fired.push(...found.map((item): [string, number] => [item.watch.name, item.time]));
    lastBar = bar;
  }
  assert.deepEqual(fired, everyBar.filter(([, time]) => time <= endOf(lastBar)));
});
