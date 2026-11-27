import assert from 'node:assert/strict';
import test from 'node:test';
import { agentTools } from '../shared/agent';
import { ChatError, chatTools, SseParser, streamChat, type Fetch } from './agent-chat';

const encoder = new TextEncoder();

function streamed(chunks: readonly string[], status = 200): Response {
  return new Response(new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(encoder.encode(chunk)); controller.close(); } }), { status });
}

const data = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const delta = (value: Record<string, unknown>, finishReason: string | null = null) => data({ choices: [{ index: 0, delta: value, finish_reason: finishReason }] });

function request(fetch: Fetch, onText: (text: string) => void = () => undefined) {
  return streamChat({ fetch, key: 'sk-test', model: 'm', baseUrl: 'https://example.test/v1/', signal: new AbortController().signal, onText, tools: agentTools, messages: [{ role: 'user', content: 'hi' }], headers: { 'X-Title': 'OpenTerm5' } });
}

test('the SSE parser joins split lines, skips comments and handles CRLF', () => {
  const parser = new SseParser();
  assert.deepEqual(parser.push(': OPENROUTER PROCESSING\n\ndata: {"a"'), []);
  assert.deepEqual(parser.push(':1}\r\n\r\ndata: [DONE]\n'), ['{"a":1}']);
  assert.deepEqual(parser.end(), ['[DONE]']);
});

test('tools go out in the function-calling shape', () => {
  const [first] = chatTools(agentTools);
  assert.deepEqual(first, { type: 'function', function: { name: agentTools[0].name, description: agentTools[0].description, parameters: agentTools[0].inputSchema } });
});

test('a streamed reply gathers text, tool-call fragments by index, and usage', async () => {
  let sent: { url: string; init: RequestInit } | null = null;
  const texts: string[] = [];
  const result = await request(async (url, init) => {
    sent = { url, init };
    return streamed([
      ': OPENROUTER PROCESSING\n\n',
      delta({ content: 'Looking' }),
      delta({ content: ' now.' }),
      delta({ tool_calls: [{ index: 0, id: 'call_a', type: 'function', function: { name: 'get_bars', arguments: '{"cou' } }] }),
      delta({ tool_calls: [{ index: 1, id: 'call_b', type: 'function', function: { name: 'chart_state', arguments: '' } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: 'nt":5}' } }] }, 'tool_calls'),
      data({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.0012 } }),
      'data: [DONE]\n\n',
    ]);
  }, (text) => texts.push(text));
  assert.equal(sent!.url, 'https://example.test/v1/chat/completions');
  const headers = sent!.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer sk-test');
  assert.equal(headers['X-Title'], 'OpenTerm5');
  const body = JSON.parse(String(sent!.init.body));
  assert.equal(body.stream, true);
  assert.equal(body.tools.length, agentTools.length);
  assert.equal(result.text, 'Looking now.');
  assert.deepEqual(texts, ['Looking', ' now.']);
  assert.equal(result.finishReason, 'tool_calls');
  assert.deepEqual(result.usage, { inputTokens: 100, outputTokens: 20, cost: 0.0012 });
  assert.deepEqual(result.toolCalls, [
    { id: 'call_a', type: 'function', function: { name: 'get_bars', arguments: '{"count":5}' } },
    { id: 'call_b', type: 'function', function: { name: 'chart_state', arguments: '{}' } },
  ]);
});

test('an error before the stream explains the status', async () => {
  const refuse = (status: number) => async () => new Response(JSON.stringify({ error: { code: status, message: 'No auth credentials found' } }), { status });
  await assert.rejects(request(refuse(401)), (error: unknown) => error instanceof ChatError && error.status === 401 && /refused the API key/.test(error.message));
  await assert.rejects(request(refuse(402)), /out of credits/);
  await assert.rejects(request(refuse(500)), /No auth credentials found/);
});

test('an error in the middle of the stream is thrown', async () => {
  const fetch: Fetch = async () => streamed([delta({ content: 'Par' }), data({ error: { code: 502, message: 'Provider disconnected unexpectedly' }, choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] })]);
  await assert.rejects(request(fetch), /Provider disconnected unexpectedly/);
});
