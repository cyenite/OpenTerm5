import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bar } from '@meridian/charts';
import { atrSeries, fairValueGaps, findPivots, liquidityPools, momentumRead, orderBlockAt, readStructure, structureDegrees, structureFlags, traceGaps, traceStructure, type Leg } from './structure';

const HOUR = 3_600_000;
const WICK = 0.0005;

// Straight legs between the given prices, ten clean bars each.
function walk(points: readonly number[], perLeg = 10): Bar[] {
  const bars: Bar[] = [];
  let price = points[0];
  for (let point = 1; point < points.length; point++) {
    const step = (points[point] - points[point - 1]) / perLeg;
    for (let index = 0; index < perLeg; index++) {
      const open = price;
      const close = price + step;
      bars.push({ time: (bars.length + 1) * HOUR, open, close, high: Math.max(open, close) + WICK, low: Math.min(open, close) - WICK });
      price = close;
    }
  }
  return bars;
}

const bar = (time: number, open: number, high: number, low: number, close: number): Bar => ({ time: time * HOUR, open, high, low, close });
const degree = (bars: readonly Bar[], key: 'minor' | 'major') => readStructure(bars)!.degrees.find((reading) => reading.degree === key)!;

test('an uptrend of higher highs and higher lows reads up, with breaks of structure', () => {
  const bars = walk([1.0, 1.1, 1.05, 1.15, 1.1, 1.2, 1.17]);
  const reading = degree(bars, 'major');
  assert.equal(reading.trend, 'up');
  assert.deepEqual(reading.legs.map((leg) => leg.endLabel), [null, 'HL', 'HH', 'HL', 'HH', null]);
  assert.ok(reading.events.some((event) => event.kind === 'bos' && event.direction === 'up'));
  assert.ok(reading.events.every((event) => event.kind !== 'choch'));
  assert.equal(reading.invalidation?.price.toFixed(4), (1.1 - WICK).toFixed(4));
  assert.equal(reading.continuation?.price.toFixed(4), (1.2 + WICK).toFixed(4));
});

test('a close below the last higher low is a change of character', () => {
  const bars = walk([1.0, 1.1, 1.05, 1.15, 1.1, 1.2, 1.04]);
  const reading = degree(bars, 'major');
  const last = reading.events[reading.events.length - 1];
  assert.equal(reading.trend, 'down');
  assert.equal(last.kind, 'choch');
  assert.equal(last.direction, 'down');
  assert.equal(last.level.toFixed(4), (1.1 - WICK).toFixed(4));
});

test('a wick through a high that closes back below is a sweep, not a break', () => {
  const bars = walk([0.98, 1.0, 1.1, 1.05]);
  const top = 1.1 + WICK;
  const next = () => bars.length + 1;
  bars.push(bar(next(), 1.05, 1.06, 1.049, 1.058));
  for (let index = 0; index < 6; index++) bars.push(bar(next(), 1.058 + index * 0.006, 1.064 + index * 0.006 + WICK, 1.058 + index * 0.006 - WICK, 1.064 + index * 0.006));
  bars.push(bar(next(), 1.094, top + 0.004, 1.093, 1.096));
  bars.push(bar(next(), 1.096, 1.097, 1.08, 1.082));
  const reading = degree(bars, 'minor');
  const sweep = reading.events.find((event) => event.kind === 'sweep');
  assert.ok(sweep);
  assert.equal(sweep.direction, 'up');
  assert.equal(sweep.level.toFixed(4), top.toFixed(4));
  assert.ok(!reading.events.some((event) => event.kind !== 'sweep' && event.direction === 'up' && event.time > sweep.time - 1));
});

test('clean fast legs read impulsive and slow overlapping ones corrective', () => {
  const bars = walk([1.0, 1.1], 10);
  // A slow drift down: two steps down, one up, with wide overlapping bars.
  let price = 1.1;
  for (let index = 0; index < 24; index++) {
    const close = price + (index % 3 === 2 ? 0.002 : -0.0025);
    bars.push(bar(11 + index, price, Math.max(price, close) + 0.003, Math.min(price, close) - 0.003, close));
    price = close;
  }
  const atrs = atrSeries(bars);
  const pivots = findPivots(bars, atrs, 1);
  assert.equal(pivots[0].kind, 'low');
  const reading = degree(bars, 'minor');
  assert.equal(reading.legs[0].character, 'impulsive');
  assert.equal(reading.legs[reading.legs.length - 1].direction, 'down');
  assert.equal(reading.legs[reading.legs.length - 1].character, 'corrective');
});

