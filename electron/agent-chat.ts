import type { AgentToolInfo } from '../shared/agent';

// The OpenAI Chat Completions wire format, which OpenRouter, Ollama, LM Studio and vLLM all speak.

export interface ChatToolCall {
  readonly id: string;
  readonly type: 'function';
  readonly function: { readonly name: string; readonly arguments: string };
}

export type ChatContentPart = { readonly type: 'text'; readonly text: string } | { readonly type: 'image_url'; readonly image_url: { readonly url: string } };

export type ChatMessage =
  | { readonly role: 'system'; readonly content: string }
  | { readonly role: 'user'; readonly content: string | readonly ChatContentPart[] }
  | { readonly role: 'assistant'; readonly content: string | null; readonly tool_calls?: readonly ChatToolCall[] }
  | { readonly role: 'tool'; readonly tool_call_id: string; readonly content: string };

export interface ChatUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cost: number | null;
}

export interface ChatResult {
  readonly text: string;
  readonly usage: ChatUsage | null;
  readonly toolCalls: readonly ChatToolCall[];
  readonly finishReason: string | null;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface ChatRequest {
  readonly key: string | null;
  readonly model: string;
  readonly fetch: Fetch;
  readonly baseUrl: string;
  readonly signal: AbortSignal;
  readonly headers?: Readonly<Record<string, string>>;
  readonly onText: (delta: string) => void;
  // Reasoning some servers stream beside the answer (OpenRouter's reasoning, DeepSeek's reasoning_content).
  readonly onThinking?: (delta: string) => void;
  readonly tools: readonly AgentToolInfo[];
  readonly messages: readonly ChatMessage[];
}

export class ChatError extends Error {
  constructor(readonly status: number | null, message: string) {
    super(message);
  }
}

export function chatTools(tools: readonly AgentToolInfo[]) {
  return tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.inputSchema } }));
}

// Splits a server-sent event stream into its data payloads. Comment lines (": OPENROUTER
// PROCESSING") keep the connection alive and are not data.
export class SseParser {
  private buffer = '';
  private data: string[] = [];

  push(chunk: string): string[] {
    this.buffer += chunk;
    const events: string[] = [];
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) {
        if (this.data.length) events.push(this.data.join('\n'));
        this.data = [];
      } else if (line.startsWith('data:')) {
        this.data.push(line.slice(5).replace(/^ /, ''));
      }
    }
    return events;
  }

  end(): string[] {
    const events = this.push('\n\n');
    this.buffer = '';
    return events;
  }
}

interface PartialCall {
  id: string;
  name: string;
  arguments: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

function errorMessage(body: unknown, status: number | null): string {
  const error = isObject(body) && isObject(body.error) ? body.error : null;
  const message = error && typeof error.message === 'string' ? error.message : null;
  if (status === 401) return `The provider refused the API key${message ? `: ${message}` : '.'}`;
  if (status === 402) return `The account is out of credits${message ? `: ${message}` : '.'}`;
  if (status === 429) return `The provider is rate limiting requests${message ? `: ${message}` : '.'} Try again shortly.`;
  return message ?? (status ? `The provider answered ${status}.` : 'The provider sent an error.');
}

function readUsage(value: unknown): ChatUsage | null {
  if (!isObject(value)) return null;
  const number = (field: unknown) => typeof field === 'number' && Number.isFinite(field) ? field : null;
  return { inputTokens: number(value.prompt_tokens) ?? 0, outputTokens: number(value.completion_tokens) ?? 0, cost: number(value.cost) };
}

// One streamed completion. Tool-call fragments arrive keyed by index: the first carries the id and
// name, later ones append to the arguments.
export async function streamChat(request: ChatRequest): Promise<ChatResult> {
  const response = await request.fetch(`${request.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    signal: request.signal,
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(request.key ? { Authorization: `Bearer ${request.key}` } : {}), ...request.headers },
    body: JSON.stringify({ model: request.model, stream: true, messages: request.messages, ...(request.tools.length ? { tools: chatTools(request.tools), tool_choice: 'auto' } : {}) }),
  });
  if (!response.ok || !response.body) {
    let body: unknown = null;
    try { body = await response.json(); } catch { /* the status says enough */ }
    throw new ChatError(response.status, errorMessage(body, response.status));
  }
  const calls = new Map<number, PartialCall>();
  const parser = new SseParser();
  const decoder = new TextDecoder();
  let text = '';
  let usage: ChatUsage | null = null;
  let finishReason: string | null = null;
  const take = (payload: string) => {
    if (payload === '[DONE]') return;
    let chunk: unknown;
    try { chunk = JSON.parse(payload); } catch { return; }
    if (!isObject(chunk)) return;
    if (isObject(chunk.error)) throw new ChatError(null, errorMessage(chunk, null));
    usage = readUsage(chunk.usage) ?? usage;
    const choice = Array.isArray(chunk.choices) && isObject(chunk.choices[0]) ? chunk.choices[0] : null;
    if (!choice) return;
    if (typeof choice.finish_reason === 'string') finishReason = choice.finish_reason;
    const delta = isObject(choice.delta) ? choice.delta : {};
    const reasoning = typeof delta.reasoning === 'string' ? delta.reasoning : typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';
    if (reasoning) request.onThinking?.(reasoning);
    if (typeof delta.content === 'string' && delta.content) {
      text += delta.content;
      request.onText(delta.content);
    }
    for (const fragment of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      if (!isObject(fragment)) continue;
      const index = typeof fragment.index === 'number' ? fragment.index : calls.size;
      const call = calls.get(index) ?? { id: '', name: '', arguments: '' };
      const fn = isObject(fragment.function) ? fragment.function : {};
      if (typeof fragment.id === 'string' && fragment.id) call.id = fragment.id;
      if (typeof fn.name === 'string') call.name += fn.name;
      if (typeof fn.arguments === 'string') call.arguments += fn.arguments;
      calls.set(index, call);
    }
  };
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const payload of parser.push(decoder.decode(value, { stream: true }))) take(payload);
  }
  for (const payload of parser.end()) take(payload);
  const toolCalls = [...calls.entries()].sort(([left], [right]) => left - right).map(([index, call]): ChatToolCall => ({
    id: call.id || `call_${index}`,
    type: 'function',
    function: { name: call.name, arguments: call.arguments || '{}' },
  }));
  return { text, usage, toolCalls, finishReason };
}
