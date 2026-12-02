import assert from 'node:assert/strict';
import test from 'node:test';
import type { AgentConversation, AgentReply, AgentToolCall } from '../shared/agent';
import type { ChatMessage, ChatResult } from './agent-chat';
import { AgentSession, compactHistory, drawnIds, maxToolRounds, toolSummary, trimRunHistory, type ChatTurn, type TurnDriver } from './agent-loop';

const call = (id: string, name: string, args = '{}') => ({ id, type: 'function' as const, function: { name, arguments: args } });
const answer = (text: string, toolCalls: ChatResult['toolCalls'] = [], cost: number | null = 0.001): ChatResult => ({ text, toolCalls, finishReason: toolCalls.length ? 'tool_calls' : 'stop', usage: { inputTokens: 10, outputTokens: 5, cost } });

function session(callTool: (call: AgentToolCall) => Promise<unknown> = async () => ({ ok: true })) {
  const emitted: AgentConversation[] = [];
  const calls: AgentToolCall[] = [];
  const instance = new AgentSession({ now: () => 1000, emit: (conversation) => emitted.push(conversation), callTool: (made) => { calls.push(made); return callTool(made); } });
  return { instance, emitted, calls };
}

function chatOnly(results: readonly ChatResult[], seen: ChatMessage[][] = []): TurnDriver {
  return { kind: 'chat', chat: scripted(results, seen) };
}

function scripted(results: readonly ChatResult[], seen: ChatMessage[][] = []): ChatTurn {
  let index = 0;
  return async (messages, _signal, onText) => {
    seen.push([...messages]);
    const result = results[index++];
    if (result.text) onText(result.text);
    return result;
  };
}

const reply = (conversation: AgentConversation) => conversation.messages.find((message): message is AgentReply => message.role === 'assistant')!;

test('a turn runs the tools the model asks for, then shows its answer', async () => {
  const { instance, calls } = session(async () => ({ drawn: [{ id: 'agent-1' }, { id: 'agent-2' }], chart: { symbol: 'EURUSD', timeframe: 'H4' } }));
  const seen: ChatMessage[][] = [];
  await instance.send('Mark the levels', '{"chart":"EURUSD"}', chatOnly([answer('Checking.', [call('c1', 'draw', '{"drawings":[]}')]), answer('Done: two levels.')], seen));
  const conversation = instance.view();
  assert.equal(conversation.isRunning, false);
  assert.equal(conversation.error, null);
  assert.deepEqual(calls, [{ name: 'draw', args: { drawings: [] } }]);
  const shown = reply(conversation);
  assert.equal(shown.text, 'Checking.\n\nDone: two levels.');
  assert.equal(shown.isStreaming, false);
  assert.deepEqual(shown.tools.map((tool) => [tool.state, tool.summary, tool.drawingIds]), [['done', 'Drew 2 objects', ['agent-1', 'agent-2']]]);
  assert.deepEqual(conversation.usage, { inputTokens: 20, outputTokens: 10, cost: 0.002 });
  const [first, second] = seen;
  assert.equal(first[0].role, 'system');
  assert.match((first[1] as { content: string }).content, /^Mark the levels\n\n<chart_context>\n\{"chart":"EURUSD"\}\n<\/chart_context>$/);
  assert.deepEqual(second.slice(-2).map((message) => message.role), ['assistant', 'tool']);
  assert.equal((second[second.length - 1] as { tool_call_id: string }).tool_call_id, 'c1');
});

test('unknown tools, malformed arguments and failing tools all answer the model and show as failed', async () => {
  const { instance } = session(async () => { throw new Error('No chart is open.'); });
  const seen: ChatMessage[][] = [];
  await instance.send('Go', null, chatOnly([answer('', [call('a', 'send_order'), call('b', 'get_bars', '{nope'), call('c', 'chart_state')]), answer('Sorry.')], seen));
  const tools = reply(instance.view()).tools;
  assert.deepEqual(tools.map((tool) => [tool.state, tool.error]), [['failed', 'Unknown tool.'], ['failed', 'Malformed arguments.'], ['failed', 'No chart is open.']]);
  const answers = seen[1].filter((message) => message.role === 'tool').map((message) => (message as { content: string }).content);
  assert.deepEqual(answers, ['Error: there is no tool named send_order.', 'Error: the arguments were not a valid JSON object.', 'Error: No chart is open.']);
});

