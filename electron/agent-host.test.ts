import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AgentCliProtocol, AgentConversation, AgentReply, AgentToolCall, AgentView } from '../shared/agent';
import type { PasswordCipher } from './account-registry';
import type { Fetch } from './agent-chat';
import type { CliAgent, CliAgentConfig } from './agent-cli';
import { AgentHost, chartContext, checkBaseUrl, type AgentHostDeps } from './agent-host';

// Waits for the turn a send started to end, however long a busy test run takes.
async function finished(instance: AgentHost): Promise<void> {
  for (let tries = 0; tries < 200; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (!(await instance.handle('agent.conversation', {})).isRunning) return;
  }
  throw new Error('The turn did not finish.');
}

const cipher = (canEncrypt = true): PasswordCipher => ({ canEncrypt: () => canEncrypt, encrypt: (value) => `enc:${value}`, decrypt: (value) => value.replace(/^enc:/, '') });
const encoder = new TextEncoder();

function chatStream(text: string): Response {
  const lines = [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: 'stop' }] })}\n\n`, 'data: [DONE]\n\n'];
  return new Response(new ReadableStream({ start(controller) { for (const line of lines) controller.enqueue(encoder.encode(line)); controller.close(); } }));
}

async function host(t: test.TestContext, options: { fetch?: Fetch; canEncrypt?: boolean; createCliAgent?: (protocol: AgentCliProtocol, config: CliAgentConfig) => CliAgent } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-host-'));
  const bin = path.join(dir, 'bin');
  await fs.mkdir(bin);
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'agent.json');
  const calls: AgentToolCall[] = [];
  const conversations: AgentConversation[] = [];
  const instance = new AgentHost({
    file,
    workDir: path.join(dir, 'work'),
    version: 'test',
    environment: async () => ({ PATH: bin }),
    ...(options.createCliAgent ? { createCliAgent: options.createCliAgent } : {}),
    fetch: options.fetch ?? (async () => { throw new Error('offline'); }),
    cipher: cipher(options.canEncrypt),
    send: (event, data) => { if (event === 'conversation') conversations.push(data as AgentConversation); },
    journal: () => undefined,
    callTool: async (call) => { calls.push(call); return { chart: { id: 'c1', symbol: 'EURUSD', timeframe: 'H1' }, layout: [], drawings: [{ isAgent: true }, { isAgent: false }] }; },
    openExternal: () => undefined,
  });
  await instance.init();
  t.after(() => instance.shutdown());
  return { instance, file, bin, calls, conversations };
}

test('keys are saved encrypted, survive a restart and can be forgotten', async (t) => {
  const { instance, file } = await host(t);
  assert.equal((await instance.handle('agent.view', {})).hasKey, false);
  assert.equal((await instance.handle('agent.saveKey', { key: '  sk-or-1  ' })).hasKey, true);
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.deepEqual([saved.isEncrypted, saved.keys.openrouter], [true, 'enc:sk-or-1']);
  if (process.platform !== 'win32') assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  const again = new AgentHost({ file, workDir: path.dirname(file), version: 'test', environment: async () => ({ PATH: '' }), fetch: async () => new Response(), cipher: cipher(), send: () => undefined, journal: () => undefined, callTool: async () => null, openExternal: () => undefined });
  await again.init();
  assert.equal((await again.handle('agent.view', {})).hasKey, true);
  assert.equal((await instance.handle('agent.forgetKey', {})).hasKey, false);
  await assert.rejects(instance.handle('agent.saveKey', { key: '   ' }), /Paste an API key/);
});

test('a request that arrives before the host has loaded waits for its saved settings', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-host-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'agent.json');
  await fs.writeFile(file, JSON.stringify({ provider: 'custom', baseUrl: 'http://localhost:1234/v1', models: { custom: 'qwen3' } }));
  const early = new AgentHost({ file, workDir: dir, version: 'test', environment: async () => ({ PATH: '' }), fetch: async () => new Response(), cipher: cipher(), send: () => undefined, journal: () => undefined, callTool: async () => null, openExternal: () => undefined });
  const view = await early.handle('agent.view', {});
  assert.deepEqual(view.settings, { provider: 'custom', model: 'qwen3', baseUrl: 'http://localhost:1234/v1', command: '' });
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
  assert.deepEqual(custom.settings, { provider: 'custom', model: '', baseUrl: 'http://localhost:1234/v1', command: '' });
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
  await finished(instance);
  assert.equal((await instance.handle('agent.view', {})).settings.model, 'llama3.1');
  assert.deepEqual(calls[0], { name: 'chart_state', args: { chartId: 'c1' } });
  const chat = requests.find((request) => request.url.endsWith('/chat/completions'))!.body as { model: string; messages: { content: string }[] };
  assert.equal(chat.model, 'llama3.1');
  assert.match(chat.messages[1].content, /"drawings":\{"agent":1,"user":1\}/);
  const last = conversations[conversations.length - 1];
  assert.equal(last.isRunning, false);
  assert.equal(last.messages[1].role === 'assistant' && last.messages[1].text, 'Support at 1.08.');
});

test('the screenshot tool is offered only to models that take images', async (t) => {
  const offered: string[][] = [];
  const fetch: Fetch = async (url, init) => {
    if (url.includes('/models')) return Response.json({ data: [{ id: 'eyes', architecture: { input_modalities: ['text', 'image'] } }, { id: 'blind' }] });
    offered.push((JSON.parse(String(init.body)).tools as { function: { name: string } }[]).map((tool) => tool.function.name));
    return chatStream('ok');
  };
  const { instance } = await host(t, { fetch });
  await instance.handle('agent.saveKey', { key: 'sk' });
  for (const model of ['eyes', 'blind']) {
    await instance.handle('agent.configure', { model });
    await instance.handle('agent.send', { text: 'hi' });
    await finished(instance);
  }
  assert.equal(offered[0].includes('chart_screenshot'), true);
  assert.equal(offered[1].includes('chart_screenshot'), false);
  assert.equal(offered[1].includes('draw'), true);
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

async function executable(bin: string, name: string): Promise<string> {
  const file = path.join(bin, process.platform === 'win32' ? `${name}.cmd` : name);
  await fs.writeFile(file, '', { mode: 0o755 });
  return file;
}

test('a CLI agent that is not installed says so, and is found once it is', async (t) => {
  const { instance, bin } = await host(t);
  const missing = await instance.handle('agent.configure', { provider: 'claudeCode' });
  assert.deepEqual([missing.settings.command, missing.commandPath], ['claude', null]);
  await assert.rejects(instance.handle('agent.send', { text: 'hi' }), /"claude" was not found/);
  const claude = await executable(bin, 'claude');
  assert.equal((await instance.handle('agent.configure', {})).commandPath, claude);
  const acp = await instance.handle('agent.configure', { provider: 'acp' });
  assert.deepEqual([acp.settings.command, acp.commandPath], ['opencode acp', null]);
  await assert.rejects(instance.handle('agent.configure', { command: '   ' }), /Enter the command/);
});

test('an ACP agent is called by its command until it names itself', async (t) => {
  const createCliAgent = (_protocol: AgentCliProtocol, config: CliAgentConfig): CliAgent => ({
    run: async (_prompt, _signal, onText) => { config.onName?.('OpenCode Beta'); onText('Hi.'); return null; },
    dispose: () => undefined,
  });
  const { instance, bin } = await host(t, { createCliAgent });
  await executable(bin, 'opencode');
  await executable(bin, 'goose');
  const before = await instance.handle('agent.configure', { provider: 'acp', command: 'opencode acp' });
  assert.equal(before.reportedName, null);
  await instance.handle('agent.send', { text: 'Hello' });
  await finished(instance);
  const reply = (await instance.handle('agent.conversation', {})).messages.find((message): message is AgentReply => message.role === 'assistant')!;
  assert.equal(reply.agent, 'OpenCode', 'the first reply is labelled before the agent has started');
  assert.equal((await instance.handle('agent.view', {})).reportedName, 'OpenCode Beta');
  assert.equal((await instance.handle('agent.configure', { command: 'goose acp' })).reportedName, null, 'another command forgets the name');
});

test('a CLI agent gets the chart tools over the app\'s own MCP server, and its calls show under the reply', async (t) => {
  const configs: { protocol: AgentCliProtocol; config: CliAgentConfig }[] = [];
  let disposed = 0;
  const createCliAgent = (protocol: AgentCliProtocol, config: CliAgentConfig): CliAgent => {
    configs.push({ protocol, config });
    return {
      run: async (prompt, _signal, onText) => {
        assert.match(prompt, /^Mark levels\n\n<chart_context>/);
        const response = await fetch(config.mcp.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.mcp.token}` },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'draw', arguments: { drawings: [] } } }),
        });
        assert.equal(response.status, 200);
        onText('Drew them.');
        return { inputTokens: 5, outputTokens: 2, cost: 0.01 };
      },
      dispose: () => { disposed++; },
    };
  };
  const { instance, bin, calls, conversations } = await host(t, { createCliAgent });
  const codex = await executable(bin, 'codex');
  await instance.handle('agent.configure', { provider: 'codex', model: 'gpt-x', command: 'codex --profile charts' });
  await instance.handle('agent.send', { text: 'Mark levels' });
  await finished(instance);
  const [{ protocol, config }] = configs;
  assert.equal(protocol, 'codex');
  assert.deepEqual(config.argv, [codex, '--profile', 'charts']);
  assert.equal(config.model, 'gpt-x');
  assert.match(config.mcp.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  assert.match(config.instructions, /chart_state/);
  assert.deepEqual(calls.map((call) => call.name), ['chart_state', 'draw']);
  const last = conversations[conversations.length - 1];
  const reply = last.messages.find((message): message is AgentReply => message.role === 'assistant')!;
  assert.equal(reply.text, 'Drew them.');
  assert.deepEqual(reply.tools.map((tool) => [tool.name, tool.state]), [['draw', 'done']]);
  assert.deepEqual(last.usage, { inputTokens: 5, outputTokens: 2, cost: 0.01 });
  await instance.handle('agent.send', { text: 'Mark levels' });
  await finished(instance);
  assert.equal(configs.length, 1, 'the same agent carries the conversation on');
  await instance.handle('agent.reset', {});
  assert.equal(disposed, 1, 'New chat starts the agent afresh');
  await instance.handle('agent.configure', { provider: 'openrouter' });
  assert.equal((await instance.handle('agent.conversation', {})).messages.length, 0);
});

