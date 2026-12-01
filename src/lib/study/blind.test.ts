import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decisionBar } from './forecast';
import { EXAM_DAYS } from '../../../shared/study';
import { baseRates, brier, sampleStudyDays, screenResult, screenStep, studyDays, type ScreenView } from './blind';
import { buildTape, tapeOutcomes } from './tape';

const HOUR = 3600;
const DAY = 86400;

// Weekdays of bars from November 2025 on a UTC broker clock, as a seeded random walk around `level`.
// With `sweepAt`, London trades a little above the Asian high at that New York hour on every day.
function market(days: number, period: number, level: number, seed: number, sweepAt: number | null = null) {
  const rows: number[] = [];
  let state = seed;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  let price = level;
  let dayIndex = 0;
  for (let start = Date.UTC(2025, 10, 2, 22) / 1000; dayIndex < days; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    let asiaHigh = -Infinity;
    for (let time = start; time < start + DAY; time += period) {
      const newYorkHour = (new Date(time * 1000).getUTCHours() + 19) % 24;
      const open = price;
      price += (random() - 0.5) * level * 0.002;
      let high = Math.max(open, price) + level * 0.0002;
      const low = Math.min(open, price) - level * 0.0002;
      if (newYorkHour >= 17 || newYorkHour < 3) asiaHigh = Math.max(asiaHigh, high);
      if (sweepAt !== null && newYorkHour === sweepAt && new Date(time * 1000).getUTCMinutes() === 0) high = asiaHigh + level * 0.001;
      rows.push(time, open, high, low, price, 10);
    }
    dayIndex++;
  }
  const tape = buildTape(Float64Array.from(rows), period, (time) => time);
  return { tape, outcomes: tapeOutcomes(tape) };
}

test('study days stop before the exam window and the sample is stratified, reproducible and evenly named', () => {
  const { tape, outcomes } = market(300, HOUR, 1.08, 11);
  const examFrom = tape.days.filter((day) => day.isComplete).at(-1)!.day - EXAM_DAYS;
  const days = studyDays(tape, outcomes, examFrom);
  assert.ok(days.length > 100, `${days.length} study days`);
  assert.ok(days.every((day) => day.day < examFrom && day.isComplete));
  const plan = sampleStudyDays(tape, days, 80, 20, 1234);
  assert.equal(plan.length, 80);
  assert.equal(new Set(plan.map((item) => item.day)).size, 80);
  assert.ok(plan.every((item) => item.day < examFrom));
  assert.equal(plan.filter((item) => item.isNamed).length, 20);
  assert.ok(plan.every((item, index) => item.isNamed === (index % 4 === 3)), 'named days are spread evenly');
  assert.deepEqual(sampleStudyDays(tape, days, 80, 20, 1234), plan);
  assert.notDeepEqual(sampleStudyDays(tape, days, 80, 20, 99), plan);
  const widths = days.map((day) => (day.high - day.low) / day.atr).sort((left, right) => left - right);
  const narrow = new Set(days.filter((day) => (day.high - day.low) / day.atr <= widths[Math.floor(widths.length / 3)]).map((day) => day.day));
  const share = plan.filter((item) => narrow.has(item.day)).length / plan.length;
  assert.ok(Math.abs(share - narrow.size / days.length) < 0.06, `dull days keep their share: ${share}`);
});

test('outcomes are the close from the decision in daily ATR, scored by Brier against the base rates', () => {
  const { tape, outcomes } = market(120, HOUR, 1.08, 5);
  const days = studyDays(tape, outcomes, Infinity);
  for (const day of days.slice(0, 20)) {
    const { outcome, move } = screenResult(outcomes, day, 'londonOpen');
    const expected = (day.close - tape.close[decisionBar(day, 'londonOpen')!]) / day.atr;
    assert.ok(Math.abs(move - expected) < 1e-9);
    assert.equal(outcome, move > 0.25 ? 'up' : move < -0.25 ? 'down' : 'flat');
  }
  const rates = baseRates(outcomes, days);
  assert.ok(Math.abs(rates.londonOpen.up + rates.londonOpen.flat + rates.londonOpen.down - 1) < 1e-9);
  assert.equal(brier({ up: 1, flat: 0, down: 0 }, 'up'), 0);
  assert.equal(brier({ up: 1, flat: 0, down: 0 }, 'down'), 2);
  assert.ok(Math.abs(brier({ up: 1 / 3, flat: 1 / 3, down: 1 / 3 }, 'flat') - 2 / 3) < 1e-12);
});

function view(isNamed: boolean): ScreenView {
  const base = market(70, 900, 1.08, 3, 4);
  const peer = market(70, 900, 1.27, 8);
  const day = studyDays(base.tape, base.outcomes, Infinity).at(-5)!;
  return { title: 'Study day', base: { tape: base.tape, symbol: 'EURUSD', digits: 5 }, outcomes: base.outcomes, peers: [{ tape: peer.tape, symbol: 'GBPUSD', digits: 5, correlation: 0.81 }], day, isNamed, number: 7, total: 80 };
}

test('a blind day shows no symbol, date or real price; a named day shows all three', () => {
  const blind = view(false);
  // `results` carries raw moves for the tool to score and is never shown.
  const steps = (['londonOpen', 'newYorkOpen', 'close'] as const).map((step) => JSON.stringify({ ...screenStep(blind, step), results: undefined }));
  for (const text of steps) {
    assert.doesNotMatch(text, /EURUSD|GBPUSD/);
    assert.doesNotMatch(text, /20\d\d-\d\d/);
    assert.doesNotMatch(text, /\b1\.[0-9]{3}/, 'no real EURUSD or GBPUSD price');
  }
  assert.match(steps[0], /Pair A on a \w+day/);
  assert.match(steps[0], /Peer 1/);
  assert.match(steps[0], /usually moves with Pair A, closely \(daily correlation \+0\.81\)/);
  assert.match(steps[0], /Opened 100 at D-1 \w{3} 17:00/);
  const named = JSON.stringify(screenStep(view(true), 'londonOpen'));
  assert.match(named, /named: EURUSD on \w+day 2026-/);
  assert.match(named, /GBPUSD/);
  assert.match(named, /\b1\.0[0-9]{3}/);
});

test('round numbers come from the real price, and the reveal names what London took', () => {
  const blind = view(false);
  const first = screenStep(blind, 'londonOpen') as { readings: Record<string, { levels: string[] }> };
  const rounds = first.readings.H1.levels.filter((level) => level.includes('round number')).map((level) => Number.parseFloat(level));
  assert.ok(rounds.length > 0);
  for (const rebased of rounds) {
    const real = (rebased * blind.day.open) / 100;
    const step = 10 ** Math.floor(Math.log10(real / 100));
    assert.ok(Math.abs(real / (step / 2) - Math.round(real / (step / 2))) < 0.02, `${real} sits on a round level`);
  }
  const second = screenStep(blind, 'newYorkOpen') as { london: string[] };
  assert.match(second.london.join(' '), /Took the Asia high \(\d+\.\d+\) at 04:/);
  const last = screenStep(blind, 'close') as { results: Record<string, { outcome: string }>; outcomes: string[] };
  assert.deepEqual(Object.keys(last.results), ['londonOpen', 'newYorkOpen']);
  assert.match(last.outcomes[0], /^From the London open the day closed [+-]\d\.\d\d daily ATR: (up|flat|down)/);
});
