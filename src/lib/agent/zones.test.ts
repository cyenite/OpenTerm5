import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bar } from '@meridian/charts';
import { closedBars, distanceTo, isAlive, zoneLine, zonesOf } from './zones';

const M15 = 900;

// 15m bars walking through closes 1/1000 apart from where `bars` ends, each bar's wicks 0.0002 beyond its body.
function walk(bars: Bar[], closes: readonly number[]): Bar[] {
  let open = bars.at(-1)?.close ?? closes[0];
  for (const close of bars.length ? closes : closes.slice(1)) {
    bars.push({ time: bars.length * M15, open, high: Math.max(open, close) + 0.0002, low: Math.min(open, close) - 0.0002, close });
    open = close;
  }
  return bars;
}

const steps = (from: number, to: number) => Array.from({ length: Math.abs(to - from) }, (_, index) => (from + Math.sign(to - from) * (index + 1)) / 1000);

// Up to 1.010, down to 1.000, an indecision base, an impulse leaving a gap, and on through the 1.010 high.
function baseAndImpulse(): Bar[] {
  const bars = walk([], [1, ...steps(1000, 1010), ...steps(1010, 1000)]);
  bars.push({ time: bars.length * M15, open: 1.0000, high: 1.0004, low: 0.9997, close: 1.0001 });
  bars.push({ time: bars.length * M15, open: 1.0001, high: 1.0042, low: 1.0000, close: 1.0040 });
  return walk(bars, steps(1004, 1013));
}

test('demand is the last candle before the impulse that broke structure, with its checklist', () => {
  const bars = baseAndImpulse();
  const zones = zonesOf(bars, { period: M15, unit: 1 });
  const demand = zones.find((zone) => zone.kind === 'demand' && zone.timeframe === 'm15' && Math.abs(zone.top - 1.0004) < 1e-9);
  assert.ok(demand, `zones: ${zones.map((zone) => `${zone.timeframe} ${zone.kind} ${zone.bottom}-${zone.top}`).join('; ')}`);
  assert.ok(Math.abs(demand.bottom - 0.9997) < 1e-9, 'the base candle, wick and all');
  assert.equal(demand.time, 20 * M15);
  assert.equal(demand.leftAt, 22 * M15, 'it left at the close of the impulse');
  assert.ok(demand.impulseAtr > 2 && demand.hasGap, `impulse ${demand.impulseAtr} ATR, gap ${demand.hasGap}`);
  assert.deepEqual([demand.touches, demand.endedAt, demand.trend, demand.isExtreme], [0, null, 'up', true]);
  const line = zoneLine(demand, (value) => value.toFixed(4), String, 0);
  assert.match(line, /^15m demand 0\.9997-1\.0004 \(base 18000\): untested; \d\.\d ATR impulse leaving a gap that broke structure \((minor|major) (BOS|CHoCH)\); with the 15m uptrend; the extreme of its leg; inside a 30m demand zone; price is inside it$/);
});

test('a return into the zone is a touch, and a close through it ends it', () => {
  const bars = walk(baseAndImpulse(), [...steps(1013, 1000), ...steps(1000, 1006), ...steps(1006, 995)]);
  const demand = zonesOf(bars, { period: M15, unit: 1 }).find((zone) => zone.kind === 'demand' && zone.timeframe === 'm15' && Math.abs(zone.top - 1.0004) < 1e-9)!;
  assert.equal(demand.touches, 2, 'down into it at 1.000, away, and back in on the way through');
  assert.ok(demand.endedAt !== null && demand.lastTouchAt !== null);
  assert.ok(isAlive(demand, demand.lastTouchAt) && !isAlive(demand, demand.endedAt) && !isAlive(demand, demand.formedAt - 1));
  assert.equal(demand.isExtreme, false, 'an ended zone is no extreme');
});

test('a larger timeframe is built from the bars, without its unfinished last bar', () => {
  const bars = walk([], [1, ...steps(1000, 1009)]);
  const hours = closedBars(bars, 3600, { period: M15, unit: 1 });
  assert.equal(hours.length, 2, 'nine 15m bars make two whole hours and a quarter of a third');
  assert.deepEqual([hours[0].open, hours[0].close, hours[1].time], [1, 1.004, 3600]);
  assert.ok(Math.abs(hours[0].high - 1.0042) < 1e-9);
});

test('distance to a zone is zero inside it and the gap to its nearest edge outside', () => {
  const zone = { top: 1.01, bottom: 1 };
  assert.equal(distanceTo(zone, { high: 1.005, low: 1.003 }), 0);
  assert.ok(Math.abs(distanceTo(zone, { high: 1.03, low: 1.02 }) - 0.01) < 1e-12);
  assert.ok(Math.abs(distanceTo(zone, { high: 0.99, low: 0.98 }) - 0.01) < 1e-12);
});
