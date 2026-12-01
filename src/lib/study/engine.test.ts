import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readServerClock } from '../server-clock';
import { StudyClient, type StudyTransport } from './client';
import type { SeriesRef } from './engine';
import { serveStudy, type StudyReply } from './study.worker';

const HOUR = 3600;
const DAY = 86400;

// Forty weekdays of H1 bars from November 2025 on a broker clock of UTC+2 (New York + 7 in winter).
// London dips under the Asian low at 09:00 UTC on even days; the second market dips on days that are
// multiples of four.
function rows(dips: (day: number) => boolean): Float64Array {
  const values: number[] = [];
  let dayIndex = 0;
  for (let start = Date.UTC(2025, 10, 2, 22) / 1000; dayIndex < 40; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (let hour = 0; hour < 24; hour++) {
      const time = start + hour * HOUR;
      const isDip = new Date(time * 1000).getUTCHours() === 9 && dips(dayIndex);
      values.push(time + 2 * HOUR, 1, 1.001, isDip ? 0.99 : 0.999, 1, 10);
    }
    dayIndex++;
  }
  return Float64Array.from(values);
}

const ref = (symbol: string, version = 1): SeriesRef => ({ key: `Demo|${symbol}|H1|${version}`, symbol, period: HOUR, timeframe: 'H1' });

// The worker's handler and the client wired directly, with a log of what was asked for.
function wired(source: Record<string, Float64Array>) {
  const asked: string[][] = [];
  let reply: (message: StudyReply) => void = () => undefined;
  const handle = serveStudy((message) => {
    if (message.kind === 'need') asked.push([...message.keys]);
    queueMicrotask(() => reply(message));
  });
  const transport: StudyTransport = {
    post: (request) => queueMicrotask(() => handle(request)),
    listen: (listener) => { reply = listener; },
  };
  const client = new StudyClient(transport, async (series) => Float64Array.from(source[series.symbol] ?? (() => { throw new Error(`no bars for ${series.symbol}`); })()));
  const times = Array.from({ length: source.EURUSD.length / 6 }, (_, index) => source.EURUSD[index * 6] * 1000);
  return { client, asked, clock: readServerClock(times, 2 * HOUR * 1000) };
}

const request = (when: string, then: string | null = null) => ({ when, then, side: null, stop: null, target: null, cost: 0, holdDays: 0 });

test('the worker asks once for the bars it lacks and keeps the tape for the next question', async () => {
  const { client, asked, clock } = wired({ EURUSD: rows((day) => day % 2 === 0) });
  const first = await client.run({ kind: 'profile', base: ref('EURUSD') }, clock);
  assert.equal(typeof first.profile, 'string');
  assert.deepEqual(asked, [['Demo|EURUSD|H1|1']]);
  await client.run({ kind: 'shapes', base: ref('EURUSD') }, clock).catch(() => undefined);
  assert.equal(asked.length, 1, 'the second question used the kept tape');
  await client.run({ kind: 'profile', base: ref('EURUSD', 2) }, clock);
  assert.deepEqual(asked.at(-1), ['Demo|EURUSD|H1|2'], 'a new version of the series is fetched again');
});

test('a measurement naming another market loads both and logs the test', async () => {
  const { client, asked, clock } = wired({ EURUSD: rows((day) => day % 2 === 0), GBPUSD: rows((day) => day % 4 === 0) });
  const job = (when: string) => ({ kind: 'measure' as const, base: ref('EURUSD'), market: 'Demo|EURUSD', question: when, request: request(when, 'final.close < asia.low'), peers: [ref('GBPUSD')], pairs: [] });
  const swept = await client.run(job('phase == london and low < asia.low'), clock);
  const divergent = await client.run(job('phase == london and low < asia.low and GBPUSD.day.low >= GBPUSD.asia.low'), clock);
  assert.deepEqual(asked, [['Demo|EURUSD|H1|1', 'Demo|GBPUSD|H1|1']]);
  assert.ok((swept.events as number) > (divergent.events as number) && (divergent.events as number) > 0);
  assert.match(divergent.result as string, /Tests on this market so far: 2, over 2 conditions/);
});

test('a refusal comes back as expected, a missing market as a fault, and the worker carries on', async () => {
  const { client, clock } = wired({ EURUSD: rows((day) => day % 2 === 0) });
  await assert.rejects(client.run({ kind: 'measure', base: ref('EURUSD'), market: 'm', question: 'q', request: request('close - open'), peers: [], pairs: [] }, clock), (error: Error & { isExpected?: boolean }) => error.isExpected === true && /true or false/.test(error.message));
  await assert.rejects(client.run({ kind: 'measure', base: ref('EURUSD'), market: 'm', question: 'q', request: request('GBPUSD.low > 1'), peers: [ref('GBPUSD')], pairs: [] }, clock), /no bars for GBPUSD/);
  const after = await client.run({ kind: 'profile', base: ref('EURUSD') }, clock);
  assert.equal(typeof after.days, 'number');
});

