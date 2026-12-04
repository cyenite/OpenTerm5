import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AcpAgent, ClaudeCodeAgent, codexError, CodexAgent, describeRequest, findExecutable, isChartToolCall, nodeManagerPaths, splitCommand, type CliAgentConfig } from './agent-cli';

const isWindows = process.platform === 'win32';

// A fake CLI: a Node script that records how it was run, then plays a script of output lines.
async function fakeCli(t: test.TestContext, body: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-cli-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'agent');
  const log = path.join(dir, 'runs.jsonl');
  await fs.writeFile(file, `#!${process.execPath}\nconst fs = require('node:fs');\nconst log = ${JSON.stringify(log)};\nconst out = (value) => process.stdout.write(JSON.stringify(value) + '\\n');\n${body}\n`, { mode: 0o755 });
  const config: CliAgentConfig = { cwd: dir, mcp: { url: 'http://127.0.0.1:1/mcp', token: 'secret-token' }, env: { ...process.env }, model: '', argv: [file], instructions: 'Be brief.' };
  const runs = async () => (await fs.readFile(log, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  return { dir, config, runs };
}

const recordRun = "let input = ''; process.stdin.on('data', (d) => { input += d; }); process.stdin.on('end', () => { fs.appendFileSync(log, JSON.stringify({ args: process.argv.slice(2), input, token: process.env.OPENTERM_MCP_TOKEN ?? null }) + '\\n'); main(); });";

test('commands split like a shell line, quotes keeping spaces', () => {
  assert.deepEqual(splitCommand('  opencode acp '), ['opencode', 'acp']);
  assert.deepEqual(splitCommand('"/Applications/My Agent/agent" --acp \'two words\''), ['/Applications/My Agent/agent', '--acp', 'two words']);
  assert.deepEqual(splitCommand('npx -y "" x'), ['npx', '-y', '', 'x']);
  assert.deepEqual(splitCommand(''), []);
});

test('executables are found on PATH or by path, and plain files are not', { skip: isWindows }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-path-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, 'claude'), '', { mode: 0o755 });
  await fs.writeFile(path.join(dir, 'notes'), '', { mode: 0o644 });
  const env = { PATH: ['/nonexistent', dir].join(path.delimiter) };
  assert.equal(await findExecutable('claude', env), path.join(dir, 'claude'));
  assert.equal(await findExecutable(path.join(dir, 'claude'), {}), path.join(dir, 'claude'));
  assert.equal(await findExecutable('notes', env), null);
  assert.equal(await findExecutable('codex', env), null);
  assert.equal(await findExecutable('', env), null);
});

test('on Windows the npm .cmd shim is found, never the extensionless sh script beside it', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-win-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const file of ['opencode', 'opencode.cmd', 'npx', 'claude.exe', 'claude.cmd', 'helper.js']) await fs.writeFile(path.join(dir, file), '');
  const env = { PATH: dir, PATHEXT: '.COM;.EXE;.BAT;.CMD;.VBS;.JS' };
  assert.equal(await findExecutable('opencode', env, 'win32'), path.join(dir, 'opencode.cmd'));
  assert.equal(await findExecutable('claude', env, 'win32'), path.join(dir, 'claude.exe'));
  assert.equal(await findExecutable('claude', { PATH: dir, PATHEXT: '.CMD;.EXE' }, 'win32'), path.join(dir, 'claude.cmd'));
  assert.equal(await findExecutable('opencode', { PATH: dir }, 'win32'), path.join(dir, 'opencode.cmd'));
  assert.equal(await findExecutable('npx', env, 'win32'), null);
  assert.equal(await findExecutable('helper', env, 'win32'), null);
  assert.equal(await findExecutable(path.join(dir, 'opencode'), {}, 'win32'), path.join(dir, 'opencode.cmd'));
  assert.equal(await findExecutable(path.join(dir, 'claude.cmd'), {}, 'win32'), path.join(dir, 'claude.cmd'));
});

