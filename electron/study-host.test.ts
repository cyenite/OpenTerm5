import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { AgentToolCall } from '../shared/agent';
import { examToolNames } from '../shared/agent';
import type { ExamLog, ScreenLog, StudyRun } from '../shared/study';
import type { ChatMessage, ChatResult } from './agent-chat';
import { StudyHost } from './study-host';

interface Options {
  // The model never writes the tell, so a study day stays open.
  readonly isStubborn?: boolean;
  // Each turn waits for this before answering.
  readonly gate?: () => Promise<void>;
  readonly isWindowReady?: () => boolean;
  // A CLI agent, which runs its own loop and reaches the tools over MCP.
  readonly isCli?: boolean;
  readonly hasBook?: boolean;
}

// A scripted model and fake study tools: a prompt asking for a study day is answered with a tell,
// which finishes a day of that market's screen time; anything else with a short answer. Every model
// call costs a cent.
async function harness(options: Options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'study-host-'));
  const finished: Record<string, number> = {};
  const examined: Record<string, number> = {};
  const toolSets: (readonly string[])[] = [];
  const prompts: string[] = [];
  const counts = { sessions: 0, disposed: 0 };
  const sent: StudyRun[] = [];
  const usage = { inputTokens: 100, outputTokens: 10, cost: 0.01 };
  const reply = (text: string, onText: (delta: string) => void): ChatResult => {
    onText(text);
    return { text, usage, toolCalls: [], finishReason: 'stop' };
  };
  const chat = async (messages: readonly ChatMessage[], signal: AbortSignal, onText: (delta: string) => void): Promise<ChatResult> => {
    if (options.gate) await Promise.race([options.gate(), new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))]);
    const last = messages[messages.length - 1];
    if (last.role === 'tool') return reply('### **Tell:** London took the `Asian high`.', onText);
    const prompt = typeof last.content === 'string' ? last.content : '';
    prompts.push(prompt);
    const symbol = /on (\w+) M5/.exec(prompt)?.[1];
    if (symbol && /study one day|still open/.test(prompt) && !options.isStubborn) {
      const name = prompt.startsWith('Exam') || prompt.includes('exam day') ? 'exam_reveal' : 'study_note';
      return { text: '', usage, finishReason: 'tool_calls', toolCalls: [{ id: `call-${prompts.length}`, type: 'function', function: { name, arguments: JSON.stringify({ symbol, timeframe: 'M5', kind: 'tell', text: 't' }) } }] };
    }
    if (symbol && /decide one exam day/.test(prompt)) {
      return { text: '', usage, finishReason: 'tool_calls', toolCalls: [{ id: `call-${prompts.length}`, type: 'function', function: { name: 'exam_reveal', arguments: JSON.stringify({ symbol, timeframe: 'M5' }) } }] };
    }
    return reply('Done.', onText);
  };
  const callTool = async (call: AgentToolCall) => {
    const symbol = String(call.args.symbol);
    const count = call.name === 'exam_reveal' ? examined : finished;
    count[symbol] = (count[symbol] ?? 0) + 1;
    return { recorded: 'Tell kept.' };
  };
  const screen = async (symbol: string): Promise<ScreenLog | null> => (finished[symbol] === undefined ? null : { plan: Array.from({ length: 80 }, () => ({ day: 1, isNamed: false })), days: Array.from({ length: finished[symbol] }, () => ({ endedAt: 1 })) } as unknown as ScreenLog);
  const open = () => new StudyHost({
    dir,
    server: async () => 'Demo-Server',
    driver: async (track: (call: AgentToolCall, run: () => Promise<unknown>) => Promise<unknown>, tools: readonly string[]) => {
      counts.sessions++;
      toolSets.push(tools);
      const run = async (prompt: string, _signal: AbortSignal, onText: (delta: string) => void) => {
        prompts.push(prompt);
        const symbol = /on (\w+) M5/.exec(prompt)?.[1];
        if (symbol && /study one day/.test(prompt)) {
          const call = { name: 'study_note', args: { symbol, kind: 'tell', text: 't' } } as const;
          await track(call, () => callTool(call));
        }
        onText('Done.');
        return usage;
      };
      const driver = options.isCli ? { kind: 'cli' as const, run } : { kind: 'chat' as const, chat };
      return { driver, label: 'Fake model', dispose: () => { counts.disposed++; } };
    },
    callTool,
    archived: async () => ['EURUSD', 'GBPUSD'],
    screen,
    examLog: async (symbol: string) => (examined[symbol] === undefined ? null : { plan: Array.from({ length: 120 }, () => 1), days: Array.from({ length: examined[symbol] }, () => ({ endedAt: 1 })) } as unknown as ExamLog),
    hasBook: async () => options.hasBook ?? false,
    isWindowReady: options.isWindowReady ?? (() => true),
    send: (run) => sent.push(run),
    journal: () => undefined,
  });
  return { dir, finished, examined, toolSets, prompts, counts, sent, open, cleanup: () => fs.rm(dir, { recursive: true, force: true }) };
}