test('an ACP agent is handed a copy of the stdio bridge, with the address and token in its environment', async (t) => {
  const configs: CliAgentConfig[] = [];
  const createCliAgent = (_protocol: AgentCliProtocol, config: CliAgentConfig): CliAgent => {
    configs.push(config);
    return { run: async () => null, dispose: () => undefined };
  };
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-bridge-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'agent-mcp-stdio.js');
  await fs.writeFile(script, '// bridge');
  const work = path.join(dir, 'work');
  const bin = path.join(dir, 'bin');
  await fs.mkdir(bin);
  await executable(bin, 'agy');
  await executable(bin, 'claude');
  const instance = new AgentHost({
    file: path.join(dir, 'agent.json'), workDir: work, version: 'test', environment: async () => ({ PATH: bin }), createCliAgent,
    bridge: { command: '/opt/app/openterm5', script, env: { ELECTRON_RUN_AS_NODE: '1' } },
    fetch: async () => new Response(), cipher: cipher(), send: () => undefined, journal: () => undefined, callTool: async () => ({}), openExternal: () => undefined,
  });
  t.after(() => instance.shutdown());
  await instance.handle('agent.configure', { provider: 'acp', command: 'agy acp' });
  await instance.handle('agent.send', { text: 'hi' });
  await finished(instance);
  const stdio = configs[0].mcp.stdio!;
  assert.equal(stdio.command, '/opt/app/openterm5');
  assert.equal(await fs.readFile(stdio.args[0], 'utf8'), '// bridge');
  assert.equal(path.dirname(stdio.args[0]), path.join(work, '.openterm5'));
  assert.deepEqual(stdio.env, { ELECTRON_RUN_AS_NODE: '1', OPENTERM_MCP_URL: configs[0].mcp.url, OPENTERM_MCP_TOKEN: configs[0].mcp.token });
  await instance.handle('agent.configure', { provider: 'claudeCode' });
  await instance.handle('agent.send', { text: 'hi' });
  await finished(instance);
  assert.equal(configs[1].mcp.stdio, undefined, 'Claude Code reaches the server over HTTP');
});