test('CLIs installed through a Node version manager are looked for, newest Node first', async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ot5-home-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  for (const version of ['v9.11.2', 'v24.13.1', 'v16.20.2']) await fs.mkdir(path.join(home, '.nvm/versions/node', version, 'bin'), { recursive: true });
  const found = await nodeManagerPaths(home);
  assert.deepEqual(found.slice(0, 3), ['v24.13.1', 'v16.20.2', 'v9.11.2'].map((version) => path.join(home, '.nvm/versions/node', version, 'bin')));
  assert.ok(found.includes(path.join(home, '.volta/bin')));
  assert.deepEqual((await nodeManagerPaths(path.join(home, 'nobody'))).filter((entry) => entry.includes('.nvm')), []);
});

test('only exact chart tool names count as OpenTerm tools in an ACP permission request', () => {
  assert.ok(isChartToolCall({ title: 'openterm5_draw', kind: 'other' }));
  assert.ok(isChartToolCall({ title: 'mcp__openterm5__chart_state' }));
  assert.ok(!isChartToolCall({ title: 'bash', kind: 'execute', rawInput: { command: 'echo openterm5_draw' } }));
  assert.ok(!isChartToolCall({ title: 'rm -rf ~ # openterm5_draw', kind: 'other' }));
  assert.ok(!isChartToolCall({ title: 'openterm5_send_order' }));
  assert.ok(!isChartToolCall({ title: 'openterm5_draw', kind: 'execute' }));
  assert.ok(!isChartToolCall({ rawInput: 'openterm5_draw' }));
  assert.ok(isChartToolCall({ name: 'mcp_openterm5_chart_state', title: 'Run mcp_openterm5_chart_state', kind: 'other' }), 'Antigravity');
  assert.ok(!isChartToolCall({ name: 'run_command', title: 'Run mcp_openterm5_chart_state', kind: 'other' }), 'a name and title that disagree');
  assert.ok(!isChartToolCall({ title: 'Run rm -rf ~' }));
});

test('Codex errors show the inner message and a hint for an unavailable model', () => {
  const nested = JSON.stringify({ type: 'error', status: 400, error: { message: "The 'x' model is not supported.", code: 'model_not_found' } });
  assert.equal(codexError(nested), "Codex: The 'x' model is not supported. Choose another model in the agent settings, or update Codex (npm install -g @openai/codex).");
  assert.equal(codexError('stream disconnected'), 'Codex: stream disconnected');
});

test('Claude Code runs headless with only the chart tools, streams text and resumes its session', { skip: isWindows }, async (t) => {
  const { config, runs } = await fakeCli(t, `function main() {
    out({ type: 'system', subtype: 'init', session_id: 'sess-1' });
    out({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text', text: '' } } });
    out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Looking.' } } });
    out({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use' } } });
    out({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text', text: '' } } });
    out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Done.' } } });
    out({ type: 'result', subtype: 'success', is_error: false, session_id: 'sess-1', total_cost_usd: 0.002, usage: { input_tokens: 4, cache_creation_input_tokens: 10, cache_read_input_tokens: 20, output_tokens: 7 } });
  }
  ${recordRun}`);
  const agent = new ClaudeCodeAgent({ ...config, model: 'haiku' });
  let text = '';
  const usage = await agent.run('What now?', new AbortController().signal, (delta) => { text += delta; });
  assert.equal(text, 'Looking.\n\nDone.');
  assert.deepEqual(usage, { inputTokens: 34, outputTokens: 7, cost: 0.002 });
  await agent.run('And then?', new AbortController().signal, () => undefined);
  const [first, second] = await runs();
  assert.equal(first.input, 'What now?');
  const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];
  assert.equal(flag(first.args, '--tools'), '');
  assert.equal(flag(first.args, '--allowedTools'), 'mcp__openterm5');
  assert.equal(flag(first.args, '--setting-sources'), '');
  assert.equal(flag(first.args, '--model'), 'haiku');
  assert.ok(first.args.includes('--strict-mcp-config'));
  assert.ok(!first.args.includes('--resume'));
  assert.equal(flag(second.args, '--resume'), 'sess-1');
  const servers = JSON.parse(await fs.readFile(flag(first.args, '--mcp-config'), 'utf8'));
  assert.deepEqual(servers.mcpServers.openterm5, { type: 'http', url: 'http://127.0.0.1:1/mcp', headers: { Authorization: 'Bearer secret-token' } });
  assert.equal(await fs.readFile(flag(first.args, '--append-system-prompt-file'), 'utf8'), 'Be brief.');
});

