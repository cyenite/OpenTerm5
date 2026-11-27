// The chart tools an AI agent can call, shared by every way an agent reaches the terminal: the
// local MCP server today, the in-app agent panel later. Declaration order is the order agents
// are shown the tools.

export const agentToolTiers = [
  { key: 'read', label: 'Reads the chart', isReadOnly: true },
  { key: 'chart', label: 'Changes the chart', isReadOnly: false },
] as const;

export type AgentToolTier = (typeof agentToolTiers)[number]['key'];

export interface AgentToolSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, unknown>>;
  readonly required?: readonly string[];
  readonly additionalProperties: false;
}

export interface AgentToolInfo {
  readonly name: string;
  readonly title: string;
  readonly tier: AgentToolTier;
  readonly description: string;
  readonly inputSchema: AgentToolSchema;
}

const chartId = { type: 'string', description: 'A chart id from chart_state. Leave out for the active chart.' };
const time = {
  description: 'Chart time as "YYYY-MM-DD HH:MM" (the clock the chart shows, broker server time for MT5 symbols) or epoch milliseconds. Snapped to the nearest bar open.',
  anyOf: [{ type: 'string' }, { type: 'number' }],
};

export const agentTools = [
  {
    name: 'chart_state',
    title: 'Chart state',
    tier: 'read',
    description: 'The charts in the current layout, and for the active (or given) chart: symbol, timeframe, the visible time range, the last bar, its indicators with their inputs, and its drawings. Start here.',
    inputSchema: { type: 'object', properties: { chartId }, additionalProperties: false },
  },
  {
    name: 'get_bars',
    title: 'Get bars',
    tier: 'read',
    description: 'The most recent bars loaded in a chart as compact rows [time, open, high, low, close, volume], oldest first, with a summary (range, 14-bar ATR, last close). To read another timeframe, call set_timeframe first.',
    inputSchema: {
      type: 'object',
      properties: { chartId, count: { type: 'integer', minimum: 1, maximum: 2000, description: 'How many of the latest bars to return. Default 200.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'find_levels',
    title: 'Find levels',
    tier: 'read',
    description: 'Support and resistance levels where several swing highs or lows cluster within a fraction of ATR, strongest (most touches, then most recent) first. Computed from the chart\'s loaded bars; use these prices instead of reading levels off raw bars.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        strength: { type: 'integer', minimum: 1, maximum: 20, description: 'Bars each side a swing must clear. Default 3; higher finds major levels only.' },
        tolerance: { type: 'number', minimum: 0.05, maximum: 2, description: 'How close swings must be to cluster, as a fraction of the 14-bar ATR. Default 0.25.' },
        limit: { type: 'integer', minimum: 1, maximum: 30, description: 'Most levels to return. Default 8.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'find_swings',
    title: 'Find swings',
    tier: 'read',
    description: 'Confirmed swing highs and lows (pivots) in the chart\'s loaded bars, most recent last: the points to anchor trend lines, channels, Fibonacci and patterns on.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        strength: { type: 'integer', minimum: 1, maximum: 20, description: 'Bars each side a swing must clear. Default 3.' },
        count: { type: 'integer', minimum: 1, maximum: 200, description: 'How many of the latest swings to return. Default 20.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'session_ranges',
    title: 'Session ranges',
    tier: 'read',
    description: 'High, low, first and last bar of the Sydney, Tokyo, London and New York sessions over the last few trading days, on an intraday chart. Session hours follow each city\'s local time.',
    inputSchema: {
      type: 'object',
      properties: { chartId, days: { type: 'integer', minimum: 1, maximum: 10, description: 'Trading days back. Default 3.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'list_indicators',
    title: 'List indicators',
    tier: 'read',
    description: 'Indicators that can be added to a chart (built-in, MetaTrader and imported Pine scripts) whose title or type contains the query, each with its type and inputs.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Part of a title or type, such as "rsi" or "moving average". Leave out to list all, without inputs.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'list_drawing_tools',
    title: 'List drawing tools',
    tier: 'read',
    description: 'Drawing tool types for the draw tool, with how many points each takes and what the points mean.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'set_timeframe',
    title: 'Set timeframe',
    tier: 'chart',
    description: 'Switch a chart to another timeframe and wait for its bars. Accepts MetaTrader ("M15", "H4", "D1") or TradingView ("15", "4h", "1D") names. Charts in the same interval sync group follow.',
    inputSchema: {
      type: 'object',
      properties: { chartId, timeframe: { type: 'string' } },
      required: ['timeframe'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_indicator',
    title: 'Add indicator',
    tier: 'chart',
    description: 'Add an indicator to a chart. Inputs not given keep their defaults. The user can undo it or remove it from the legend.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        type: { type: 'string', description: 'An indicator type from list_indicators.' },
        inputs: { type: 'object', description: 'Input values by input key, from list_indicators.', additionalProperties: { anyOf: [{ type: 'number' }, { type: 'string' }, { type: 'boolean' }] } },
      },
      required: ['type'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_indicator',
    title: 'Remove indicator',
    tier: 'chart',
    description: 'Remove an indicator from a chart by the id chart_state gives it.',
    inputSchema: { type: 'object', properties: { chartId, id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'draw',
    title: 'Draw',
    tier: 'chart',
    description: 'Draw one or more objects on a chart in a single undoable step. Each gets the tool type, its points in order, and optional text and colour. Drawings made here are marked as the agent\'s, so remove_agent_drawings can clear them without touching the user\'s.',
    inputSchema: {
      type: 'object',
      properties: {
        chartId,
        drawings: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', description: 'A tool type from list_drawing_tools, such as "horizontal-line", "trend-line", "rectangle" or "fib-retracement".' },
              points: { type: 'array', minItems: 1, items: { type: 'object', properties: { time, price: { type: 'number' } }, required: ['time', 'price'], additionalProperties: false } },
              text: { type: 'string', description: 'A label, for tools that show text.' },
              color: { type: 'string', description: 'Line colour as #rrggbb.' },
            },
            required: ['type', 'points'],
            additionalProperties: false,
          },
        },
      },
      required: ['drawings'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_agent_drawings',
    title: 'Remove agent drawings',
    tier: 'chart',
    description: 'Remove drawings the agent made on a chart: the given ids, or all of them. Never removes the user\'s own drawings.',
    inputSchema: {
      type: 'object',
      properties: { chartId, ids: { type: 'array', items: { type: 'string' } } },
      additionalProperties: false,
    },
  },
] as const satisfies readonly AgentToolInfo[];

export type AgentToolName = (typeof agentTools)[number]['name'];

export interface AgentToolCall {
  readonly name: AgentToolName;
  readonly args: Readonly<Record<string, unknown>>;
}

export type AgentToolReply = { readonly result: unknown } | { readonly error: string };

export const agentInstructions = [
  'You are connected to OpenTerm5, a desktop trading terminal, and can read and mark up its charts.',
  'Start with chart_state. Read bars with get_bars, and prefer find_levels, find_swings and session_ranges over judging levels by eye; base every number you give on a tool result.',
  'Times are the chart\'s own clock, written "YYYY-MM-DD HH:MM". Show conclusions on the chart with draw; label levels with text where the tool allows.',
  'Drawings you make are marked as yours; remove_agent_drawings clears them. Never ask to remove or change the user\'s own drawings.',
  'These tools cannot place, change or close trades. You give analysis and education, not personal financial advice.',
].join(' ');

// Declaration order is the order the provider picker lists them.
export const agentProviders = [
  {
    key: 'openrouter',
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    isKeyRequired: true,
    description: 'Claude, GPT, Gemini and hundreds more on one account, paid from your own OpenRouter credits.',
  },
  {
    key: 'custom',
    label: 'Local or custom server',
    shortLabel: 'Local / custom',
    baseUrl: 'http://localhost:11434/v1',
    isKeyRequired: false,
    description: 'Any OpenAI-compatible server: Ollama, LM Studio, vLLM or a hosted endpoint. Pick a model that supports tool calling.',
  },
] as const;

export type AgentProviderKey = (typeof agentProviders)[number]['key'];

export function agentProvider(key: AgentProviderKey): (typeof agentProviders)[number] {
  return agentProviders.find((provider) => provider.key === key)!;
}

export const isAgentProviderKey = (value: unknown): value is AgentProviderKey => agentProviders.some((provider) => provider.key === value);

export interface AgentSettings {
  readonly model: string;
  readonly baseUrl: string;
  readonly provider: AgentProviderKey;
}

export interface AgentModel {
  readonly id: string;
  readonly name: string;
  readonly contextLength: number | null;
  // US dollars per million tokens, when the provider says.
  readonly inputPrice: number | null;
  readonly outputPrice: number | null;
}

export interface AgentView {
  readonly settings: AgentSettings;
  readonly hasKey: boolean;
  readonly canEncrypt: boolean;
  readonly isSigningIn: boolean;
}

export const agentToolStates = [
  { key: 'running', label: 'Running' },
  { key: 'done', label: 'Done' },
  { key: 'failed', label: 'Failed' },
] as const;

export type AgentToolState = (typeof agentToolStates)[number]['key'];

export interface AgentToolUse {
  readonly id: string;
  readonly name: string;
  readonly state: AgentToolState;
  readonly args: Readonly<Record<string, unknown>>;
  readonly error: string | null;
  readonly summary: string | null;
  readonly drawingIds: readonly string[];
}

export interface AgentUserMessage {
  readonly id: string;
  readonly role: 'user';
  readonly text: string;
  readonly time: number;
}

export interface AgentReply {
  readonly id: string;
  readonly role: 'assistant';
  readonly text: string;
  readonly time: number;
  readonly tools: readonly AgentToolUse[];
  readonly isStreaming: boolean;
}

export type AgentMessage = AgentUserMessage | AgentReply;

export interface AgentUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  // US dollars; null when the provider reports no cost (local models).
  readonly cost: number | null;
}

export interface AgentConversation {
  readonly id: string;
  readonly usage: AgentUsage;
  readonly error: string | null;
  readonly messages: readonly AgentMessage[];
  readonly isRunning: boolean;
}

export interface AgentMethods {
  'agent.view': [Record<string, never>, AgentView];
  'agent.conversation': [Record<string, never>, AgentConversation];
  'agent.configure': [Partial<AgentSettings>, AgentView];
  'agent.saveKey': [{ key: string }, AgentView];
  'agent.forgetKey': [Record<string, never>, AgentView];
  'agent.signIn': [Record<string, never>, AgentView];
  'agent.models': [Record<string, never>, AgentModel[]];
  'agent.send': [{ text: string; chartId?: string }, AgentConversation];
  'agent.stop': [Record<string, never>, AgentConversation];
  'agent.reset': [Record<string, never>, AgentConversation];
}

export type AgentMethod = keyof AgentMethods;

export interface AgentEvents {
  view: AgentView;
  conversation: AgentConversation;
}

export type AgentEvent = keyof AgentEvents;

export interface AgentApi {
  // Answers the main process's tool calls; one handler per page load.
  serve(handler: (call: AgentToolCall) => Promise<unknown>): void;
  request<M extends AgentMethod>(method: M, params: AgentMethods[M][0]): Promise<AgentMethods[M][1]>;
  on<E extends AgentEvent>(event: E, listener: (data: AgentEvents[E]) => void): () => void;
}

export function isAgentToolName(value: unknown): value is AgentToolName {
  return agentTools.some((tool) => tool.name === value);
}

export function agentToolTier(name: AgentToolName): (typeof agentToolTiers)[number] {
  const tier = agentTools.find((tool) => tool.name === name)!.tier;
  return agentToolTiers.find((candidate) => candidate.key === tier)!;
}