const start = { symbols: ['EURUSD', 'GBPUSD'], timeframe: 'M5', days: 12, budget: null };

test('a run takes each market through its stages, a day a turn, with a fresh session every ten days', async () => {
  const test = await harness();
  try {
    const host = test.open();
    await host.handle('study.start', start);
    await host.idle();
    const run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'finished');
    assert.deepEqual(run.markets.map((market) => [market.symbol, market.stage, market.studied]), [['EURUSD', null, 12], ['GBPUSD', null, 12]]);
    const kinds = test.prompts.map((prompt) => (prompt.startsWith('Study ') ? 'profile' : prompt.startsWith('Screen time on') && prompt.includes('study one day') ? 'day' : prompt.includes('Read every tell') ? 'measure' : prompt.startsWith('Write ') ? 'book' : prompt));
    assert.deepEqual(kinds.slice(0, 15), ['profile', ...Array(12).fill('day'), 'measure', 'book']);
    assert.equal(test.counts.sessions, 8, 'per market: profile, days 1 to 10, days 11 and 12, then measuring and the book together');
    assert.equal(test.counts.disposed, 8);
    assert.ok(Math.abs(run.usage.cost! - 0.54) < 1e-9, `27 model calls a market: ${run.usage.cost}`);
    assert.equal(run.agent, 'Fake model');
    assert.ok(run.log.some((line) => line.market === 'EURUSD M5' && line.text === 'Tell: London took the Asian high.'));
  } finally {
    await test.cleanup();
  }
});

test('the budget pauses the run after the turn that spends it, and a higher budget carries on', async () => {
  const test = await harness();
  try {
    const host = test.open();
    await host.handle('study.start', { ...start, symbols: ['EURUSD'], budget: 0.05 });
    await host.idle();
    let run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'paused');
    assert.match(run.note!, /\$0\.05 of the \$0\.05 budget is spent/);
    assert.equal(run.markets[0].studied, 2, 'the character notes and two days cost five calls');
    await host.handle('study.resume', { budget: 1 });
    await host.idle();
    run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'finished');
    assert.equal(run.budget, 1);
  } finally {
    await test.cleanup();
  }
});

test('a run that was going when the app closed comes back paused, and resumes where it stood', async () => {
  const test = await harness();
  try {
    const saved: StudyRun = { id: 'r', server: 'Demo-Server', markets: [{ symbol: 'EURUSD', timeframe: 'M5', stage: 'screenTime', studied: 3, examined: 0 }], days: 5, examDays: 0, budget: null, state: 'running', note: null, agent: 'Fake model', usage: { inputTokens: 0, outputTokens: 0, cost: 0.2 }, current: 'Studying a day', log: [], startedAt: 1, updatedAt: 1 };
    await fs.mkdir(path.join(test.dir, 'Demo-Server'), { recursive: true });
    await fs.writeFile(path.join(test.dir, 'Demo-Server', 'run.json'), JSON.stringify(saved));
    test.finished.EURUSD = 3;
    const host = test.open();
    const restored = (await host.handle('study.run', {}))!;
    assert.equal(restored.state, 'paused');
    assert.match(restored.note!, /app closed while this run was going/);
    assert.equal(test.prompts.length, 0, 'nothing runs until it is resumed');
    await host.handle('study.resume', {});
    await host.idle();
    const run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'finished');
    assert.equal(test.finished.EURUSD, 5);
    assert.equal(test.prompts[0].includes('study one day'), true, 'it carried on with screen time, not from the start');
    assert.ok(Math.abs(run.usage.cost! - 0.26) < 1e-9, 'two days, the tells and the book on top of the saved 0.20');
  } finally {
    await test.cleanup();
  }
});