test('a session limited to some tools refuses any other, even when the model calls it', async () => {
  const calls: AgentToolCall[] = [];
  const limited = new AgentSession({ tools: ['draw'], emit: () => undefined, callTool: async (made) => { calls.push(made); return { ok: true }; } });
  const seen: ChatMessage[][] = [];
  await limited.send('Draw the level', null, chatOnly([answer('', [call('c1', 'read_chart'), call('c2', 'draw')]), answer('Done.')], seen));
  assert.deepEqual(calls.map((made) => made.name), ['draw'], 'read_chart never ran');
  const answered = seen[1].filter((message) => message.role === 'tool').map((message) => message.content);
  assert.match(String(answered[0]), /there is no tool named read_chart/);
  assert.equal(reply(limited.view()).tools[0].state, 'failed');
});

test('a provider error ends the turn and is shown', async () => {
  const { instance } = session();
  await instance.send('Go', null, { kind: 'chat', chat: async () => { throw new Error('The account is out of credits.'); } });
  assert.equal(instance.view().error, 'The account is out of credits.');
  assert.equal(instance.view().isRunning, false);
});

test('stopping mid-turn answers the pending calls so the next request stays valid', async () => {
  const { instance } = session();
  let resolveTool: (value: unknown) => void = () => undefined;
  const slow = new AgentSession({ emit: () => undefined, callTool: () => new Promise((resolve) => { resolveTool = resolve; }) });
  const seen: ChatMessage[][] = [];
  const turn = slow.send('Go', null, chatOnly([answer('', [call('a', 'chart_state'), call('b', 'get_bars')]), answer('Again.')], seen));
  await new Promise((resolve) => setTimeout(resolve, 5));
  slow.stop();
  resolveTool({ chart: { symbol: 'X', timeframe: 'H1' } });
  await turn;
  const tools = reply(slow.view()).tools;
  assert.deepEqual(tools.map((tool) => tool.state), ['done', 'failed']);
  assert.equal(slow.view().error, null);
  await slow.send('Next', null, chatOnly([answer('Fine.')], seen));
  const history = seen[seen.length - 1];
  const toolIds = history.filter((message) => message.role === 'tool').map((message) => (message as { tool_call_id: string }).tool_call_id);
  assert.deepEqual(toolIds, ['a', 'b']);
  assert.equal(instance.view().messages.length, 0);
});

test('a model that keeps calling tools is stopped after the round limit', async () => {
  const { instance } = session();
  await instance.send('Go', null, { kind: 'chat', chat: async () => answer('', [call(`c${Math.random()}`, 'chart_state')]) });
  assert.match(instance.view().error ?? '', new RegExp(`after ${maxToolRounds} rounds`));
});

test('a second message waits for the first, and empty messages are refused', async () => {
  const { instance } = session();
  await assert.rejects(instance.send('   ', null, chatOnly([])), /Type a message/);
  let release: () => void = () => undefined;
  const first = instance.send('One', null, { kind: 'chat', chat: () => new Promise((resolve) => { release = () => resolve(answer('ok')); }) });
  await assert.rejects(instance.send('Two', null, chatOnly([answer('x')])), /still answering/);
  release();
  await first;
});

test('reset starts a new conversation with an empty history', async () => {
  const { instance } = session();
  await instance.send('One', null, chatOnly([answer('ok')]));
  const before = instance.view().id;
  const seen: ChatMessage[][] = [];
  instance.reset();
  assert.notEqual(instance.view().id, before);
  assert.deepEqual(instance.view().messages, []);
  await instance.send('Two', null, chatOnly([answer('ok')], seen));
  assert.deepEqual(seen[0].map((message) => message.role), ['system', 'user']);
});

test('earlier tool results are shortened, the current turn\'s are kept', () => {
  const long = 'x'.repeat(5000);
  const history: ChatMessage[] = [
    { role: 'system', content: 's' },
    { role: 'user', content: 'one' },
    { role: 'tool', tool_call_id: 'a', content: long },
    { role: 'user', content: 'two' },
    { role: 'tool', tool_call_id: 'b', content: long },
  ];
  const compact = compactHistory(history);
  assert.ok((compact[2] as { content: string }).content.length < 1600);
  assert.equal((compact[4] as { content: string }).content, long);
});

