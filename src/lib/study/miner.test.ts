import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TestLedger } from './ledger';
import { knownScope, outcomeScope, type MeasureRequest } from './measure';
import { candidates, mine, minerFeatures } from './miner';
import { withShapes } from './shapes';
import { buildTape, tapeOutcomes } from './tape';
import { namedStructure, withStructure } from './structure-tape';

const HOUR = 3600;
const DAY = 86400;

// Eighty weekdays of H1 bars from November 2025 (New York winter time throughout). London dips under the
// Asian low at 09:00 UTC every day. When the Asian session was wide (every third day) the day ends below
// the dip; otherwise it ends back up. With `random`, a random walk instead.
function market(random?: () => number) {
  const rows: number[] = [];
  let dayIndex = 0;
  let price = 1;
  for (let start = Date.UTC(2025, 10, 2, 22) / 1000; dayIndex < 80; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const isWide = dayIndex % 3 === 0;
    for (let hour = 0; hour < 24; hour++) {
      const time = start + hour * HOUR;
      const utcHour = new Date(time * 1000).getUTCHours();
      if (random) {
        const open = price;
        price += (random() - 0.5) * 0.002;
        rows.push(time, open, Math.max(open, price) + 0.0005, Math.min(open, price) - 0.0005, price, 10);
        continue;
      }
      const asiaSwing = isWide && hour === 3 ? 0.004 : 0;
      const level = utcHour >= 15 && utcHour < 22 ? (isWide ? 0.985 : 1.002) : 1;
      rows.push(time, level, level + 0.001 + asiaSwing, utcHour === 9 ? 0.99 : level - 0.001, level, 10);
    }
    dayIndex++;
  }
  const tape = buildTape(Float64Array.from(rows), HOUR, (time) => time);
  const outcomes = tapeOutcomes(tape);
  const sources = minerFeatures({ peers: [], currencies: [] });
  const keys = namedStructure([...sources.numeric, ...sources.categorical]);
  const scope = (isOutcome: boolean) => withShapes(tape, withStructure(tape, isOutcome ? outcomeScope(tape, outcomes) : knownScope(tape), keys), isOutcome);
  return { tape, scopes: { known: scope(false), outcome: scope(true) } };
}

const request: MeasureRequest = { when: 'phase == london and low < asia.low', then: 'final.close < asia.low', side: null, stop: null, target: null, cost: 0, holdDays: 0 };

function judged(effects: ReturnType<typeof mine>['effects']) {
  const ledger = new TestLedger();
  effects.forEach((effect) => ledger.record('m', effect.modifier, { then: effect.p, trade: null }));
  return effects.map((effect) => ({ ...effect, q: ledger.standing('m', effect.modifier).thenQ ?? 1 }));
}

test('candidates split numeric features at their quartiles and categorical ones by value', () => {
  const { tape, scopes } = market();
  const splits = candidates(tape, request, scopes, { peers: [], currencies: [] });
  assert.ok(splits.some((split) => split.startsWith('(asia.high - asia.low) / dayAtr > ')));
  assert.ok(splits.some((split) => /^weekday == [1-5]$/.test(split)));
  assert.ok(splits.length > 30);
});

test('a planted feature is mined and survives the whole search', () => {
  const { tape, scopes } = market();
  const study = mine(tape, request, scopes, { peers: [], currencies: [] });
  const effects = judged(study.effects);
  const asian = effects.filter((effect) => effect.modifier.startsWith('(asia.high - asia.low) / dayAtr > ') && !effect.modifier.includes(' and '));
  assert.ok(asian.some((effect) => effect.q <= 0.1 && effect.difference > 0.5), `best Asian split: ${JSON.stringify(asian.map((effect) => [effect.modifier, effect.p, effect.q]))}`);
  assert.ok(study.effects.some((effect) => effect.modifier.includes(' and ')), 'the strongest are paired');
});

test('on a random walk the search finds next to nothing', () => {
  let seed = 41;
  const { tape, scopes } = market(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const effects = judged(mine(tape, { ...request, then: 'closeChange' }, scopes, { peers: [], currencies: [] }).effects);
  const discoveries = effects.filter((effect) => effect.q <= 0.1);
  assert.ok(effects.length > 30);
  assert.ok(discoveries.length <= 2, `discoveries on noise: ${discoveries.map((effect) => effect.modifier).join('; ')}`);
});