test('fair value gaps are found, measured and dropped once filled', () => {
  const bars = [bar(1, 1, 1.01, 0.99, 1.005), bar(2, 1.005, 1.05, 1.004, 1.045), bar(3, 1.045, 1.06, 1.03, 1.055), bar(4, 1.055, 1.058, 1.02, 1.025)];
  const atrs = bars.map(() => 0.02);
  const [gap] = fairValueGaps(bars, atrs, 1.025);
  assert.equal(gap.direction, 'up');
  assert.equal(gap.bottom, 1.01);
  assert.equal(gap.top, 1.03);
  assert.equal(gap.filled.toFixed(2), '0.50');
  bars.push(bar(5, 1.025, 1.03, 1.0, 1.02));
  assert.deepEqual(fairValueGaps(bars, [...atrs, 0.02], 1.02), []);
});

test('equal highs nothing has traded through are buy-side liquidity', () => {
  const bars = walk([1.0, 1.1, 1.05, 1.1, 1.06, 1.08]);
  const atrs = atrSeries(bars);
  const pools = liquidityPools(bars, findPivots(bars, atrs, 1), atrs[atrs.length - 1], bars[bars.length - 1].close);
  const buy = pools.find((pool) => pool.side === 'buy');
  assert.ok(buy);
  assert.equal(buy.touches, 2);
  assert.equal(buy.price.toFixed(4), (1.1 + WICK).toFixed(4));
  const taken = walk([1.0, 1.1, 1.05, 1.1, 1.06, 1.12]);
  const takenAtrs = atrSeries(taken);
  assert.ok(!liquidityPools(taken, findPivots(taken, takenAtrs, 1), takenAtrs[takenAtrs.length - 1], 1.12).some((pool) => pool.side === 'buy' && pool.price < 1.11));
});

test('momentum compares the latest legs each way', () => {
  const leg = (direction: 'up' | 'down', sizeAtr: number) => ({ direction, sizeAtr }) as Leg;
  assert.equal(momentumRead([leg('up', 3), leg('down', 1), leg('up', 2), leg('down', 1.6), leg('up', 1.2)]), 'Up legs shrinking (3.0, 2.0, 1.2 ATR); down legs growing (1.0, 1.6 ATR).');
  assert.equal(momentumRead([leg('up', 2)]), 'Up legs too few to compare; down legs too few to compare.');
});

// Whether a break left a gap is known one bar after it, so that flag is left out of the comparison.
test('a reading never uses later bars: events up to a bar stay the same as more bars arrive', () => {
  const bars = walk([1.0, 1.1, 1.05, 1.15, 1.1, 1.2, 1.04, 1.12, 1.0, 1.06]);
  for (const cut of [45, 60, 75]) {
    const early = degree(bars.slice(0, cut), 'minor').events.map(({ hasGap, ...event }) => event);
    const late = degree(bars, 'minor').events.filter((event) => event.time <= bars[cut - 1].time).map(({ hasGap, ...event }) => event);
    assert.deepEqual(late.slice(-early.length), early);
  }
});

test('too few bars give no reading', () => {
  assert.equal(readStructure(walk([1, 1.01], 10)), null);
});

test('a break carries its order block: the last candle against it at the turn that launched it', () => {
  const bars = [bar(1, 1.02, 1.021, 1.01, 1.012), bar(2, 1.012, 1.013, 1.0, 1.008), bar(3, 1.008, 1.012, 1.001, 1.011), bar(4, 1.011, 1.03, 1.01, 1.028)];
  assert.deepEqual(orderBlockAt(bars, 2, 'up'), { time: 2 * HOUR, high: 1.013, low: 1.0 });
  assert.deepEqual(orderBlockAt([bar(1, 1.0, 1.01, 0.99, 1.005)], 0, 'up'), { time: HOUR, high: 1.01, low: 0.99 });
  const reading = degree(walk([1.0, 1.1, 1.05, 1.15, 1.1, 1.2]), 'major');
  assert.ok(reading.events.filter((event) => event.kind !== 'sweep').every((event) => event.orderBlock !== null));
});