test('a screenshot reaches the model as an image message after the tool answers', async () => {
  const { instance } = session(async () => ({ chart: { symbol: 'EURUSD', timeframe: 'H1' }, image: { mimeType: 'image/png', data: 'AAAA' } }));
  const seen: ChatMessage[][] = [];
  await instance.send('Look', null, chatOnly([answer('', [call('s1', 'chart_screenshot')]), answer('I see a range.'), answer('ok')], seen));
  const [tool, picture] = seen[1].slice(-2);
  assert.equal(tool.role, 'tool');
  assert.match((tool as { content: string }).content, /^\{"chart":\{"symbol":"EURUSD","timeframe":"H1"\}\} The screenshot follows/);
  assert.deepEqual(picture, { role: 'user', content: [{ type: 'text', text: 'Chart screenshot from the tool call above.' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] });
  assert.equal(reply(instance.view()).tools[0].summary, 'Looked at EURUSD H1');
  await instance.send('Again', null, chatOnly([answer('ok')], seen));
  const later = seen[seen.length - 1];
  assert.ok(later.every((message) => typeof message.content === 'string' || message.content === null), 'an earlier screenshot is not sent again');
});

test('chips summarise what each tool did', () => {
  assert.equal(toolSummary('get_bars', { symbol: 'EURUSD', timeframe: 'H1', rows: [1, 2, 3] }), 'Read 3 bars of EURUSD H1');
  assert.equal(toolSummary('read_chart', { chart: { symbol: 'EURUSD', timeframe: 'H4' }, structure: { major: { trend: 'up' } } }), 'Read EURUSD H4: major trend up');
  assert.equal(toolSummary('read_chart', { chart: { symbol: 'EURUSD', timeframe: 'H4' }, structure: { major: { trend: 'none yet' } } }), 'Read EURUSD H4');
  assert.equal(toolSummary('history', { series: ['EURUSD M5', 'EURUSD H4'] }), 'Read the bar history: 2 series');
  assert.equal(toolSummary('layout_set', { layout: '2h', charts: [{}, {}] }), 'Arranged 2 charts');
  assert.equal(toolSummary('watch_set', { set: 'W2 "London sweep": sweptBelow(asia.low), checked at each M5 close' }), 'Watching W2 "London sweep"');
  assert.equal(toolSummary('history', { series: [], job: 'Download running: 1 of 4 series' }), 'Download running');
  assert.equal(toolSummary('add_indicator', { added: { title: 'Relative Strength Index' } }), 'Added Relative Strength Index');
  assert.equal(toolSummary('find_levels', { levels: [1] }), 'Found 1 level');
  assert.equal(toolSummary('set_timeframe', { symbol: 'EURUSD', timeframe: 'H4' }), 'Switched to EURUSD H4');
  assert.equal(toolSummary('write_pine_indicator', { name: 'Session VWAP' }), 'Wrote Session VWAP');
  assert.equal(toolSummary('create_price_alert', { alert: { symbol: 'EURUSD', side: 'bid', direction: 'above', price: 1.09 } }), 'Alert: EURUSD bid above 1.09');
  assert.deepEqual(drawnIds('draw', { drawn: [{ id: 'agent-x' }] }), ['agent-x']);
  assert.deepEqual(drawnIds('get_bars', { drawn: [{ id: 'agent-x' }] }), []);
});

test('a reply keeps text and steps in the order they happened, with timings and a result preview', async () => {
  let clock = 1000;
  const instance = new AgentSession({ now: () => (clock += 10), emit: () => undefined, callTool: async () => ({ levels: [1, 2] }) });
  await instance.send('Go', null, chatOnly([answer('Looking first.', [call('t1', 'find_levels')]), answer('Found two.')]), 'Claude Code · sonnet');
  const shown = reply(instance.view());
  assert.deepEqual(shown.parts, [{ kind: 'text', text: 'Looking first.' }, { kind: 'tool', id: 't1' }, { kind: 'text', text: 'Found two.' }]);
  assert.equal(shown.agent, 'Claude Code · sonnet');
  const [tool] = shown.tools;
  assert.ok(tool.endedAt! > tool.startedAt);
  assert.match(tool.preview!, /"levels"/);
  assert.ok(shown.endedAt! >= tool.endedAt!);
  assert.equal(instance.view().title, 'Go');
});

test('Stop ends the turn even when the agent never answers, and ignores what it sends later', async () => {
  let emitText: (delta: string) => void = () => undefined;
  const instance = new AgentSession({ emit: () => undefined, callTool: async () => null, forceStopMs: 20 });
  const turn = instance.send('Go', null, { kind: 'cli', run: (_prompt, _signal, onText) => { emitText = onText; return new Promise(() => undefined); } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  instance.stop();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(instance.view().isRunning, false);
  assert.equal(reply(instance.view()).text, '_Stopped._');
  emitText('too late');
  assert.equal(reply(instance.view()).text, '_Stopped._');
  void turn;
});

test('a turn that stays silent past the limit is stopped with a reason', async () => {
  const instance = new AgentSession({ emit: () => undefined, callTool: async () => null, idleLimitMs: 30, watchdogMs: 10, forceStopMs: 10 });
  void instance.send('Go', null, { kind: 'cli', run: () => new Promise(() => undefined) });
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(instance.view().isRunning, false);
  assert.match(instance.view().error ?? '', /sent nothing for/);
});

test('a saved conversation restores its messages and carries on with its history', async () => {
  const { instance } = session();
  await instance.send('First', null, chatOnly([answer('One.')]));
  const saved = instance.saved();
  const fresh = new AgentSession({ emit: () => undefined, callTool: async () => null });
  fresh.restore(saved);
  assert.equal(fresh.view().id, saved.conversation.id);
  assert.match(fresh.transcript(), /^User: First\nAgent: One\.$/);
  const seen: ChatMessage[][] = [];
  await fresh.send('Second', null, chatOnly([answer('Two.')], seen));
  assert.deepEqual(seen[0].map((message) => message.role), ['system', 'user', 'assistant', 'user']);
});

test('a reply that ends without a word says so instead of looking unfinished', async () => {
  const { instance } = session();
  await instance.send('Go', null, { kind: 'cli', run: async () => null });
  assert.match(reply(instance.view()).text, /ended its turn without writing an answer/);
});

test('requests an agent was refused show as failed steps', async () => {
  const { instance } = session();
  await instance.send('Go', null, { kind: 'cli', run: async (_prompt, _signal, onText, onRefused) => { onRefused?.('run `ls`'); onText('Done.'); return null; } });
  const [step] = reply(instance.view()).tools;
  assert.deepEqual([step.state, step.error], ['failed', 'Wanted to run `ls`. Only the chart tools are allowed here.']);
  assert.equal(reply(instance.view()).text, 'Done.');
});


test('reasoning a model streams shows as a thinking part before what it says', async () => {
  const { instance } = session();
  const driver: TurnDriver = {
    kind: 'chat',
    chat: async (_messages, _signal, onText, onThinking) => {
      onThinking?.('The H4 trend is up; ');
      onThinking?.('wait for M5 to break.');
      onText('Waiting for the M5 break.');
      return answer('Waiting for the M5 break.');
    },
  };
  await instance.send('What now?', null, driver);
  const reply = instance.view().messages.find((message): message is AgentReply => message.role === 'assistant')!;
  assert.deepEqual(reply.parts, [{ kind: 'thinking', text: 'The H4 trend is up; wait for M5 to break.' }, { kind: 'text', text: 'Waiting for the M5 break.' }]);
  assert.equal(reply.text, 'Waiting for the M5 break.', 'thinking is not part of the answer');
});

test('a long run keeps its setup and its last wake turns, cut at whole turns', () => {
  const turn = (text: string): ChatMessage[] => [{ role: 'user', content: text }, { role: 'assistant', content: null, tool_calls: [call('c', 'read_chart')] }, { role: 'tool', tool_call_id: 'c', content: '{}' }, { role: 'assistant', content: 'ok' }];
  const history = [...turn('Backtest my strategy'), ...Array.from({ length: 10 }, (_, index) => turn(`[Wake ${index + 1}] fired`)).flat()];
  const trimmed = trimRunHistory(history, 4);
  const users = trimmed.filter((message) => message.role === 'user').map((message) => message.content);
  assert.deepEqual(users, ['Backtest my strategy', '[Wake 8] fired', '[Wake 9] fired', '[Wake 10] fired'], 'room for the next wake makes four');
  assert.equal(trimmed.length, 16);
  assert.deepEqual(trimRunHistory(turn('Hello'), 4).length, 4, 'a history without wakes is untouched');
});
