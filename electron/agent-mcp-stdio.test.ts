import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { AgentMcpServer } from './agent-mcp';
import { runStdioBridge } from './agent-mcp-stdio';

const token = 't'.repeat(43);

async function bridged(t: test.TestContext, lines: readonly string[], url?: string) {
  const server = new AgentMcpServer({ token, version: '1', call: async (call) => ({ called: call.name, args: call.args }) });
  const port = await server.listen(0);
  t.after(() => server.close());
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', (chunk: Buffer) => { text += chunk.toString(); });
  const done = runStdioBridge({ url: url ?? `http://127.0.0.1:${port}/mcp`, token, input, output });
  for (const line of lines) input.write(`${line}\n`);
  input.end();
  await done;
  return text.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

test('the bridge relays requests to the MCP server and writes each answer as a line', async (t) => {
  const answers = await bridged(t, [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'draw', arguments: { drawings: [] } } }),
  ]);
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  assert.equal(answers.length, 2, 'the notification gets no answer');
  assert.equal(byId.get(1).result.serverInfo.name, 'openterm5');
  assert.deepEqual(byId.get(2).result.content, [{ type: 'text', text: '{"called":"draw","args":{"drawings":[]}}' }]);
});

test('a line that is not JSON gets a parse error', async (t) => {
  const [answer] = await bridged(t, ['{nope']);
  assert.equal(answer.error.code, -32700);
});

test('when OpenTerm5 is gone the request gets an error the agent can read', async (t) => {
  const [answer] = await bridged(t, [JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list' })], 'http://127.0.0.1:1/mcp');
  assert.equal(answer.id, 7);
  assert.match(answer.error.message, /could not be reached.*Is OpenTerm5 still open/);
});

test('a wrong token is reported, not passed on as an empty answer', async (t) => {
  const server = new AgentMcpServer({ token, version: '1', call: async () => null });
  const port = await server.listen(0);
  t.after(() => server.close());
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', (chunk: Buffer) => { text += chunk.toString(); });
  const done = runStdioBridge({ url: `http://127.0.0.1:${port}/mcp`, token: 'wrong', input, output });
  input.end(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' })}\n`);
  await done;
  assert.match(JSON.parse(text).error.message, /refused the request \(401\)/);
});

test('run as a script, it refuses to start without its address and token', { skip: process.platform === 'win32' }, async () => {
  const tsx = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
  const child = spawn(tsx, [path.join(process.cwd(), 'electron', 'agent-mcp-stdio.ts')], { env: { PATH: process.env.PATH ?? '' } });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
  const code = await new Promise((resolve) => child.on('close', resolve));
  assert.equal(code, 2);
  assert.match(stderr, /OPENTERM_MCP_URL and OPENTERM_MCP_TOKEN must be set/);
});
