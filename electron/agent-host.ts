import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  agentCliProtocol, agentName, agentProvider, agentProviders, agentTools, agentToolSetNames, isAgentProviderKey, isOfferedByDefault, suggestedAgents, type AgentToolSet,
  type AgentAccount, type AgentCliProtocol, type AgentConversation, type AgentEvents, type AgentHistoryEntry, type AgentMethod, type AgentMethods, type AgentModel, type AgentProviderKey, type AgentSettings, type AgentToolCall, type AgentToolName, type AgentView,
} from '../shared/agent';
import type { PasswordCipher } from './account-registry';
import { streamChat, type Fetch } from './agent-chat';
import { AcpAgent, agentEnvironment, claudeAccount, ClaudeCodeAgent, CodexAgent, findExecutable, splitCommand, type CliAgent, type CliAgentConfig, type StdioMcpServer } from './agent-cli';
import { bridgeTokenVariable, bridgeUrlVariable } from './agent-mcp-stdio';
import { AgentSession, demoRunInstructions, KEPT_WAKES, panelInstructions, runInstructions, type SavedConversation, type TurnDriver } from './agent-loop';
import { AgentMcpServer, agentMcpPath } from './agent-mcp';
import { fetchModels, preferredModel, signInWithOpenRouter } from './agent-openrouter';

const MODELS_TTL_MS = 10 * 60_000;
const HISTORY_LIMIT = 200;
const attribution = { 'HTTP-Referer': 'https://github.com/cyenite/OpenTerm', 'X-Title': 'OpenTerm' };

interface Stored {
  readonly baseUrl: string;
  readonly provider: AgentProviderKey;
  readonly isEncrypted: boolean;
  readonly keys: Partial<Record<AgentProviderKey, string>>;
  readonly models: Partial<Record<AgentProviderKey, string>>;
  readonly commands: Partial<Record<AgentProviderKey, string>>;
}

export interface UnattendedDriver {
  readonly driver: TurnDriver;
  readonly label: string;
  readonly dispose: () => void;
}

export interface AgentHostDeps {
  readonly file: string;
  readonly fetch: Fetch;
  readonly cipher: PasswordCipher;
  readonly workDir: string;
  readonly version: string;
  readonly send: <E extends keyof AgentEvents>(event: E, data: AgentEvents[E]) => void;
  readonly journal: (message: string) => void;
  readonly callTool: (call: AgentToolCall) => Promise<unknown>;
  readonly openExternal: (url: string) => Promise<void> | void;
  readonly environment?: () => Promise<NodeJS.ProcessEnv>;
  // How to run the stdio bridge (agent-mcp-stdio.js): the app's own binary as Node.
  readonly bridge?: { readonly command: string; readonly script: string; readonly env: Readonly<Record<string, string>> };
  readonly createCliAgent?: (protocol: AgentCliProtocol, config: CliAgentConfig) => CliAgent;
  // Asks a CLI agent whether it is signed in; replaced in tests.
  readonly account?: (provider: AgentProviderKey, command: string, env: NodeJS.ProcessEnv) => Promise<AgentAccount | null>;
}

const cliAccount = (provider: AgentProviderKey, command: string, env: NodeJS.ProcessEnv): Promise<AgentAccount | null> => (provider === 'claudeCode' ? claudeAccount(command, env) : Promise.resolve(null));

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const defaults: Stored = { provider: 'openrouter', baseUrl: agentProvider('custom').baseUrl, isEncrypted: false, keys: {}, models: {}, commands: {} };

function restore(value: unknown): Stored {
  if (!isObject(value)) return defaults;
  const strings = (field: unknown) => Object.fromEntries(Object.entries(isObject(field) ? field : {}).filter(([key, item]) => isAgentProviderKey(key) && typeof item === 'string' && item));
  return {
    provider: isAgentProviderKey(value.provider) ? value.provider : defaults.provider,
    baseUrl: typeof value.baseUrl === 'string' && value.baseUrl ? value.baseUrl : defaults.baseUrl,
    isEncrypted: value.isEncrypted === true,
    keys: strings(value.keys),
    models: strings(value.models),
    commands: strings(value.commands),
  };
}