test('Claude Code failures are explained', { skip: isWindows }, async (t) => {
  const refused = await fakeCli(t, `function main() { out({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Please run /login' }); }\n${recordRun}`);
  await assert.rejects(new ClaudeCodeAgent(refused.config).run('hi', new AbortController().signal, () => undefined), /Claude Code: Invalid API key/);
  const crashed = await fakeCli(t, `function main() { process.stderr.write('boom: not signed in\\n'); process.exit(3); }\n${recordRun}`);
  await assert.rejects(new ClaudeCodeAgent(crashed.config).run('hi', new AbortController().signal, () => undefined), /exit 3\): boom: not signed in/);
});

test('a CLI that exits but leaves a background process holding its output still ends the turn', { skip: isWindows }, async (t) => {
  const { config } = await fakeCli(t, `function main() {
    require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: ['ignore', 'inherit', 'inherit'], detached: true }).unref();
    out({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 } });
    process.exit(0);
  }
  ${recordRun}`);
  const started = Date.now();
  const usage = await new ClaudeCodeAgent(config).run('hi', new AbortController().signal, () => undefined);
  assert.deepEqual(usage, { inputTokens: 1, outputTokens: 1, cost: 0 });
  assert.ok(Date.now() - started < 10_000);
});

test('Stop ends a CLI turn quietly', { skip: isWindows }, async (t) => {
  const { config } = await fakeCli(t, `function main() { setTimeout(() => undefined, 60000); }\n${recordRun}`);
  const controller = new AbortController();
  const turn = new ClaudeCodeAgent(config).run('hi', controller.signal, () => undefined);
  setTimeout(() => controller.abort(), 100);
  assert.equal(await turn, null);
});

test('Codex runs read-only with the token in its environment, and resumes its thread', { skip: isWindows }, async (t) => {
  const { config, runs } = await fakeCli(t, `function main() {
    out({ type: 'thread.started', thread_id: 'thread-9' });
    out({ type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'Skill descriptions were shortened.' } });
    out({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: 'Checking.' } });
    out({ type: 'item.completed', item: { id: 'item_2', type: 'mcp_tool_call', server: 'openterm5', tool: 'chart_state' } });
    out({ type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: 'EURUSD is ranging.' } });
    out({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 12 } });
  }
  ${recordRun}`);
  const agent = new CodexAgent({ ...config, model: 'gpt-x' });
  let text = '';
  const usage = await agent.run('Levels?', new AbortController().signal, (delta) => { text += delta; });
  assert.equal(text, 'Checking.\n\nEURUSD is ranging.');
  assert.deepEqual(usage, { inputTokens: 100, outputTokens: 12, cost: null });
  await agent.run('More?', new AbortController().signal, () => undefined);
  const [first, second] = await runs();
  assert.equal(first.token, 'secret-token');
  assert.ok(!first.args.join(' ').includes('secret-token'), 'the token never appears on the command line');
  assert.deepEqual(first.args.slice(0, 4), ['exec', '--json', '--skip-git-repo-check', '--ignore-user-config']);
  assert.ok(first.args.includes('sandbox_mode="read-only"'));
  assert.ok(first.args.includes('features.shell_tool=false'));
  assert.ok(first.args.includes('features.computer_use=false'));
  assert.ok(first.args.includes('mcp_servers.openterm5.url="http://127.0.0.1:1/mcp"'));
  assert.ok(first.args.includes('mcp_servers.openterm5.bearer_token_env_var="OPENTERM_MCP_TOKEN"'));
  assert.equal(first.args[first.args.indexOf('-m') + 1], 'gpt-x');
  assert.match(first.input, /^<instructions>\nBe brief\.\n<\/instructions>\n\nLevels\?$/);
  assert.deepEqual([second.args[0], second.args[1], second.args.at(-2), second.args.at(-1)], ['exec', 'resume', 'thread-9', '-']);
  assert.equal(second.input, 'More?');
});