test('the engine reports the tests each job records and starts from a saved ledger', async () => {
  const { client, clock } = wired({ EURUSD: rows((day) => day % 2 === 0) });
  client.load([{ market: 'Demo|EURUSD', question: 'earlier', then: 0.9, trade: null }]);
  const result = await client.run({ kind: 'measure', base: ref('EURUSD'), market: 'Demo|EURUSD', question: 'now', request: request('phase == london and low < asia.low', 'final.close < asia.low'), peers: [], pairs: [] }, clock);
  assert.deepEqual((result.recorded as { question: string }[]).map((entry) => entry.question), ['now']);
  assert.match(result.result as string, /Tests on this market so far: 2, over 2 conditions/, 'the saved test counts');
  const evidence = result.evidence as { metric: string; q: number | null; tests: number };
  assert.equal(evidence.metric, 'rate');
  assert.equal(evidence.tests, 2);
});


// Weekdays of H1 bars as random walks on the same broker clock: the second follows the first with
// some noise of its own, the third walks alone.
function walks(days: number): Record<string, Float64Array> {
  const series: Record<string, number[]> = { EURUSD: [], GBPUSD: [], USDJPY: [] };
  const prices = { EURUSD: 1.08, GBPUSD: 1.27, USDJPY: 150 };
  let state = 17;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647 - 0.5;
  let dayIndex = 0;
  for (let start = Date.UTC(2025, 0, 5, 22) / 1000; dayIndex < days; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (let hour = 0; hour < 24; hour++) {
      const shared = random();
      const moves = { EURUSD: shared, GBPUSD: shared + random() * 0.3, USDJPY: random() };
      for (const symbol of ['EURUSD', 'GBPUSD', 'USDJPY'] as const) {
        const open = prices[symbol];
        prices[symbol] = open * (1 + moves[symbol] * 0.002);
        series[symbol].push(start + hour * HOUR + 2 * HOUR, open, Math.max(open, prices[symbol]) * 1.0002, Math.min(open, prices[symbol]) * 0.9998, prices[symbol], 10);
      }
    }
    dayIndex++;
  }
  return Object.fromEntries(Object.entries(series).map(([symbol, values]) => [symbol, Float64Array.from(values)]));
}

test('screen time locks the exam window, draws its days and serves one with the closest market beside it', async () => {
  const { client, clock } = wired(walks(300));
  const plan = await client.run({ kind: 'screenPlan', base: ref('EURUSD'), others: [ref('USDJPY'), ref('GBPUSD')], examFrom: 20300, days: 30, named: 6, seed: 5 }, clock);
  const days = plan.plan as { day: number; isNamed: boolean }[];
  assert.equal(days.length, 30);
  assert.equal(days.filter((day) => day.isNamed).length, 6);
  assert.ok(days.every((day) => day.day < (plan.examFrom as number)));
  const peers = plan.peers as { symbol: string; correlation: number }[];
  assert.deepEqual(peers.map((peer) => peer.symbol), ['GBPUSD', 'USDJPY']);
  assert.ok(peers[0].correlation > 0.8, `${peers[0].correlation}`);
  const day = await client.run({ kind: 'screenDay', base: ref('EURUSD'), digits: 5, peers: [{ ...ref('GBPUSD'), digits: 5, correlation: peers[0].correlation }], day: days[0].day, step: 'londonOpen', isNamed: false, number: 1, total: 30 }, clock);
  assert.match(day.headline as string, /^Study day 1 of 30, blind: Pair A/);
  assert.equal((day.peers as { name: string }[])[0].name, 'Peer 1');
  assert.deepEqual(Object.keys(day.readings as object), ['D1', 'H4', 'H1']);
});