test('the private MCP server wants its token', async (t) => {
  let url = '';
  const { instance, bin } = await host(t, { createCliAgent: (_protocol, config) => ({ run: async () => { url = config.mcp.url; return null; }, dispose: () => undefined }) });
  await executable(bin, 'claude');
  await instance.handle('agent.configure', { provider: 'claudeCode' });
  await instance.handle('agent.send', { text: 'hi' });
  await finished(instance);
  const refused = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) });
  assert.equal(refused.status, 401);
});

test('conversations are saved after each turn, listed newest first, reopened and forgotten', async (t) => {
  const fetch: Fetch = async (url) => (url.endsWith('/models') ? Response.json({ data: [{ id: 'llama3.1' }] }) : chatStream('Done.'));
  const { instance, file } = await host(t, { fetch });
  await instance.handle('agent.configure', { provider: 'custom', baseUrl: 'http://localhost:11434/v1' });
  await instance.handle('agent.send', { text: 'First chat' });
  await finished(instance);
  const first = (await instance.handle('agent.conversation', {})).id;
  await instance.handle('agent.reset', {});
  await instance.handle('agent.send', { text: 'Second chat' });
  await finished(instance);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const history = await instance.handle('agent.history', {});
  assert.deepEqual(history.map((entry) => entry.title), ['Second chat', 'First chat']);
  assert.equal(history[0].agent, 'llama3.1');
  const saved = path.join(path.dirname(file), 'agent-conversations', `${first}.json`);
  if (process.platform !== 'win32') assert.equal((await fs.stat(saved)).mode & 0o777, 0o600);
  const reopened = await instance.handle('agent.open', { id: first });
  assert.deepEqual(reopened.messages.map((message) => message.text), ['First chat', 'Done.']);
  assert.deepEqual((await instance.handle('agent.forget', { id: first })).map((entry) => entry.title), ['Second chat']);
  await assert.rejects(instance.handle('agent.open', { id: '../agent' }), /does not exist|could not be read/);
});


