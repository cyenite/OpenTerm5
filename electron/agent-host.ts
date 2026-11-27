import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  agentProvider, agentProviders, agentTools, isAgentProviderKey,
  type AgentConversation, type AgentEvents, type AgentMethod, type AgentMethods, type AgentModel, type AgentProviderKey, type AgentSettings, type AgentToolCall, type AgentView,
} from '../shared/agent';
import type { PasswordCipher } from './account-registry';
import { streamChat, type Fetch } from './agent-chat';
import { AgentSession } from './agent-loop';
import { fetchModels, preferredModel, signInWithOpenRouter } from './agent-openrouter';

const MODELS_TTL_MS = 10 * 60_000;
const attribution = { 'HTTP-Referer': 'https://github.com/cyenite/OpenTerm5', 'X-Title': 'OpenTerm5' };

interface Stored {
  readonly baseUrl: string;
  readonly provider: AgentProviderKey;
  readonly isEncrypted: boolean;
  readonly keys: Partial<Record<AgentProviderKey, string>>;
  readonly models: Partial<Record<AgentProviderKey, string>>;
}

export interface AgentHostDeps {
  readonly file: string;
  readonly fetch: Fetch;
  readonly cipher: PasswordCipher;
  readonly send: <E extends keyof AgentEvents>(event: E, data: AgentEvents[E]) => void;
  readonly journal: (message: string) => void;
  readonly callTool: (call: AgentToolCall) => Promise<unknown>;
  readonly openExternal: (url: string) => Promise<void> | void;
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const defaults: Stored = { provider: 'openrouter', baseUrl: agentProvider('custom').baseUrl, isEncrypted: false, keys: {}, models: {} };

function restore(value: unknown): Stored {
  if (!isObject(value)) return defaults;
  const strings = (field: unknown) => Object.fromEntries(Object.entries(isObject(field) ? field : {}).filter(([key, item]) => isAgentProviderKey(key) && typeof item === 'string' && item));
  return {
    provider: isAgentProviderKey(value.provider) ? value.provider : defaults.provider,
    baseUrl: typeof value.baseUrl === 'string' && value.baseUrl ? value.baseUrl : defaults.baseUrl,
    isEncrypted: value.isEncrypted === true,
    keys: strings(value.keys),
    models: strings(value.models),
  };
}

export function checkBaseUrl(value: string): string {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error('The server address must be a full URL, such as http://localhost:11434/v1.'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The server address must start with http:// or https://.');
  return url.toString().replace(/\/+$/, '');
}

// What the model is told about the chart with each message: what is on screen, without the
// drawing list (chart_state gives that when it matters).
export function chartContext(state: unknown): string {
  if (!isObject(state)) return 'No chart is open.';
  const drawings = Array.isArray(state.drawings) ? state.drawings.filter(isObject) : [];
  const chart = isObject(state.chart) ? state.chart : {};
  const layout = Array.isArray(state.layout) ? state.layout.filter((item) => isObject(item) && item.id !== chart.id) : [];
  return JSON.stringify({
    chart: state.chart,
    visibleRange: state.visibleRange,
    lastBar: state.lastBar,
    loadedBars: state.loadedBars,
    indicators: state.indicators,
    drawings: { agent: drawings.filter((drawing) => drawing.isAgent === true).length, user: drawings.filter((drawing) => drawing.isAgent !== true).length },
    ...(layout.length ? { otherCharts: layout } : {}),
  });
}

export class AgentHost {
  private stored: Stored = defaults;
  private isSigningIn = false;
  private signInAbort: AbortController | null = null;
  private readonly session: AgentSession;
  private readonly modelCache = new Map<string, { models: AgentModel[]; time: number }>();

  constructor(private readonly deps: AgentHostDeps) {
    this.session = new AgentSession({ callTool: deps.callTool, emit: (conversation) => deps.send('conversation', conversation) });
  }

  async init(): Promise<void> {
    try {
      this.stored = restore(JSON.parse(await fs.readFile(this.deps.file, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.deps.journal('AI agent settings could not be read and were reset.');
    }
  }

  shutdown(): void {
    this.session.stop();
    this.signInAbort?.abort();
  }

  view(): AgentView {
    const { provider } = this.stored;
    return {
      settings: this.settings(),
      hasKey: !!this.stored.keys[provider],
      canEncrypt: this.deps.cipher.canEncrypt(),
      isSigningIn: this.isSigningIn,
    };
  }

  async handle<M extends AgentMethod>(method: M, params: AgentMethods[M][0]): Promise<AgentMethods[M][1]> {
    const input = (isObject(params) ? params : {}) as Record<string, unknown>;
    switch (method) {
      case 'agent.view': return this.view() as AgentMethods[M][1];
      case 'agent.conversation': return this.session.view() as AgentMethods[M][1];
      case 'agent.configure': return await this.configure(input) as AgentMethods[M][1];
      case 'agent.saveKey': return await this.saveKey(typeof input.key === 'string' ? input.key : '') as AgentMethods[M][1];
      case 'agent.forgetKey': return await this.saveKey(null) as AgentMethods[M][1];
      case 'agent.signIn': return await this.signIn() as AgentMethods[M][1];
      case 'agent.models': return await this.models() as AgentMethods[M][1];
      case 'agent.send': return await this.send(typeof input.text === 'string' ? input.text : '', typeof input.chartId === 'string' ? input.chartId : undefined) as AgentMethods[M][1];
      case 'agent.stop': return this.session.stop() as AgentMethods[M][1];
      case 'agent.reset': return this.session.reset() as AgentMethods[M][1];
      default: throw new Error(`Unknown agent request ${String(method)}.`);
    }
  }

  private settings(): AgentSettings {
    const { provider, baseUrl, models } = this.stored;
    return { provider, model: models[provider] ?? '', baseUrl: provider === 'custom' ? baseUrl : agentProvider(provider).baseUrl };
  }

  private key(): string | null {
    return this.storedKey(this.stored.provider);
  }

  private async configure(input: Record<string, unknown>): Promise<AgentView> {
    if (input.provider !== undefined && !isAgentProviderKey(input.provider)) throw new Error('Unknown provider.');
    const provider = (input.provider as AgentProviderKey | undefined) ?? this.stored.provider;
    const baseUrl = typeof input.baseUrl === 'string' ? checkBaseUrl(input.baseUrl) : this.stored.baseUrl;
    const models = typeof input.model === 'string' ? { ...this.stored.models, [provider]: input.model.trim() } : this.stored.models;
    await this.save({ ...this.stored, provider, baseUrl, models });
    return this.view();
  }

  // Keys stay encrypted with the system keyring when it is there; without one they are saved as
  // plain text, as webhook secrets are, and the panel says so.
  private async saveKey(key: string | null): Promise<AgentView> {
    const trimmed = key?.trim() ?? '';
    if (key !== null && !trimmed) throw new Error('Paste an API key first.');
    const isEncrypted = this.deps.cipher.canEncrypt();
    const plain = Object.fromEntries(agentProviders.flatMap(({ key: provider }) => {
      const value = provider === this.stored.provider ? (key === null ? null : trimmed) : this.storedKey(provider);
      return value ? [[provider, value]] : [];
    }));
    const keys = Object.fromEntries(Object.entries(plain).map(([provider, value]) => [provider, isEncrypted ? this.deps.cipher.encrypt(value) : value]));
    this.modelCache.clear();
    await this.save({ ...this.stored, keys, isEncrypted });
    return this.view();
  }

  private storedKey(provider: AgentProviderKey): string | null {
    const stored = this.stored.keys[provider];
    if (!stored) return null;
    return this.stored.isEncrypted ? this.deps.cipher.decrypt(stored) : stored;
  }

  private async signIn(): Promise<AgentView> {
    if (this.stored.provider !== 'openrouter') throw new Error('Sign-in is for OpenRouter; a custom server takes an API key, if it needs one.');
    if (this.isSigningIn) return this.view();
    this.signInAbort = new AbortController();
    this.setSigningIn(true);
    try {
      const key = await signInWithOpenRouter({ fetch: this.deps.fetch, openExternal: this.deps.openExternal, signal: this.signInAbort.signal });
      await this.saveKey(key);
      this.deps.journal('Connected to OpenRouter.');
    } finally {
      this.signInAbort = null;
      this.setSigningIn(false);
    }
    return this.view();
  }

  private setSigningIn(isSigningIn: boolean): void {
    this.isSigningIn = isSigningIn;
    this.deps.send('view', this.view());
  }

  private async models(): Promise<AgentModel[]> {
    const { provider, baseUrl } = this.settings();
    const cacheKey = `${provider}|${baseUrl}`;
    const cached = this.modelCache.get(cacheKey);
    if (cached && Date.now() - cached.time < MODELS_TTL_MS) return cached.models;
    const models = await fetchModels(this.deps.fetch, baseUrl, this.key(), provider === 'openrouter');
    this.modelCache.set(cacheKey, { models, time: Date.now() });
    return models;
  }

  private async send(text: string, chartId: string | undefined): Promise<AgentConversation> {
    if (this.session.view().isRunning) throw new Error('The agent is still answering; stop it first.');
    if (!text.trim()) throw new Error('Type a message first.');
    const provider = agentProvider(this.stored.provider);
    const key = this.key();
    if (provider.isKeyRequired && !key) throw new Error(`Connect ${provider.label} first: sign in, or paste an API key.`);
    let { model, baseUrl } = this.settings();
    if (!model) {
      model = preferredModel(await this.models()) ?? '';
      if (!model) throw new Error('The server lists no models. Choose one in the agent settings.');
      await this.save({ ...this.stored, models: { ...this.stored.models, [this.stored.provider]: model } });
      this.deps.send('view', this.view());
    }
    let context: string;
    try {
      context = chartContext(await this.deps.callTool({ name: 'chart_state', args: chartId ? { chartId } : {} }));
    } catch (error) {
      context = `The chart could not be read: ${(error as Error).message}`;
    }
    const headers = this.stored.provider === 'openrouter' ? attribution : {};
    const turn = this.session.send(text, context, (messages, signal, onText) => streamChat({ fetch: this.deps.fetch, baseUrl, key, model, messages, tools: agentTools, signal, onText, headers }));
    // The reply streams through conversation events; the request only says the turn started.
    turn.catch((error: Error) => this.deps.journal(`AI agent: ${error.message}`));
    return this.session.view();
  }

  private async save(stored: Stored): Promise<void> {
    this.stored = stored;
    await fs.mkdir(path.dirname(this.deps.file), { recursive: true });
    const temporary = `${this.deps.file}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(stored, null, 2), { mode: 0o600 });
    await fs.rename(temporary, this.deps.file);
  }
}
