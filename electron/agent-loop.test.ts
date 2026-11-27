import assert from 'node:assert/strict';
import test from 'node:test';
import type { AgentConversation, AgentReply, AgentToolCall } from '../shared/agent';
import type { ChatMessage, ChatResult } from './agent-chat';
import { AgentSession, compactHistory, drawnIds, maxToolRounds, toolSummary, type ChatTurn } from './agent-loop';

const call = (id: string, name: string, args = '{}') => ({ id, type: 'function' as const, function: { name, arguments: args } });
const answer = (text: string, toolCalls: ChatResult['toolCalls'] = [], cost: number | null = 0.001): ChatResult => ({ text, toolCalls, finishReason: toolCalls.length ? 'tool_calls' : 'stop', usage: { inputTokens: 10, outputTokens: 5, cost } });

function session(callTool: (call: AgentToolCall) => Promise<unknown> = async () => ({ ok: true })) {
  const emitted: AgentConversation[] = [];
  const calls: AgentToolCall[] = [];
  const instance = new AgentSession({ now: () => 1000, emit: (conversation) => emitted.push(conversation), callTool: (made) => { calls.push(made); return callTool(made); } });
  return { instance, emitted, calls };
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
  await instance.send('Mark the levels', '{"chart":"EURUSD"}', scripted([answer('Checking.', [call('c1', 'draw', '{"drawings":[]}')]), answer('Done: two levels.')], seen));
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
  await instance.send('Go', null, scripted([answer('', [call('a', 'send_order'), call('b', 'get_bars', '{nope'), call('c', 'chart_state')]), answer('Sorry.')], seen));
  const tools = reply(instance.view()).tools;
  assert.deepEqual(tools.map((tool) => [tool.state, tool.error]), [['failed', 'Unknown tool.'], ['failed', 'Malformed arguments.'], ['failed', 'No chart is open.']]);
  const answers = seen[1].filter((message) => message.role === 'tool').map((message) => (message as { content: string }).content);
  assert.deepEqual(answers, ['Error: there is no tool named send_order.', 'Error: the arguments were not a valid JSON object.', 'Error: No chart is open.']);
});

test('a provider error ends the turn and is shown', async () => {
  const { instance } = session();
  await instance.send('Go', null, async () => { throw new Error('The account is out of credits.'); });
  assert.equal(instance.view().error, 'The account is out of credits.');
  assert.equal(instance.view().isRunning, false);
});

test('stopping mid-turn answers the pending calls so the next request stays valid', async () => {
  const { instance } = session();
  let resolveTool: (value: unknown) => void = () => undefined;
  const slow = new AgentSession({ emit: () => undefined, callTool: () => new Promise((resolve) => { resolveTool = resolve; }) });
  const seen: ChatMessage[][] = [];
  const turn = slow.send('Go', null, scripted([answer('', [call('a', 'chart_state'), call('b', 'get_bars')]), answer('Again.')], seen));
  await new Promise((resolve) => setTimeout(resolve, 5));
  slow.stop();
  resolveTool({ chart: { symbol: 'X', timeframe: 'H1' } });
  await turn;
  const tools = reply(slow.view()).tools;
  assert.deepEqual(tools.map((tool) => tool.state), ['done', 'failed']);
  assert.equal(slow.view().error, null);
  await slow.send('Next', null, scripted([answer('Fine.')], seen));
  const history = seen[seen.length - 1];
  const toolIds = history.filter((message) => message.role === 'tool').map((message) => (message as { tool_call_id: string }).tool_call_id);
  assert.deepEqual(toolIds, ['a', 'b']);
  assert.equal(instance.view().messages.length, 0);
});

test('a model that keeps calling tools is stopped after the round limit', async () => {
  const { instance } = session();
  await instance.send('Go', null, async () => answer('', [call(`c${Math.random()}`, 'chart_state')]));
  assert.match(instance.view().error ?? '', new RegExp(`after ${maxToolRounds} rounds`));
});

test('a second message waits for the first, and empty messages are refused', async () => {
  const { instance } = session();
  await assert.rejects(instance.send('   ', null, scripted([])), /Type a message/);
  let release: () => void = () => undefined;
  const first = instance.send('One', null, () => new Promise((resolve) => { release = () => resolve(answer('ok')); }));
  await assert.rejects(instance.send('Two', null, scripted([answer('x')])), /still answering/);
  release();
  await first;
});

test('reset starts a new conversation with an empty history', async () => {
  const { instance } = session();
  await instance.send('One', null, scripted([answer('ok')]));
  const before = instance.view().id;
  const seen: ChatMessage[][] = [];
  instance.reset();
  assert.notEqual(instance.view().id, before);
  assert.deepEqual(instance.view().messages, []);
  await instance.send('Two', null, scripted([answer('ok')], seen));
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

test('chips summarise what each tool did', () => {
  assert.equal(toolSummary('get_bars', { symbol: 'EURUSD', timeframe: 'H1', rows: [1, 2, 3] }), 'Read 3 bars of EURUSD H1');
  assert.equal(toolSummary('add_indicator', { added: { title: 'Relative Strength Index' } }), 'Added Relative Strength Index');
  assert.equal(toolSummary('find_levels', { levels: [1] }), 'Found 1 level');
  assert.equal(toolSummary('set_timeframe', { symbol: 'EURUSD', timeframe: 'H4' }), 'Switched to EURUSD H4');
  assert.deepEqual(drawnIds('draw', { drawn: [{ id: 'agent-x' }] }), ['agent-x']);
  assert.deepEqual(drawnIds('get_bars', { drawn: [{ id: 'agent-x' }] }), []);
});
