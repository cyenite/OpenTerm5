import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AgentConversation, AgentToolCall } from '../shared/agent';
import type { PasswordCipher } from './account-registry';
import type { Fetch } from './agent-chat';
import { AgentHost, chartContext, checkBaseUrl } from './agent-host';

const cipher = (canEncrypt = true): PasswordCipher => ({ canEncrypt: () => canEncrypt, encrypt: (value) => `enc:${value}`, decrypt: (value) => value.replace(/^enc:/, '') });
const encoder = new TextEncoder();

function chatStream(text: string): Response {
  const lines = [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: 'stop' }] })}\n\n`, 'data: [DONE]\n\n'];
  return new Response(new ReadableStream({ start(controller) { for (const line of lines) controller.enqueue(encoder.encode(line)); controller.close(); } }));
}

async function host(t: test.TestContext, options: { fetch?: Fetch; canEncrypt?: boolean } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-host-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'agent.json');
  const calls: AgentToolCall[] = [];
  const conversations: AgentConversation[] = [];
  const instance = new AgentHost({
    file,
    fetch: options.fetch ?? (async () => { throw new Error('offline'); }),
    cipher: cipher(options.canEncrypt),
    send: (event, data) => { if (event === 'conversation') conversations.push(data as AgentConversation); },
    journal: () => undefined,
    callTool: async (call) => { calls.push(call); return { chart: { id: 'c1', symbol: 'EURUSD', timeframe: 'H1' }, layout: [], drawings: [{ isAgent: true }, { isAgent: false }] }; },
    openExternal: () => undefined,
  });
  await instance.init();
  return { instance, file, calls, conversations };
}

test('keys are saved encrypted, survive a restart and can be forgotten', async (t) => {
  const { instance, file } = await host(t);
  assert.equal((await instance.handle('agent.view', {})).hasKey, false);
  assert.equal((await instance.handle('agent.saveKey', { key: '  sk-or-1  ' })).hasKey, true);
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.deepEqual([saved.isEncrypted, saved.keys.openrouter], [true, 'enc:sk-or-1']);
  if (process.platform !== 'win32') assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  const again = new AgentHost({ file, fetch: async () => new Response(), cipher: cipher(), send: () => undefined, journal: () => undefined, callTool: async () => null, openExternal: () => undefined });
  await again.init();
  assert.equal((await again.handle('agent.view', {})).hasKey, true);
  assert.equal((await instance.handle('agent.forgetKey', {})).hasKey, false);
  await assert.rejects(instance.handle('agent.saveKey', { key: '   ' }), /Paste an API key/);
});

test('without a keyring the key is kept as plain text and the view says so', async (t) => {
  const { instance, file } = await host(t, { canEncrypt: false });
  const view = await instance.handle('agent.saveKey', { key: 'k' });
  assert.equal(view.canEncrypt, false);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')).keys, { openrouter: 'k' });
});

test('each provider keeps its own model and key; the custom server address is checked', async (t) => {
  const { instance } = await host(t);
  await instance.handle('agent.configure', { model: 'anthropic/claude-sonnet-9' });
  await instance.handle('agent.saveKey', { key: 'sk-or' });
  const custom = await instance.handle('agent.configure', { provider: 'custom', baseUrl: 'http://localhost:1234/v1/' });
  assert.deepEqual(custom.settings, { provider: 'custom', model: '', baseUrl: 'http://localhost:1234/v1' });
  assert.equal(custom.hasKey, false);
  const back = await instance.handle('agent.configure', { provider: 'openrouter' });
  assert.deepEqual([back.settings.model, back.settings.baseUrl, back.hasKey], ['anthropic/claude-sonnet-9', 'https://openrouter.ai/api/v1', true]);
  await assert.rejects(instance.handle('agent.configure', { baseUrl: 'ftp://x' }), /http/);
  await assert.rejects(instance.handle('agent.configure', { provider: 'nope' as 'custom' }), /Unknown provider/);
});

test('OpenRouter needs a key before a message is sent', async (t) => {
  const { instance } = await host(t);
  await assert.rejects(instance.handle('agent.send', { text: 'hi' }), /Connect OpenRouter first/);
});

test('a message picks a model, sends the chart context and streams the answer', async (t) => {
  const requests: { url: string; body: unknown }[] = [];
  const fetch: Fetch = async (url, init) => {
    requests.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'llama3.1' }, { id: 'qwen3' }] });
    return chatStream('Support at 1.08.');
  };
  const { instance, calls, conversations } = await host(t, { fetch });
  await instance.handle('agent.configure', { provider: 'custom', baseUrl: 'http://localhost:11434/v1' });
  await instance.handle('agent.send', { text: 'Levels?', chartId: 'c1' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((await instance.handle('agent.view', {})).settings.model, 'llama3.1');
  assert.deepEqual(calls[0], { name: 'chart_state', args: { chartId: 'c1' } });
  const chat = requests.find((request) => request.url.endsWith('/chat/completions'))!.body as { model: string; messages: { content: string }[] };
  assert.equal(chat.model, 'llama3.1');
  assert.match(chat.messages[1].content, /"drawings":\{"agent":1,"user":1\}/);
  const last = conversations[conversations.length - 1];
  assert.equal(last.isRunning, false);
  assert.equal(last.messages[1].role === 'assistant' && last.messages[1].text, 'Support at 1.08.');
});

test('server addresses must be full http URLs', () => {
  assert.equal(checkBaseUrl(' http://localhost:11434/v1/ '), 'http://localhost:11434/v1');
  assert.throws(() => checkBaseUrl('localhost:11434'), /full URL|http/);
});

test('the chart context leaves the drawing list out and counts it instead', () => {
  const context = JSON.parse(chartContext({ chart: { id: 'a', symbol: 'EURUSD' }, layout: [{ id: 'a' }, { id: 'b', symbol: 'GBPUSD' }], drawings: [{ isAgent: true }], lastBar: [1], indicators: [] }));
  assert.deepEqual(context.drawings, { agent: 1, user: 0 });
  assert.deepEqual(context.otherCharts, [{ id: 'b', symbol: 'GBPUSD' }]);
  assert.equal(chartContext(null), 'No chart is open.');
});