function createCliAgent(protocol: AgentCliProtocol, config: CliAgentConfig): CliAgent {
  if (protocol === 'claudeCode') return new ClaudeCodeAgent(config);
  if (protocol === 'codex') return new CodexAgent(config);
  return new AcpAgent(config);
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
  private cli: { key: string; agent: CliAgent } | null = null;
  private wakes = 0;
  private resolved: { command: string; path: string | null } | null = null;
  private installed: Partial<Record<AgentProviderKey, string>> = {};
  private account: { provider: AgentProviderKey; path: string; value: AgentAccount | null } | null = null;
  private reported: { command: string; name: string } | null = null;
  // No settings were saved yet: the provider shown is the app's suggestion until the person acts.
  private isFresh = false;
  private isSuggested = false;
  private readonly toolServers = new Map<AgentToolSet, Promise<{ server: AgentMcpServer; url: string; token: string }>>();
  private readonly session: AgentSession;
  private ready: Promise<void> | null = null;
  private readonly modelCache = new Map<string, { models: AgentModel[]; time: number }>();

  constructor(private readonly deps: AgentHostDeps) {
    this.session = new AgentSession({ callTool: deps.callTool, emit: (conversation) => deps.send('conversation', conversation), onTurnEnd: () => void this.saveConversation() });
  }

  // Safe to call more than once; every request waits for it, so the window may ask before it is done.
  init(): Promise<void> {
    this.ready ??= this.load();
    return this.ready;
  }

  private async load(): Promise<void> {
    try {
      this.stored = restore(JSON.parse(await fs.readFile(this.deps.file, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') this.isFresh = true;
      else this.deps.journal('AI agent settings could not be read and were reset.');
    }
    await this.resolveCommand().catch((error: Error) => this.deps.journal(`The agent's command could not be looked up: ${error.message}`));
    this.suggest();
    await this.resolveCommand().catch(() => undefined);
    void this.checkAccount();
  }

  // On first run an agent already installed on this computer is offered instead of the default,
  // which needs a key. Nothing is saved, and setup asks before it is used.
  private suggest(): void {
    if (!this.isFresh) return;
    const found = suggestedAgents.find((key) => this.installed[key]);
    if (!found) return;
    this.stored = { ...this.stored, provider: found };
    this.isSuggested = true;
  }

  // The chosen CLI agent's sign-in, asked in the background: the view goes out again when it is known.
  private async checkAccount(): Promise<void> {
    const { provider } = this.stored;
    const command = this.resolved?.path;
    if (!command || agentProvider(provider).kind !== 'cli') {
      this.account = null;
      return;
    }
    const env = await (this.deps.environment ?? agentEnvironment)();
    const value = await (this.deps.account ?? cliAccount)(provider, command, env).catch(() => null);
    if (this.stored.provider !== provider || this.resolved?.path !== command) return;
    this.account = { provider, path: command, value };
    this.deps.send('view', this.view());
  }

  shutdown(): void {
    this.session.stop();
    this.signInAbort?.abort();
    this.cli?.agent.dispose();
    this.cli = null;
    for (const server of this.toolServers.values()) void server.then(({ server: open }) => open.close());
    this.toolServers.clear();
  }

  view(): AgentView {
    const { provider } = this.stored;
    const settings = this.settings();
    return {
      settings,
      hasKey: !!this.stored.keys[provider],
      canEncrypt: this.deps.cipher.canEncrypt(),
      isSigningIn: this.isSigningIn,
      commandPath: this.resolved?.command === settings.command ? this.resolved.path : null,
      installed: this.installed,
      account: this.account?.provider === provider ? this.account.value : null,
      reportedName: this.reportedName(),
      isSuggested: this.isSuggested,
    };
  }

  private reportedName(): string | null {
    const { provider, command } = this.settings();
    return provider === 'acp' && this.reported?.command === command ? this.reported.name : null;
  }

  // An ACP agent names itself as it starts; the panel's bar takes the name from then on.
  private nameReporter(command: string): (name: string) => void {
    return (name) => {
      if (this.reported?.command === command && this.reported.name === name) return;
      this.reported = { command, name };
      this.deps.send('view', this.view());
    };
  }

  async handle<M extends AgentMethod>(method: M, params: AgentMethods[M][0]): Promise<AgentMethods[M][1]> {
    await this.init();
    const input = (isObject(params) ? params : {}) as Record<string, unknown>;
    switch (method) {
      case 'agent.view': return this.view() as AgentMethods[M][1];
      case 'agent.conversation': return this.session.view() as AgentMethods[M][1];
      case 'agent.configure': return await this.configure(input) as AgentMethods[M][1];
      case 'agent.check': return await this.check() as AgentMethods[M][1];
      case 'agent.saveKey': return await this.saveKey(typeof input.key === 'string' ? input.key : '') as AgentMethods[M][1];
      case 'agent.forgetKey': return await this.saveKey(null) as AgentMethods[M][1];
      case 'agent.signIn': return await this.signIn() as AgentMethods[M][1];
      case 'agent.models': return await this.models() as AgentMethods[M][1];
      case 'agent.send': return await this.send(typeof input.text === 'string' ? input.text : '', typeof input.chartId === 'string' ? input.chartId : undefined, input.isWake === true, input.isDemo === true) as AgentMethods[M][1];
      case 'agent.stop': return this.session.stop() as AgentMethods[M][1];
      case 'agent.reset': return this.reset() as AgentMethods[M][1];
      case 'agent.history': return await this.history() as AgentMethods[M][1];
      case 'agent.open': return await this.open(typeof input.id === 'string' ? input.id : '') as AgentMethods[M][1];
      case 'agent.forget': return await this.forget(typeof input.id === 'string' ? input.id : '') as AgentMethods[M][1];
      default: throw new Error(`Unknown agent request ${String(method)}.`);
    }
  }

  private settings(): AgentSettings {
    const { provider, baseUrl, models, commands } = this.stored;
    const info = agentProvider(provider);
    return { provider, model: models[provider] ?? '', baseUrl: provider === 'custom' ? baseUrl : info.baseUrl, command: info.kind === 'cli' ? commands[provider] ?? info.command : '' };
  }

  private key(): string | null {
    return this.storedKey(this.stored.provider);
  }

  // A new provider starts a new conversation: a CLI agent keeps its own context, which the next
  // provider would not have.
  private async configure(input: Record<string, unknown>): Promise<AgentView> {
    if (input.provider !== undefined && !isAgentProviderKey(input.provider)) throw new Error('Unknown provider.');
    const provider = (input.provider as AgentProviderKey | undefined) ?? this.stored.provider;
    const baseUrl = typeof input.baseUrl === 'string' ? checkBaseUrl(input.baseUrl) : this.stored.baseUrl;
    const models = typeof input.model === 'string' ? { ...this.stored.models, [provider]: input.model.trim() } : this.stored.models;
    const commands = typeof input.command === 'string' ? { ...this.stored.commands, [provider]: input.command.trim() } : this.stored.commands;
    if (typeof input.command === 'string' && !splitCommand(input.command).length) throw new Error('Enter the command that starts the agent.');
    const isNewProvider = provider !== this.stored.provider;
    // Any choice, the suggested one included, is the person's from here on.
    this.isSuggested = false;
    this.isFresh = false;
    await this.save({ ...this.stored, provider, baseUrl, models, commands });
    if (isNewProvider && !this.session.view().isRunning) this.reset();
    await this.resolveCommand();
    if (isNewProvider || typeof input.command === 'string') this.account = null;
    void this.checkAccount();
    return this.view();
  }

  private async check(): Promise<AgentView> {
    await this.resolveCommand();
    await this.checkAccount();
    return this.view();
  }

  private reset(): AgentConversation {
    this.cli?.agent.dispose();
    this.cli = null;
    return this.session.reset();
  }

  private historyDir(): string {
    return path.join(path.dirname(this.deps.file), 'agent-conversations');
  }

  private conversationFile(id: string): string {
    if (!/^[\w-]+$/.test(id)) throw new Error('That conversation does not exist.');
    return path.join(this.historyDir(), `${id}.json`);
  }

  // The model names an API agent well enough; a CLI agent is named first, then its model.
  private agentLabel(): string {
    const { provider, model, command } = this.settings();
    const name = agentName(provider, command, this.reportedName());
    if (!model) return name;
    return agentProvider(provider).kind === 'cli' ? `${name} · ${model}` : model;
  }

  // Saved after every turn, so a closed app loses at most the reply in progress.
  private async saveConversation(): Promise<void> {
    const saved = this.session.saved();
    if (!saved.conversation.messages.length) return;
    try {
      await fs.mkdir(this.historyDir(), { recursive: true });
      const record = { agent: this.agentLabel(), updatedAt: Date.now(), ...saved };
      await fs.writeFile(this.conversationFile(saved.conversation.id), JSON.stringify(record), { mode: 0o600 });
    } catch (error) {
      this.deps.journal(`The conversation could not be saved: ${(error as Error).message}`);
    }
  }

  private async history(): Promise<AgentHistoryEntry[]> {
    let names: string[] = [];
    try { names = (await fs.readdir(this.historyDir())).filter((name) => name.endsWith('.json')); } catch { return []; }
    const entries = await Promise.all(names.map(async (name): Promise<AgentHistoryEntry | null> => {
      try {
        const record = JSON.parse(await fs.readFile(path.join(this.historyDir(), name), 'utf8')) as { agent?: unknown; updatedAt?: unknown; conversation?: AgentConversation };
        const conversation = record.conversation;
        if (!conversation || typeof conversation.id !== 'string' || !Array.isArray(conversation.messages)) return null;
        return {
          id: conversation.id,
          title: conversation.title || conversation.messages.find((message) => message.role === 'user')?.text.slice(0, 80) || 'Conversation',
          agent: typeof record.agent === 'string' ? record.agent : '',
          updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
          messageCount: conversation.messages.length,
          cost: conversation.usage?.cost ?? null,
        };
      } catch {
        return null;
      }
    }));
    return entries.filter((entry): entry is AgentHistoryEntry => entry !== null).sort((left, right) => right.updatedAt - left.updatedAt).slice(0, HISTORY_LIMIT);
  }

  private async open(id: string): Promise<AgentConversation> {
    if (this.session.view().isRunning) throw new Error('Stop the agent before opening another conversation.');
    let saved: SavedConversation;
    try {
      saved = JSON.parse(await fs.readFile(this.conversationFile(id), 'utf8')) as SavedConversation;
    } catch {
      throw new Error('That conversation could not be read.');
    }
    if (!saved.conversation || !Array.isArray(saved.conversation.messages) || !Array.isArray(saved.history)) throw new Error('That conversation could not be read.');
    this.cli?.agent.dispose();
    this.cli = null;
    return this.session.restore(saved);
  }

  private async forget(id: string): Promise<AgentHistoryEntry[]> {
    await fs.rm(this.conversationFile(id), { force: true });
    if (this.session.view().id === id && !this.session.view().isRunning) this.reset();
    return this.history();
  }

  private async resolveCommand(): Promise<void> {
    const env = await (this.deps.environment ?? agentEnvironment)();
    await this.resolveInstalled(env);
    const { command } = this.settings();
    if (!command) {
      this.resolved = null;
      return;
    }
    this.resolved = { command, path: await findExecutable(splitCommand(command)[0] ?? '', env) };
  }

  private async resolveInstalled(env: NodeJS.ProcessEnv): Promise<void> {
    const found = await Promise.all(agentProviders.filter((info) => info.kind === 'cli').map(async (info) => {
      const command = this.stored.commands[info.key] ?? info.command;
      return [info.key, await findExecutable(splitCommand(command)[0] ?? '', env)] as const;
    }));
    this.installed = Object.fromEntries(found.flatMap(([key, location]) => (location ? [[key, location]] : [])));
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
    if (agentProvider(provider).kind === 'cli') return [];
    const cacheKey = `${provider}|${baseUrl}`;
    const cached = this.modelCache.get(cacheKey);
    if (cached && Date.now() - cached.time < MODELS_TTL_MS) return cached.models;
    const models = await fetchModels(this.deps.fetch, baseUrl, this.key(), provider === 'openrouter');
    this.modelCache.set(cacheKey, { models, time: Date.now() });
    return models;
  }

  // CLI agents reach the charts through MCP. This server is the app's own: loopback, a random port
  // and a fresh token each run, never written down, and every call shows under the running reply.
  // A backtest run's wakes and a demo run's each get a server of their own, offering that run's tools.
  private toolEndpoint(set: AgentToolSet = 'panel'): Promise<{ url: string; token: string }> {
    const known = this.toolServers.get(set);
    if (known) return known;
    const names = agentToolSetNames(set);
    const started = (async () => {
      const token = randomBytes(32).toString('base64url');
      const server = new AgentMcpServer({ token, version: this.deps.version, ...(names ? { tools: names } : {}), call: (call) => this.session.trackTool(call, () => this.deps.callTool(call)) });
      const port = await server.listen(0);
      return { server, url: `http://127.0.0.1:${port}${agentMcpPath}`, token };
    })().catch((error: Error) => {
      this.toolServers.delete(set);
      throw new Error(`The chart tools could not be offered to the agent: ${error.message}`);
    });
    this.toolServers.set(set, started);
    return started;
  }

  // The panel and a run's wakes keep apart CLI sessions: a wake gets the run's tools and instructions.
  private async cliDriver(protocol: AgentCliProtocol, set: AgentToolSet = 'panel'): Promise<TurnDriver> {
    const { command, model, provider } = this.settings();
    await this.resolveCommand();
    const resolved = this.resolved?.path;
    if (!resolved) throw new Error(`"${splitCommand(command)[0] ?? command}" was not found. Install ${agentName(provider, command)}, or enter the full path to it in the agent settings.`);
    const key = `${provider}|${command}|${model}|${set}`;
    if (this.cli?.key !== key) {
      this.cli?.agent.dispose();
      await fs.mkdir(this.deps.workDir, { recursive: true });
      const endpoint = await this.toolEndpoint(set);
      const config: CliAgentConfig = {
        cwd: this.deps.workDir,
        mcp: { ...endpoint, ...(protocol === 'acp' ? { stdio: await this.stdioBridge(endpoint) } : {}) },
        env: await (this.deps.environment ?? agentEnvironment)(),
        model,
        argv: [resolved, ...splitCommand(command).slice(1)],
        instructions: set === 'demo' ? demoRunInstructions : set === 'run' ? runInstructions : panelInstructions,
        onName: this.nameReporter(command),
      };
      this.cli = { key, agent: (this.deps.createCliAgent ?? createCliAgent)(protocol, config) };
    }
    return { kind: 'cli', run: this.cli.agent.run };
  }

  // The script lives in the app archive, which an outside process cannot read, so a copy is written
  // to the agents' folder. The token travels in the environment, never on the command line.
  private async stdioBridge(endpoint: { url: string; token: string }): Promise<StdioMcpServer | undefined> {
    const bridge = this.deps.bridge;
    if (!bridge) return undefined;
    const dir = path.join(this.deps.workDir, '.openterm5');
    const script = path.join(dir, 'mcp-bridge.cjs');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(script, await fs.readFile(bridge.script));
    return { command: bridge.command, args: [script], env: { ...bridge.env, [bridgeUrlVariable]: endpoint.url, [bridgeTokenVariable]: endpoint.token } };
  }

  // A driver for one unattended session the app runs, on the agent's current provider and model,
  // offering `tools` only. A CLI agent gets its own process and its own MCP server, with calls shown
  // through `track` and run by `call` (the window's tools unless given).
  async unattendedDriver(track: (call: AgentToolCall, run: () => Promise<unknown>) => Promise<unknown>, tools: readonly AgentToolName[], options: { instructions: string; call?: (call: AgentToolCall) => Promise<unknown> }): Promise<UnattendedDriver> {
    await this.init();
    const label = this.agentLabel();
    const protocol = agentCliProtocol(this.stored.provider);
    if (!protocol) return { driver: await this.chatDriver(tools), label, dispose: () => undefined };
    const { command, model, provider } = this.settings();
    await this.resolveCommand();
    const resolved = this.resolved?.path;
    if (!resolved) throw new Error(`"${splitCommand(command)[0] ?? command}" was not found. Install ${agentName(provider, command)}, or enter the full path to it in the agent settings.`);
    await fs.mkdir(this.deps.workDir, { recursive: true });
    const token = randomBytes(32).toString('base64url');
    const run = options.call ?? this.deps.callTool;
    const server = new AgentMcpServer({ token, version: this.deps.version, tools, call: (call) => track(call, () => run(call)) });
    const endpoint = { url: `http://127.0.0.1:${await server.listen(0)}${agentMcpPath}`, token };
    const config: CliAgentConfig = {
      cwd: this.deps.workDir,
      mcp: { ...endpoint, ...(protocol === 'acp' ? { stdio: await this.stdioBridge(endpoint) } : {}) },
      env: await (this.deps.environment ?? agentEnvironment)(),
      model,
      argv: [resolved, ...splitCommand(command).slice(1)],
      instructions: options.instructions,
      onName: this.nameReporter(command),
    };
    const agent = (this.deps.createCliAgent ?? createCliAgent)(protocol, config);
    return { driver: { kind: 'cli', run: agent.run }, label, dispose: () => { agent.dispose(); void server.close(); } };
  }

  private async chatDriver(names: readonly AgentToolName[] | null = null): Promise<TurnDriver> {
    const provider = agentProvider(this.stored.provider);
    const key = this.key();
    if (provider.isKeyRequired && !key) throw new Error(`Connect ${provider.label} first: sign in, or paste an API key.`);
    let { model } = this.settings();
    const { baseUrl } = this.settings();
    if (!model) {
      model = preferredModel(await this.models()) ?? '';
      if (!model) throw new Error('The server lists no models. Choose one in the agent settings.');
      await this.save({ ...this.stored, models: { ...this.stored.models, [this.stored.provider]: model } });
      this.deps.send('view', this.view());
    }
    const headers = this.stored.provider === 'openrouter' ? attribution : {};
    // A screenshot sent to a model that cannot see images fails the whole request, so the tool is
    // only offered when the provider says the model takes images.
    const hasVision = (await this.models().catch(() => [])).find((candidate) => candidate.id === model)?.hasVision === true;
    const tools = agentTools.filter((tool) => (tool.name !== 'chart_screenshot' || hasVision) && (names ? names.includes(tool.name) : isOfferedByDefault(tool.name)));
    return { kind: 'chat', chat: (messages, signal, onText, onThinking) => streamChat({ fetch: this.deps.fetch, baseUrl, key, model, messages, tools, signal, onText, ...(onThinking ? { onThinking } : {}), headers }) };
  }

  private async send(text: string, chartId: string | undefined, isWake = false, isDemo = false): Promise<AgentConversation> {
    if (this.session.view().isRunning) throw new Error('The agent is still answering; stop it first.');
    if (!text.trim()) throw new Error('Type a message first.');
    const protocol = agentCliProtocol(this.stored.provider);
    // A CLI agent resends its whole session each turn, so a long run starts it afresh every few wakes,
    // with the recent story as the earlier conversation.
    if (isWake && protocol && ++this.wakes % KEPT_WAKES === 0) {
      this.cli?.agent.dispose();
      this.cli = null;
    }
    const isFreshCli = !!protocol && !this.cli;
    const set: AgentToolSet = isWake ? (isDemo ? 'demo' : 'run') : 'panel';
    const driver = protocol ? await this.cliDriver(protocol, set) : await this.chatDriver(agentToolSetNames(set));
    let context: string;
    try {
      context = chartContext(await this.deps.callTool({ name: 'chart_state', args: chartId ? { chartId } : {} }));
    } catch (error) {
      context = `The chart could not be read: ${(error as Error).message}`;
    }
    // A CLI agent keeps its own memory; after a reopen or a change of agent it needs the story so far.
    if (protocol && isFreshCli && this.session.view().messages.length) context = `<earlier_conversation>\n${this.session.transcript()}\n</earlier_conversation>\n${context}`;
    const turn = this.session.send(text, context, driver, this.agentLabel(), isWake ? 'wake' : undefined);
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