test('an installed agent is suggested on first run, asked for its sign-in, and kept once chosen', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-host-'));
  const bin = path.join(dir, 'bin');
  await fs.mkdir(bin);
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'agent.json');
  const claude = await executable(bin, 'claude');
  const views: AgentView[] = [];
  const deps = {
    file, workDir: dir, version: 'test', environment: async () => ({ PATH: bin }), fetch: async () => { throw new Error('offline'); }, cipher: cipher(),
    send: ((event: string, data: unknown) => { if (event === 'view') views.push(data as AgentView); }) as AgentHostDeps['send'],
    journal: () => undefined, callTool: async () => ({}), openExternal: () => undefined,
    account: async (provider: string, command: string) => (provider === 'claudeCode' && command === claude ? { isSignedIn: true, name: 'trader@example.com', plan: 'pro' } : null),
  } satisfies AgentHostDeps;
  const instance = new AgentHost(deps);
  t.after(() => instance.shutdown());

  const suggested = await instance.handle('agent.view', {});
  assert.deepEqual([suggested.settings.provider, suggested.isSuggested, suggested.commandPath, suggested.installed.claudeCode], ['claudeCode', true, claude, claude]);
  await assert.rejects(fs.readFile(file, 'utf8'), /ENOENT/, 'a suggestion is not saved');
  const checked = await instance.handle('agent.check', {});
  assert.deepEqual(checked.account, { isSignedIn: true, name: 'trader@example.com', plan: 'pro' });
  assert.ok(views.some((view) => view.account?.isSignedIn), 'the sign-in reaches the window by itself');

  const chosen = await instance.handle('agent.configure', { provider: 'claudeCode' });
  assert.equal(chosen.isSuggested, false);
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).provider, 'claudeCode');

  const again = new AgentHost(deps);
  t.after(() => again.shutdown());
  assert.equal((await again.handle('agent.view', {})).isSuggested, false, 'a saved choice is not a suggestion');
  const other = await again.handle('agent.configure', { provider: 'openrouter' });
  assert.deepEqual([other.account, other.installed.claudeCode], [null, claude]);
});

test('with no agent installed the first run keeps the default provider', async (t) => {
  const { instance } = await host(t);
  const view = await instance.handle('agent.view', {});
  assert.deepEqual([view.settings.provider, view.isSuggested, view.installed, view.account], ['openrouter', false, {}, null]);
});