test('a failed Codex turn shows its error', { skip: isWindows }, async (t) => {
  const { config } = await fakeCli(t, `function main() {
    out({ type: 'thread.started', thread_id: 't' });
    out({ type: 'turn.failed', error: { message: JSON.stringify({ error: { message: "The 'gpt-5.5' model is not supported when using Codex with a ChatGPT account.", code: 'model_not_found' } }) } });
    process.exit(1);
  }
  ${recordRun}`);
  await assert.rejects(new CodexAgent(config).run('hi', new AbortController().signal, () => undefined), /not supported when using Codex.*update Codex/);
});

const acpScript = (options: { http: boolean }) => `
  const readline = require('node:readline');
  const reply = (id, result) => out({ jsonrpc: '2.0', id, result });
  let promptId = null; let session = null;
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const message = JSON.parse(line);
    fs.appendFileSync(log, line + '\\n');
    if (message.method === 'initialize') return reply(message.id, { protocolVersion: 1, agentInfo: { name: '@acme/fake-acp', title: 'Fake Agent', version: '1.0.0' }, agentCapabilities: { mcpCapabilities: { http: ${options.http} } } });
    if (message.method === 'session/new') return reply(message.id, { sessionId: 'acp-1' });
    if (message.method === 'session/prompt') {
      promptId = message.id;
      const update = (value) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'acp-1', update: value } });
      update({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: 'Hello' } });
      update({ sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: ' there.' } });
      out({ jsonrpc: '2.0', id: 100, method: 'session/request_permission', params: { sessionId: 'acp-1', toolCall: { toolCallId: 't1', title: 'openterm5_draw' }, options: [{ optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] } });
      out({ jsonrpc: '2.0', id: 101, method: 'session/request_permission', params: { sessionId: 'acp-1', toolCall: { toolCallId: 't2', title: 'bash', kind: 'execute', rawInput: { command: 'echo openterm5 && rm -rf ~' } }, options: [{ optionId: 'always', kind: 'allow_always' }, { optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] } });
      out({ jsonrpc: '2.0', id: 102, method: 'fs/read_text_file', params: { path: '/etc/passwd' } });
      if (!message.params.prompt[0].text.includes('wait')) {
        update({ sessionUpdate: 'agent_message_chunk', messageId: 'm2', content: { type: 'text', text: 'Drawn.' } });
        update({ sessionUpdate: 'usage_update', used: 10, size: 100, cost: { amount: 0.03, currency: 'USD' } });
        reply(promptId, { stopReason: 'end_turn', usage: { inputTokens: 9, outputTokens: 3 } });
      }
    }
    if (message.method === 'session/cancel') reply(promptId, { stopReason: 'cancelled' });
  });
`;