test('pause stops the agent mid-turn, and a day left open twice stops the run', async () => {
  let release: () => void = () => undefined;
  const waiting = harness({ gate: () => new Promise((resolve) => { release = resolve; }) });
  const test = await waiting;
  try {
    const host = test.open();
    await host.handle('study.start', { ...start, symbols: ['EURUSD'] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await host.handle('study.pause', {});
    await host.idle();
    const run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'paused');
    assert.equal(run.markets[0].stage, 'profile', 'the stopped turn does not count as done');
    release();
  } finally {
    await test.cleanup();
  }
  const stubborn = await harness({ isStubborn: true });
  try {
    const host = stubborn.open();
    await host.handle('study.start', { ...start, symbols: ['EURUSD'] });
    await host.idle();
    const run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'failed');
    assert.match(run.note!, /left study day 1 unfinished twice/);
  } finally {
    await stubborn.cleanup();
  }
});

test('a run starts only on archived markets, one at a time, and waits for the window', async () => {
  const test = await harness({ isWindowReady: () => false });
  try {
    const host = test.open();
    await assert.rejects(host.handle('study.start', { ...start, symbols: ['EURUSD', 'XAUUSD'] }), /XAUUSD is not in the bar archive at M5/);
    await assert.rejects(host.handle('study.start', { ...start, days: 0 }), /whole number from 1 to 80/);
    await host.handle('study.start', start);
    await host.idle();
    const run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'paused');
    assert.match(run.note!, /window is not ready/);
    await assert.rejects(host.handle('study.start', start), /Resume or cancel the stopped run first/);
    await host.handle('study.cancel', {});
    assert.equal((await host.handle('study.run', {}))!.state, 'cancelled');
  } finally {
    await test.cleanup();
  }
});

test('a CLI agent, which resends its whole context, gets a fresh session every study day', async () => {
  const test = await harness({ isCli: true });
  try {
    const host = test.open();
    await host.handle('study.start', { ...start, symbols: ['EURUSD'], days: 3 });
    await host.idle();
    const run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'finished');
    assert.equal(test.finished.EURUSD, 3);
    assert.equal(test.counts.sessions, 5, 'the character, a session for each of three days, then measuring and the book');
    assert.ok(run.log.some((line) => line.text === 'Wrote the day\'s tell'), 'tool calls over MCP show in the log');
  } finally {
    await test.cleanup();
  }
});

test('the exam stage decides the exam days asked for, with the exam tools only, and needs a book', async () => {
  const test = await harness({ hasBook: true });
  try {
    const host = test.open();
    await host.handle('study.start', { ...start, symbols: ['EURUSD'], days: 1, examDays: 2 });
    await host.idle();
    const run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'finished');
    assert.deepEqual([run.markets[0].studied, run.markets[0].examined], [1, 2]);
    assert.equal(test.prompts.filter((prompt) => prompt.includes('decide one exam day')).length, 2);
    assert.deepEqual(test.toolSets.at(-1), examToolNames, 'nothing in an exam session can change the book');
    assert.ok(!test.toolSets.at(-1)!.includes('book_setup'));
  } finally {
    await test.cleanup();
  }
  const bookless = await harness({ hasBook: false });
  try {
    const host = bookless.open();
    await host.handle('study.start', { ...start, symbols: ['EURUSD'], days: 1, examDays: 2 });
    await host.idle();
    const run = (await host.handle('study.run', {}))!;
    assert.equal(run.state, 'finished');
    assert.equal(run.markets[0].examined, 0);
    assert.ok(run.log.some((line) => line.text === 'No book to examine, so the exam was left out.'));
  } finally {
    await bookless.cleanup();
  }
});