// Weekdays of H1 bars on the engine tests' broker clock. London dips under the Asian low on even days,
// and those days close below it while the others close above; from `flipAt` on, the other way round.
function planted(days: number, flipAt: number): Float64Array {
  const values: number[] = [];
  let dayIndex = 0;
  for (let start = Date.UTC(2025, 10, 2, 22) / 1000; dayIndex < days; start += DAY) {
    const weekday = new Date((start + 2 * HOUR) * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const isEvent = dayIndex % 2 === 0;
    const closesLow = isEvent === dayIndex < flipAt;
    for (let hour = 0; hour < 24; hour++) {
      const time = start + hour * HOUR;
      const utcHour = new Date(time * 1000).getUTCHours();
      const level = utcHour >= 15 && utcHour < 22 ? (closesLow ? 0.995 : 1.002) : 1;
      values.push(time + 2 * HOUR, level, level + 0.0005, utcHour === 9 && isEvent ? 0.99 : level - 0.0005, level, 10);
    }
    dayIndex++;
  }
  return Float64Array.from(values);
}

test('a locked series stops where its exam window starts', async () => {
  const { client, clock } = wired({ EURUSD: rows((day) => day % 2 === 0) });
  const full = await client.run({ kind: 'profile', base: ref('EURUSD') }, clock);
  const cut = Date.UTC(2025, 11, 10) / 86_400_000;
  const locked = await client.run({ kind: 'profile', base: { ...ref('EURUSD'), key: 'Demo|EURUSD|H1|1|before', until: cut } }, clock);
  assert.ok((locked.days as number) < (full.days as number), `${locked.days} against ${full.days}`);
  assert.match(locked.profile as string, /to 2025-12-09/);
});

test('the exam measures each setup on the months the study never read, and trades the mechanical book', async () => {
  const setups = [
    { name: 'Sweep continues', request: { when: 'phase == london and low < asia.low', then: 'final.close < asia.low', side: null, stop: null, target: null, cost: 0, holdDays: 0 }, isTraded: false },
    { name: 'Short the sweep', request: { when: 'phase == london and low < asia.low', then: null, side: 'short' as const, stop: 'asia.high + 0.003', target: null, cost: 0, holdDays: 0 }, isTraded: true },
  ];
  const examFrom = Date.UTC(2026, 0, 26) / 86_400_000;
  const holding = wired({ EURUSD: planted(120, 1000) });
  const held = await holding.client.run({ kind: 'exam', base: ref('EURUSD'), peers: [], pairs: [], examFrom, setups }, holding.clock);
  const results = held.setups as { name: string; verdict: string; study: { value: number }; exam: { value: number; events: number } }[];
  assert.deepEqual(results.map((result) => [result.name, result.verdict]), [['Sweep continues', 'held'], ['Short the sweep', 'held']]);
  assert.equal(results[0].study.value, 1);
  const book = held.portfolio as { setups: number; trades: number; totalR: number };
  assert.equal(book.setups, 1);
  assert.equal(book.trades, results[1].exam.events);
  assert.ok(book.totalR > 0);
  const flipping = wired({ EURUSD: planted(120, 58) });
  const flipped = await flipping.client.run({ kind: 'exam', base: ref('EURUSD'), peers: [], pairs: [], examFrom, setups }, flipping.clock);
  assert.deepEqual((flipped.setups as { verdict: string }[]).map((result) => result.verdict), ['failed', 'failed']);
  assert.ok((flipped.portfolio as { totalR: number }).totalR < 0);
});

test('an exam day shows the book as it stands at each decision and scores the trades after it', async () => {
  const { client, clock } = wired({ EURUSD: planted(120, 1000) });
  const examFrom = Date.UTC(2026, 0, 26) / 86_400_000;
  const plan = await client.run({ kind: 'examPlan', base: ref('EURUSD'), others: [], examFrom }, clock);
  const days = plan.plan as number[];
  assert.ok(days.length > 40 && days.every((day) => day >= examFrom));
  const rates = (plan.baseRates as Record<string, Record<string, number>>).londonOpen;
  assert.ok(Math.abs(rates.up + rates.flat + rates.down - 1) < 1e-9);
  const setups = [{ name: 'Short the sweep', description: 'd', request: { when: 'phase == london and low < asia.low', then: null, side: 'short' as const, stop: 'asia.high + 0.003', target: null, cost: 0, holdDays: 0 }, evidence: 'e', modifiers: ['weekday == 1'], isMechanical: true, since: 0 }];
  const job = (day: number, step: 'londonOpen' | 'newYorkOpen' | 'close', orders = {}) => client.run({ kind: 'examDay', base: ref('EURUSD'), digits: 5, peers: [], named: [], pairs: [], examFrom, day, step, number: 1, total: days.length, setups, orders, orderCost: 0 }, clock);
  const closes = await Promise.all(days.slice(0, 2).map((day) => job(day, 'close', { londonOpen: { side: 'long', stop: 99.9, target: null } })));
  const index = closes.findIndex((close) => (close.bookTrades as unknown[]).length === 1);
  const day = days[index];
  const london = await job(day, 'londonOpen');
  assert.match(london.headline as string, /^Exam day 1 of \d+, blind: Pair A/);
  assert.equal(london.price, 100);
  const shown = (london.bookNow as { today: string; mechanical?: string; modifiers: string[] }[])[0];
  assert.equal(shown.today, 'not armed yet');
  assert.match(shown.mechanical!, /traded if it arms after this decision/);
  assert.match(shown.modifiers[0], /^weekday == 1: (holds|does not hold) now$/);
  const newYork = await job(day, 'newYorkOpen');
  assert.match((newYork.bookNow as { today: string }[])[0].today, /^armed at D \w{3} 04:00$/);
  const trade = (closes[index].bookTrades as { setup: string; decision: string; r: number }[])[0];
  assert.deepEqual([trade.setup, trade.decision], ['Short the sweep', 'londonOpen']);
  assert.ok(trade.r > 1, `the day closed low: ${trade.r}`);
  const offBook = (closes[index].offBook as Record<string, number>).londonOpen;
  assert.ok(Math.abs(offBook + 1) < 0.05, `a long stopped by the dip loses about 1R: ${offBook}`);
});

test('the book now reads today up to the last bar, armed or not, with a trade\'s levels', async () => {
  const setups = [
    { name: 'Short the sweep', description: 'd', request: { when: 'phase == london and low < asia.low', then: null, side: 'short' as const, stop: 'asia.high + 0.003', target: '2R', cost: 0, holdDays: 0 }, evidence: 'e', modifiers: ['weekday >= 1'], isMechanical: true, since: 0 },
    { name: 'Sweep continues', description: 'd', request: { when: 'phase == london and low < asia.low', then: 'final.close < asia.low', side: null, stop: null, target: null, cost: 0, holdDays: 0 }, evidence: 'e', modifiers: [], isMechanical: false, since: 0 },
  ];
  const full = planted(31, 1000);
  const { client, clock } = wired({ EURUSD: full });
  const armed = await client.run({ kind: 'bookNow', base: ref('EURUSD'), digits: 5, named: [], pairs: [], examFrom: null, setups, withRecord: false }, clock);
  const [trade, rate] = armed.setups as { isArmed: boolean; today: string; levels?: string; modifiers?: string[] }[];
  assert.ok(trade.isArmed && rate.isArmed);
  assert.match(trade.today, /^armed at 20\d\d-\d\d-\d\d \w{3} 04:00$/);
  assert.equal(trade.levels, 'entry 1.00000, stop 1.00350, target 0.99300');
  assert.deepEqual(trade.modifiers, ['weekday >= 1: holds now']);
  assert.equal(rate.levels, undefined, 'a setup without a trade has no levels');
  assert.equal(armed.phase, 'New York');
  assert.match((armed.today as string[])[0], /^Opened 1 at 20\d\d-\d\d-\d\d \w{3} 17:00; now 0.995/);
  const bars = full.length / 6;
  const cut = Array.from({ length: bars }, (_, index) => index).find((index) => index >= bars - 24 && new Date((full[index * 6] - 2 * HOUR) * 1000).getUTCHours() === 9)!;
  const early = wired({ EURUSD: full.slice(0, cut * 6) });
  const morning = await early.client.run({ kind: 'bookNow', base: ref('EURUSD', 2), digits: 5, named: [], pairs: [], examFrom: null, setups, withRecord: false }, early.clock);
  assert.equal((morning.setups as { today: string }[])[0].today, 'not armed yet', 'the day so far, before London dipped');
  assert.equal(morning.phase, 'London');
});

test('a setup\'s live record since it was written holds up, or drifts when its edge goes', async () => {
  const day = (date: number) => Math.floor(date / 86_400_000);
  const setups = [{ name: 'Sweep continues', description: 'd', request: { when: 'phase == london and low < asia.low', then: 'final.close < asia.low', side: null, stop: null, target: null, cost: 0, holdDays: 0 }, evidence: 'e', modifiers: [], isMechanical: false, since: day(Date.UTC(2026, 1, 2)) }];
  const read = async (flipAt: number) => {
    const { client, clock } = wired({ EURUSD: planted(120, flipAt) });
    const now = await client.run({ kind: 'bookNow', base: ref('EURUSD'), digits: 5, named: [], pairs: [], examFrom: day(Date.UTC(2026, 0, 5)), setups, withRecord: true }, clock);
    return (now.setups as { live: { state: string; events: number; value: number; expected: number; reference: number; statistic: number } }[])[0].live;
  };
  const holding = await read(1000);
  assert.equal(holding.state, 'steady');
  assert.ok(holding.events >= 20, `${holding.events} live events`);
  assert.deepEqual([holding.value, holding.expected], [1, 1]);
  assert.ok(Math.abs(holding.reference - 0.5) < 0.1);
  const drifting = await read(64);
  assert.equal(drifting.state, 'drifting');
  assert.equal(drifting.value, 0, 'since it was written, the sweep never continued');
  assert.ok(drifting.statistic >= 3);
});