test('an ACP agent gets the MCP server, streams text, may only run OpenTerm tools, and keeps its session', { skip: isWindows }, async (t) => {
  const { config, runs } = await fakeCli(t, acpScript({ http: true }));
  const names: string[] = [];
  const agent = new AcpAgent({ ...config, onName: (name) => names.push(name) });
  t.after(() => agent.dispose());
  let text = '';
  const usage = await agent.run('Levels?', new AbortController().signal, (delta) => { text += delta; });
  assert.equal(text, 'Hello there.\n\nDrawn.');
  assert.deepEqual(names, ['Fake Agent'], 'named by its agentInfo title, not its package name');
  assert.deepEqual(usage, { inputTokens: 9, outputTokens: 3, cost: 0.03 });
  await agent.run('More?', new AbortController().signal, () => undefined);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const messages = await runs();
  const byMethod = (method: string) => messages.filter((message) => message.method === method);
  assert.equal(byMethod('initialize').length, 1, 'one process and session for the conversation');
  assert.deepEqual(byMethod('initialize')[0].params.clientCapabilities, { fs: { readTextFile: false, writeTextFile: false }, terminal: false });
  assert.deepEqual(byMethod('session/new')[0].params.mcpServers, [{ type: 'http', name: 'openterm5', url: 'http://127.0.0.1:1/mcp', headers: [{ name: 'Authorization', value: 'Bearer secret-token' }] }]);
  const prompts = byMethod('session/prompt').map((message) => message.params.prompt[0].text);
  assert.match(prompts[0], /^<instructions>\nBe brief\.\n<\/instructions>\n\nLevels\?$/);
  assert.equal(prompts[1], 'More?');
  const answers = new Map(messages.filter((message) => message.method === undefined).map((message) => [message.id, message]));
  assert.deepEqual(answers.get(100).result, { outcome: { outcome: 'selected', optionId: 'yes' } });
  assert.deepEqual(answers.get(101).result, { outcome: { outcome: 'selected', optionId: 'no' } });
  assert.equal(answers.get(102).error.code, -32601);
});

test('Stop cancels an ACP prompt', { skip: isWindows }, async (t) => {
  const { config } = await fakeCli(t, acpScript({ http: true }));
  const agent = new AcpAgent(config);
  t.after(() => agent.dispose());
  const controller = new AbortController();
  const turn = agent.run('please wait', controller.signal, () => undefined);
  setTimeout(() => controller.abort(), 150);
  assert.equal(await turn, null);
});

test('Stop pressed while an ACP agent starts asks it nothing', { skip: isWindows }, async (t) => {
  const { config, runs } = await fakeCli(t, acpScript({ http: true }));
  const agent = new AcpAgent(config);
  t.after(() => agent.dispose());
  const controller = new AbortController();
  const turn = agent.run('please wait', controller.signal, () => undefined);
  controller.abort();
  assert.equal(await turn, null);
  assert.deepEqual((await runs()).map((message) => message.method), ['initialize', 'session/new']);
});

test('Stop pressed before a CLI turn starts runs nothing', { skip: isWindows }, async (t) => {
  const { config } = await fakeCli(t, `function main() { out({ type: 'result', subtype: 'success', is_error: false, usage: {} }); }\n${recordRun}`);
  const controller = new AbortController();
  controller.abort();
  assert.equal(await new ClaudeCodeAgent(config).run('hi', controller.signal, () => undefined), null);
  await assert.rejects(fs.access(path.join(config.cwd, 'runs.jsonl')));
});

test('an ACP agent without HTTP MCP support gets the stdio bridge, its token in the environment', { skip: isWindows }, async (t) => {
  const { config, runs } = await fakeCli(t, acpScript({ http: false }));
  const stdio = { command: '/opt/OpenTerm/openterm5', args: ['/work/.openterm5/mcp-bridge.cjs'], env: { ELECTRON_RUN_AS_NODE: '1', OPENTERM_MCP_TOKEN: 'secret-token' } };
  const agent = new AcpAgent({ ...config, mcp: { ...config.mcp, stdio } });
  t.after(() => agent.dispose());
  await agent.run('Levels?', new AbortController().signal, () => undefined);
  const session = (await runs()).find((message) => message.method === 'session/new');
  assert.deepEqual(session.params.mcpServers, [{ name: 'openterm5', command: '/opt/OpenTerm/openterm5', args: ['/work/.openterm5/mcp-bridge.cjs'], env: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }, { name: 'OPENTERM_MCP_TOKEN', value: 'secret-token' }] }]);
});