test('reading a period lists every event since its start and none before', () => {
  const bars = walk([1.0, 1.1, 1.05, 1.15, 1.1, 1.2, 1.04, 1.12, 1.0, 1.06, 1.02, 1.09]);
  const since = bars[50].time;
  const all = readStructure(bars, bars[0].time)!.degrees.find((reading) => reading.degree === 'minor')!;
  const period = readStructure(bars, since)!.degrees.find((reading) => reading.degree === 'minor')!;
  assert.ok(period.events.length > 0);
  assert.ok(period.events.every((event) => event.time >= since));
  assert.deepEqual(period.events, all.events.filter((event) => event.time >= since));
  assert.equal(period.eventsLeftOut, 0);
});

test('the bar-by-bar trace is what a reading taken at each bar sees', () => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bars: Bar[] = [];
  let price = 1.1;
  for (let index = 0; index < 600; index++) {
    const open = price;
    price += (random() - 0.5) * 0.004 + Math.sin(index / 40) * 0.0008;
    bars.push({ time: (index + 1) * HOUR, open, close: price, high: Math.max(open, price) + random() * 0.001, low: Math.min(open, price) - random() * 0.001 });
  }
  const bits = [['bos', 'up', structureFlags.bosUp], ['bos', 'down', structureFlags.bosDown], ['choch', 'up', structureFlags.chochUp], ['choch', 'down', structureFlags.chochDown], ['sweep', 'up', structureFlags.sweepUp], ['sweep', 'down', structureFlags.sweepDown]] as const;
  for (const { key, reversalAtr } of structureDegrees) {
    const trace = traceStructure(bars, reversalAtr);
    assert.ok(trace.flags.some(Boolean) && trace.trend.includes(1) && trace.trend.includes(-1), `${key} saw breaks both ways`);
    for (let index = 40; index < bars.length; index += 7) {
      const reading = readStructure(bars.slice(0, index + 1))!.degrees.find((candidate) => candidate.degree === key)!;
      const trend = reading.trend === 'up' ? 1 : reading.trend === 'down' ? -1 : 0;
      assert.equal(trace.trend[index], trend, `${key} trend at ${index}`);
      assert.equal(trace.invalidation[index], reading.invalidation?.price ?? Number.NaN, `${key} invalidation at ${index}`);
      const atBar = reading.events.filter((event) => event.time === bars[index].time);
      const flags = bits.filter(([kind, direction]) => atBar.some((event) => event.kind === kind && event.direction === direction)).reduce((sum, [, , bit]) => sum | bit, 0);
      assert.equal(trace.flags[index], flags, `${key} events at ${index}`);
    }
  }
});


test('a year of five-minute bars traces in well under a few seconds', () => {
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let price = 1.1;
  const bars: Bar[] = Array.from({ length: 100_000 }, (_, index) => {
    const open = price;
    price += (random() - 0.5) * 0.001;
    return { time: (index + 1) * HOUR, open, close: price, high: Math.max(open, price) + random() * 0.0003, low: Math.min(open, price) - random() * 0.0003 };
  });
  const started = performance.now();
  traceStructure(bars, 1);
  assert.ok(performance.now() - started < 5000);
});

function wander(count: number, seed = 11): Bar[] {
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bars: Bar[] = [];
  let price = 1.1;
  for (let index = 0; index < count; index++) {
    const open = price;
    price += (random() - 0.5) * 0.004 + Math.sin(index / 40) * 0.0008;
    bars.push({ time: (index + 1) * HOUR, open, close: price, high: Math.max(open, price) + random() * 0.001, low: Math.min(open, price) - random() * 0.001 });
  }
  return bars;
}

test('a break\'s order block is the demand or supply zone until a close beyond its far side', () => {
  const bars = wander(600);
  const trace = traceStructure(bars, 1);
  const reading = degree(bars, 'minor');
  let zones = 0;
  for (const event of reading.events) {
    if (!event.orderBlock || event.kind === 'sweep') continue;
    const index = bars.findIndex((candidate) => candidate.time === event.time);
    const [top, bottom] = event.direction === 'up' ? [trace.demandTop[index], trace.demandBottom[index]] : [trace.supplyTop[index], trace.supplyBottom[index]];
    if (Number.isNaN(top)) continue;
    zones++;
    assert.equal(top, event.orderBlock.high);
    assert.equal(bottom, event.orderBlock.low);
  }
  assert.ok(zones > 3, 'the wander breaks with order blocks several times');
  bars.forEach((bar, index) => {
    // A zone closed through shows on that bar and is gone from the next, unless a new break replaced it.
    const isNewDemand = trace.flags[index + 1] & (structureFlags.bosUp | structureFlags.chochUp);
    const isNewSupply = trace.flags[index + 1] & (structureFlags.bosDown | structureFlags.chochDown);
    if (bar.close < trace.demandBottom[index] && !isNewDemand) assert.ok(Number.isNaN(trace.demandBottom[index + 1]), `demand closed through at ${index}`);
    if (bar.close > trace.supplyTop[index] && !isNewSupply) assert.ok(Number.isNaN(trace.supplyTop[index + 1]), `supply closed through at ${index}`);
  });
});

test('the leg points from the older swing to the newer', () => {
  const trace = traceStructure(walk([1.0, 1.1, 1.05, 1.15, 1.1]), 1);
  const last = trace.legDirection.length - 1;
  assert.equal(trace.legDirection[last], 1, 'the last confirmed swings are the low at 1.05 and the high at 1.15');
  assert.equal(trace.swingHigh[last].toFixed(4), (1.15 + WICK).toFixed(4));
  assert.equal(trace.swingLow[last].toFixed(4), (1.05 - WICK).toFixed(4));
  assert.equal(trace.legDirection[0], 0);
});

test('equal highs rest as liquidity above until price trades through them', () => {
  const bars = walk([1.0, 1.1, 1.05, 1.1, 1.05, 1.2]);
  const trace = traceStructure(bars, 1);
  const top = 1.1 + WICK;
  const resting = Array.from(trace.poolAbove).findIndex((price) => Math.abs(price - top) < 1e-9);
  assert.ok(resting > 30, 'the pool shows once the second high is confirmed');
  const through = bars.findIndex((bar, index) => index > resting && bar.high > top);
  assert.ok(Math.abs(trace.poolAbove[through] - top) < 1e-9, 'still there on the bar that trades through, so a sweep of it can be seen');
  assert.ok(Number.isNaN(trace.poolAbove[through + 1]), 'gone from the next bar');
});

test('a fair value gap forms on its third candle and lasts until traded through', () => {
  const bars = [bar(1, 1.0, 1.001, 0.999, 1.0), bar(2, 1.0, 1.001, 0.999, 1.0), bar(3, 1.0, 1.001, 0.999, 1.0), bar(4, 1.0, 1.02, 0.999, 1.019), bar(5, 1.019, 1.03, 1.01, 1.025), bar(6, 1.025, 1.026, 1.011, 1.015), bar(7, 1.015, 1.016, 0.995, 0.997), bar(8, 0.997, 1.012, 0.996, 1.0)];
  const gaps = traceGaps(bars);
  assert.deepEqual(Array.from(gaps.bull), [0, 0, 0, 0, 1, 0, 0, 0]);
  assert.equal(gaps.bullBottom[4], 1.001);
  assert.equal(gaps.bullTop[4], 1.01);
  assert.equal(gaps.bullTop[5], 1.01, 'a bar into the gap leaves it');
  assert.equal(gaps.bullTop[6], 1.01, 'the bar through its bottom still sees it');
  assert.ok(Number.isNaN(gaps.bullTop[7]), 'and it is filled from the next');
  assert.ok(Array.from(gaps.bear).every((flag) => flag === 0));
});