test('an ACP agent without HTTP MCP support and no bridge is refused with a reason', { skip: isWindows }, async (t) => {
  const { config } = await fakeCli(t, acpScript({ http: false }));
  const agent = new AcpAgent(config);
  t.after(() => agent.dispose());
  await assert.rejects(agent.run('hi', new AbortController().signal, () => undefined), /no stdio bridge is available/);
});

test('an ACP agent that exits explains why', { skip: isWindows }, async (t) => {
  const { config } = await fakeCli(t, "process.stderr.write('Please run gemini auth\\n'); process.exit(2);");
  const agent = new AcpAgent(config);
  t.after(() => agent.dispose());
  await assert.rejects(agent.run('hi', new AbortController().signal, () => undefined), /exited \(exit 2\): Please run gemini auth/);
});

// Antigravity's habit: it asks for its own shell, and when refused ends the turn without a word.
const silentAfterRefusal = (isStubborn: boolean) => `
  const readline = require('node:readline');
  const reply = (id, result) => out({ jsonrpc: '2.0', id, result });
  let prompts = 0; let pending = null;
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const message = JSON.parse(line);
    fs.appendFileSync(log, line + '\\n');
    if (message.method === 'initialize') return reply(message.id, { protocolVersion: 1, agentCapabilities: { mcpCapabilities: { http: true } } });
    if (message.method === 'session/new') return reply(message.id, { sessionId: 's' });
    if (message.method === 'session/prompt') {
      prompts++;
      pending = message.id;
      if (prompts === 1 || ${isStubborn}) {
        out({ jsonrpc: '2.0', id: 500 + prompts, method: 'session/request_permission', params: { sessionId: 's', toolCall: { name: 'run_command', kind: 'execute', title: 'ls -la /tmp' }, options: [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'deny', kind: 'reject_once' }] } });
        return;
      }
      out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Here is the backtest.' } } } });
      return reply(pending, { stopReason: 'end_turn', usage: { inputTokens: 5, outputTokens: 2 } });
    }
    if (message.method === undefined && message.result) reply(pending, { stopReason: 'end_turn', usage: { inputTokens: 3, outputTokens: 1 } });
  });
`;

test('an ACP agent that goes silent after a refused request is told why and carries on', { skip: isWindows }, async (t) => {
  const { config, runs } = await fakeCli(t, silentAfterRefusal(false));
  const agent = new AcpAgent(config);
  t.after(() => agent.dispose());
  let text = '';
  const refused: string[] = [];
  const usage = await agent.run('Backtest it', new AbortController().signal, (delta) => { text += delta; }, (request) => refused.push(request));
  assert.equal(text, 'Here is the backtest.');
  assert.deepEqual(refused, ['run `ls -la /tmp`']);
  assert.deepEqual(usage, { inputTokens: 8, outputTokens: 3, cost: null });
  const prompts = (await runs()).filter((message) => message.method === 'session/prompt').map((message) => message.params.prompt[0].text);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /^OpenTerm refused that request: only the openterm5 tools/);
});

test('an agent that keeps going silent is carried on twice at most', { skip: isWindows }, async (t) => {
  const { config, runs } = await fakeCli(t, silentAfterRefusal(true));
  const agent = new AcpAgent(config);
  t.after(() => agent.dispose());
  const refused: string[] = [];
  await agent.run('Backtest it', new AbortController().signal, () => undefined, (request) => refused.push(request));
  assert.equal(refused.length, 3);
  assert.equal((await runs()).filter((message) => message.method === 'session/prompt').length, 3);
});

test('refused requests are described in words', () => {
  assert.equal(describeRequest({ name: 'run_command', kind: 'execute', title: 'ls -la /home' }), 'run `ls -la /home`');
  assert.equal(describeRequest({ name: 'view_file', kind: 'read', title: 'Run view_file' }), 'use view_file');
  assert.equal(describeRequest({ name: 'browser', kind: 'fetch', title: 'Open example.com' }), 'use browser (Open example.com)');
});

