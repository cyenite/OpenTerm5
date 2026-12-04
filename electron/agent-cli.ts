import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { constants, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { agentTools, type AgentAccount } from '../shared/agent';
import type { ChatUsage } from './agent-chat';
import type { CliTurn } from './agent-loop';

const STDERR_KEEP = 2_000;
const EXIT_GRACE_MS = 2_000;
// Backtest steps and Pine runs can take minutes; the CLIs' own MCP timeouts are shorter by default.
const TOOL_TIMEOUT_SECONDS = 600;
const START_TIMEOUT_MS = 60_000;
const SHELL_PATH_TIMEOUT_MS = 4_000;
export const mcpServerName = 'openterm5';
export const mcpTokenVariable = 'OPENTERM_MCP_TOKEN';
// Codex features that act outside the chart tools. Unknown names are ignored, so the list can name
// features an older or newer Codex does not have.
export const codexDisabledFeatures = ['shell_tool', 'unified_exec', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'apps', 'plugins', 'image_generation', 'multi_agent', 'hooks', 'skill_mcp_dependency_install'] as const;

// A command that serves the chart tools over stdio, for agents that cannot reach an HTTP server.
export interface StdioMcpServer {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export interface CliAgentConfig {
  readonly cwd: string;
  readonly mcp: { readonly url: string; readonly token: string; readonly stdio?: StdioMcpServer };
  readonly env: NodeJS.ProcessEnv;
  readonly model: string;
  readonly argv: readonly string[];
  readonly instructions: string;
  // Told the name an ACP agent gives itself when it starts, where it gives one.
  readonly onName?: (name: string) => void;
}

export interface CliAgent {
  readonly run: CliTurn;
  dispose(): void;
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0;

// A command line as a user types it: words split on spaces, quotes keep spaces in.
export function splitCommand(text: string): string[] {
  const words: string[] = [];
  let word = '';
  let quote: string | null = null;
  let hasWord = false;
  for (const character of text.trim()) {
    if (quote) {
      if (character === quote) quote = null;
      else word += character;
    } else if (character === '"' || character === "'") {
      quote = character;
      hasWord = true;
    } else if (/\s/.test(character)) {
      if (hasWord) words.push(word);
      word = '';
      hasWord = false;
    } else {
      word += character;
      hasWord = true;
    }
  }
  if (hasWord) words.push(word);
  return words;
}

// Apps started from the dock or a desktop launcher get a bare PATH, without the directories a
// terminal adds (~/.local/bin, nvm, Homebrew), so the login shell is asked once for its PATH.
let shellPathPromise: Promise<string> | null = null;

export function shellPath(): Promise<string> {
  if (process.platform === 'win32') return Promise.resolve(process.env.PATH ?? '');
  shellPathPromise ??= new Promise((resolve) => {
    const shell = process.env.SHELL || '/bin/sh';
    execFile(shell, ['-ilc', 'printf "__PATH__%s" "$PATH"'], { timeout: SHELL_PATH_TIMEOUT_MS, encoding: 'utf8' }, (_error, stdout) => {
      resolve(/__PATH__(.*)$/s.exec(stdout ?? '')?.[1]?.trim() ?? '');
    });
  });
  return shellPathPromise;
}

// Node version managers keep globally installed CLIs (Codex, Gemini, OpenCode) in directories of
// their own, which many shell setups add to PATH only for an interactive terminal, and lazily at
// that. The newest Node comes first; the same directory holds the `node` such a CLI runs on.
export async function nodeManagerPaths(home: string): Promise<string[]> {
  const nvm = path.join(home, '.nvm/versions/node');
  const versions = await fs.readdir(nvm).catch(() => [] as string[]);
  const newestFirst = [...versions].sort((first, second) => second.localeCompare(first, undefined, { numeric: true }));
  return [...newestFirst.map((version) => path.join(nvm, version, 'bin')), path.join(home, '.volta/bin'), path.join(home, '.asdf/shims'), path.join(home, '.local/share/pnpm'), path.join(home, '.local/share/mise/shims')];
}

export async function agentEnvironment(): Promise<NodeJS.ProcessEnv> {
  const home = os.homedir();
  const extra = process.platform === 'win32' ? [] : [path.join(home, '.local/bin'), path.join(home, '.claude/local'), path.join(home, '.bun/bin'), path.join(home, '.opencode/bin'), path.join(home, '.npm-global/bin'), ...await nodeManagerPaths(home), '/opt/homebrew/bin', '/usr/local/bin'];
  const parts = [...(process.env.PATH ?? '').split(path.delimiter), ...(await shellPath()).split(path.delimiter), ...extra].filter(Boolean);
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: [...new Set(parts)].join(path.delimiter) };
  // The app's own Electron variables would make a Node-based CLI behave like Electron.
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;
  return env;
}

// npm puts an extensionless sh script for Git Bash next to every .cmd shim; Windows cannot spawn
// it (ENOENT), so only files spawnAgent can start count.
const windowsExtensions = ['.com', '.exe', '.bat', '.cmd'];

function searchExtensions(name: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  if (platform !== 'win32' || windowsExtensions.includes(path.extname(name).toLowerCase())) return [''];
  const listed = (env.PATHEXT ?? '').split(';').map((extension) => extension.toLowerCase()).filter((extension) => windowsExtensions.includes(extension));
  return listed.length ? listed : windowsExtensions;
}

export async function findExecutable(name: string, env: NodeJS.ProcessEnv, platform = process.platform): Promise<string | null> {
  if (!name) return null;
  const extensions = searchExtensions(name, env, platform);
  const candidates = path.isAbsolute(name) || name.includes('/') || name.includes('\\')
    ? extensions.map((extension) => path.resolve(name + extension))
    : (env.PATH ?? '').split(path.delimiter).filter(Boolean).flatMap((directory) => extensions.map((extension) => path.join(directory, name + extension)));
  for (const candidate of candidates) {
    try {
      const stat = await fs.stat(candidate);
      if (!stat.isFile()) continue;
      if (platform !== 'win32') await fs.access(candidate, constants.X_OK);
      return candidate;
    } catch { /* not this one */ }
  }
  return null;
}

// Windows runs npm's .cmd shims only through the shell, which needs every argument quoted.
function spawnAgent(argv: readonly string[], config: CliAgentConfig): ChildProcess {
  const [command, ...args] = argv;
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) {
    const quote = (value: string) => `"${value.replace(/"/g, '\\"')}"`;
    return spawn([command, ...args].map(quote).join(' '), { cwd: config.cwd, env: config.env, shell: true, windowsHide: true });
  }
  return spawn(command, args, { cwd: config.cwd, env: config.env, windowsHide: true });
}

// On Windows a .cmd agent runs under cmd.exe, and killing cmd.exe leaves the agent itself running.
function killAgent(child: ChildProcess, signal?: NodeJS.Signals): void {
  if (process.platform === 'win32' && child.pid !== undefined) {
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }).on('error', () => child.kill());
    return;
  }
  child.kill(signal);
}

function lastLines(text: string): string {
  return text.trim().split('\n').slice(-3).join(' ').slice(-400);
}

interface Run {
  readonly code: number | null;
  readonly stderr: string;
}

// Runs one agent process to the end, handing each stdout line over; Stop kills it.
function runProcess(argv: readonly string[], config: CliAgentConfig, stdin: string, signal: AbortSignal, onLine: (line: string) => void): Promise<Run> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      resolve({ code: null, stderr: '' });
      return;
    }
    const child = spawnAgent(argv, config);
    let stderr = '';
    // SIGTERM first; a CLI that ignores it is killed outright.
    const kill = () => {
      killAgent(child);
      setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killAgent(child, 'SIGKILL'); }, EXIT_GRACE_MS).unref();
    };
    signal.addEventListener('abort', kill, { once: true });
    child.stderr?.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-STDERR_KEEP); });
    createInterface({ input: child.stdout! }).on('line', (line) => { if (line.trim()) onLine(line); });
    child.on('error', (error) => {
      signal.removeEventListener('abort', kill);
      reject(new Error(`${path.basename(argv[0])} could not start: ${error.message}`));
    });
    let isDone = false;
    const finish = (code: number | null) => {
      if (isDone) return;
      isDone = true;
      signal.removeEventListener('abort', kill);
      // A leftover background process may still hold these open; the turn no longer listens.
      child.stdout?.destroy();
      child.stderr?.destroy();
      resolve({ code, stderr });
    };
    child.on('close', finish);
    // A background process the CLI started can hold its output open after it exits, so 'close'
    // may never come; its exit, plus a moment for the last lines, is enough.
    child.on('exit', (code) => { setTimeout(() => finish(code), EXIT_GRACE_MS); });
    child.stdin?.end(stdin);
  });
}

function parseLine(line: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(line) as unknown;
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

// Claude Code's headless mode: one process per turn, continued with --resume. Its built-in tools
// are switched off and only OpenTerm's MCP server is loaded, without the user's own settings, hooks
// or project instructions.
const ACCOUNT_TIMEOUT_MS = 8_000;

// Claude Code says whether it is signed in (`claude auth status`, JSON on stdout, exit 1 when it is
// not). Null when it cannot be asked: an older version, a wrapper script, a timeout.
export function claudeAccount(command: string, env: NodeJS.ProcessEnv): Promise<AgentAccount | null> {
  return new Promise((resolve) => {
    execFile(command, ['auth', 'status', '--json'], { env, timeout: ACCOUNT_TIMEOUT_MS, encoding: 'utf8' }, (_error, stdout) => {
      try {
        const status = JSON.parse(stdout ?? '') as Record<string, unknown>;
        if (typeof status.loggedIn !== 'boolean') return resolve(null);
        resolve({ isSignedIn: status.loggedIn, name: typeof status.email === 'string' ? status.email : null, plan: typeof status.subscriptionType === 'string' ? status.subscriptionType : null });
      } catch {
        resolve(null);
      }
    });
  });
}

export class ClaudeCodeAgent implements CliAgent {
  private sessionId: string | null = null;

  constructor(private readonly config: CliAgentConfig) {}

  readonly run: CliTurn = async (prompt, signal, onText, _onRefused, onThinking) => {
    const { config } = this;
    const dir = path.join(config.cwd, '.openterm5');
    await fs.mkdir(dir, { recursive: true });
    const mcpFile = path.join(dir, 'claude-mcp.json');
    const instructionsFile = path.join(dir, 'instructions.md');
    const servers = { mcpServers: { [mcpServerName]: { type: 'http', url: config.mcp.url, headers: { Authorization: `Bearer ${config.mcp.token}` } } } };
    await fs.writeFile(mcpFile, JSON.stringify(servers), { mode: 0o600 });
    await fs.writeFile(instructionsFile, config.instructions);
    const args = [
      '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--tools', '', '--mcp-config', mcpFile, '--strict-mcp-config', '--allowedTools', `mcp__${mcpServerName}`,
      '--setting-sources', '', '--append-system-prompt-file', instructionsFile,
      ...(config.model ? ['--model', config.model] : []),
      ...(this.sessionId ? ['--resume', this.sessionId] : []),
    ];
    let usage: ChatUsage | null = null;
    let failure: string | null = null;
    let hasText = false;
    let isNewBlock = false;
    const { code, stderr } = await runProcess([...config.argv, ...args], { ...config, env: { ...config.env, MCP_TOOL_TIMEOUT: String(TOOL_TIMEOUT_SECONDS * 1000) } }, prompt, signal, (line) => {
      const event = parseLine(line);
      if (!event) return;
      if (event.type === 'system' && event.subtype === 'init' && typeof event.session_id === 'string') this.sessionId = event.session_id;
      if (event.type === 'stream_event' && isObject(event.event)) {
        const stream = event.event;
        if (stream.type === 'content_block_start' && isObject(stream.content_block) && stream.content_block.type === 'text') isNewBlock = true;
        // Headless Claude Code sends its thinking blocks with the text withheld; any text it does send is shown.
        if (stream.type === 'content_block_delta' && isObject(stream.delta) && stream.delta.type === 'thinking_delta' && typeof stream.delta.thinking === 'string') onThinking?.(stream.delta.thinking);
        if (stream.type === 'content_block_delta' && isObject(stream.delta) && stream.delta.type === 'text_delta' && typeof stream.delta.text === 'string') {
          onText(`${isNewBlock && hasText ? '\n\n' : ''}${stream.delta.text}`);
          hasText = true;
          isNewBlock = false;
        }
      }
      if (event.type === 'result') {
        if (typeof event.session_id === 'string') this.sessionId = event.session_id;
        const used = isObject(event.usage) ? event.usage : {};
        usage = {
          inputTokens: number(used.input_tokens) + number(used.cache_creation_input_tokens) + number(used.cache_read_input_tokens),
          outputTokens: number(used.output_tokens),
          cost: typeof event.total_cost_usd === 'number' ? event.total_cost_usd : null,
        };
        if (event.is_error === true || event.subtype !== 'success') failure = typeof event.result === 'string' && event.result ? event.result : `Claude Code stopped (${String(event.subtype)}).`;
      }
    });
    if (signal.aborted) return usage;
    if (failure) throw new Error(`Claude Code: ${failure}`);
    if (!usage) throw new Error(`Claude Code stopped${code === null ? '' : ` (exit ${code})`}: ${lastLines(stderr) || 'no output'}. Run \`claude\` in a terminal to check it is signed in.`);
    return usage;
  };

  dispose(): void {
    this.sessionId = null;
  }
}

// Codex errors arrive as JSON inside a string; the inner message is the one worth showing.
export function codexError(message: string): string {
  let text = message;
  let code: unknown = null;
  try {
    const parsed = JSON.parse(message) as unknown;
    const error = isObject(parsed) && isObject(parsed.error) ? parsed.error : null;
    if (error && typeof error.message === 'string') text = error.message;
    code = error?.code;
  } catch { /* plain text */ }
  const hint = code === 'model_not_found' ? ' Choose another model in the agent settings, or update Codex (npm install -g @openai/codex).' : '';
  return `Codex: ${text}${hint}`;
}

// Codex's non-interactive mode: one process per turn, continued with `exec resume`. It runs
// read-only with its shell, browser and other outside tools off, never asks for approval, ignores
// the user's config.toml but keeps their sign-in, and reaches OpenTerm's tools over MCP with the
// token in an environment variable.
export class CodexAgent implements CliAgent {
  private threadId: string | null = null;

  constructor(private readonly config: CliAgentConfig) {}

  readonly run: CliTurn = async (prompt, signal, onText) => {
    const { config } = this;
    const options = [
      '--json', '--skip-git-repo-check', '--ignore-user-config',
      ...(config.model ? ['-m', config.model] : []),
      '-c', 'sandbox_mode="read-only"', '-c', 'approval_policy="never"',
      ...codexDisabledFeatures.flatMap((feature) => ['-c', `features.${feature}=false`]),
      '-c', `mcp_servers.${mcpServerName}.url="${config.mcp.url}"`, '-c', `mcp_servers.${mcpServerName}.bearer_token_env_var="${mcpTokenVariable}"`,
      '-c', `mcp_servers.${mcpServerName}.tool_timeout_sec=${TOOL_TIMEOUT_SECONDS}`,
    ];
    const args = this.threadId ? ['exec', 'resume', ...options, this.threadId, '-'] : ['exec', ...options, '-'];
    const input = this.threadId ? prompt : `<instructions>\n${config.instructions}\n</instructions>\n\n${prompt}`;
    let usage: ChatUsage | null = null;
    let failure: string | null = null;
    let hasText = false;
    const { code, stderr } = await runProcess([...config.argv, ...args], { ...config, env: { ...config.env, [mcpTokenVariable]: config.mcp.token } }, input, signal, (line) => {
      const event = parseLine(line);
      if (!event) return;
      if (event.type === 'thread.started' && typeof event.thread_id === 'string') this.threadId = event.thread_id;
      const item = isObject(event.item) ? event.item : null;
      if (event.type === 'item.completed' && item?.type === 'agent_message' && typeof item.text === 'string' && item.text) {
        onText(`${hasText ? '\n\n' : ''}${item.text}`);
        hasText = true;
      }
      if (event.type === 'turn.completed') {
        const used = isObject(event.usage) ? event.usage : {};
        usage = { inputTokens: number(used.input_tokens), outputTokens: number(used.output_tokens), cost: null };
      }
      if (event.type === 'turn.failed' && isObject(event.error) && typeof event.error.message === 'string') failure = codexError(event.error.message);
      if (event.type === 'error' && typeof event.message === 'string') failure ??= codexError(event.message);
    });
    if (signal.aborted) return usage;
    if (failure) throw new Error(failure);
    if (!usage) throw new Error(`Codex stopped${code === null ? '' : ` (exit ${code})`}: ${lastLines(stderr) || 'no output'}. Run \`codex login\` in a terminal to check it is signed in.`);
    return usage;
  };

  dispose(): void {
    this.threadId = null;
  }
}

interface Waiting {
  readonly reject: (error: Error) => void;
  readonly resolve: (result: unknown) => void;
}

interface AcpTurn {
  messageId: unknown;
  hasText: boolean;
  cost: number | null;
  // Requests refused since the agent last wrote, so a turn it ends in silence can be carried on.
  refused: string[];
  readonly onText: (delta: string) => void;
  readonly onRefused?: (request: string) => void;
  readonly onThinking?: (delta: string) => void;
}

const MAX_CONTINUES = 2;
const continuePrompt = 'OpenTerm refused that request: only the openterm5 tools are available here, with no shell, files, browser or other built-in tools. Carry on with the openterm5 tools and finish with a written answer.';

const sideEffectKinds = new Set(['read', 'edit', 'delete', 'move', 'execute', 'fetch']);
const chartToolNames = new Set(agentTools.flatMap((tool) => [
  `${mcpServerName}_${tool.name}`, `mcp_${mcpServerName}_${tool.name}`, `mcp__${mcpServerName}__${tool.name}`,
  `${mcpServerName}/${tool.name}`, `${mcpServerName}:${tool.name}`, `${mcpServerName}.${tool.name}`,
]));

// An ACP permission request is for a chart tool only when its name or title is exactly one of the
// names agents give MCP tools (OpenCode: openterm5_draw; Antigravity: mcp_openterm5_draw, titled
// "Run mcp_openterm5_draw"; Claude's adapter: mcp__openterm5__draw), and it does not claim a file,
// shell or network kind. Text that merely mentions openterm5 does not count.
// What a refused request asked for, in words for the panel: "run `ls -la …`".
export function describeRequest(call: Record<string, unknown>): string {
  const title = typeof call.title === 'string' ? call.title.trim().replace(/^Run /, '') : '';
  const name = typeof call.name === 'string' ? call.name : '';
  const what = (title || name || 'an unnamed tool').slice(0, 120);
  return call.kind === 'execute' ? `run \`${what}\`` : `use ${name || 'a tool'}${title && title !== name ? ` (${what})` : ''}`;
}

export function isChartToolCall(call: Record<string, unknown>): boolean {
  if (typeof call.kind === 'string' && sideEffectKinds.has(call.kind)) return false;
  const candidates = [call.name, call.title].filter((value): value is string => typeof value === 'string').map((value) => value.trim().replace(/^Run /, ''));
  return candidates.length > 0 && candidates.every((value) => chartToolNames.has(value));
}

function rpcError(error: unknown): Error {
  if (!isObject(error)) return new Error('The agent sent an error.');
  const data = isObject(error.data) && typeof error.data.message === 'string' ? ` ${error.data.message}` : '';
  const message = `${typeof error.message === 'string' ? error.message : 'The agent sent an error.'}${data}`;
  return new Error(/auth/i.test(message) ? `${message}. Sign in to the agent in a terminal first.` : message);
}

// The Agent Client Protocol over stdio: one long-lived process and session per conversation. The
// app offers no file system or terminal to the agent, and only lets it run OpenTerm's own tools.
export class AcpAgent implements CliAgent {
  private next = 1;
  private child: ChildProcess | null = null;
  private stderr = '';
  private turn: AcpTurn | null = null;
  private starting: Promise<string> | null = null;
  private isFirstPrompt = true;
  private readonly waiting = new Map<number, Waiting>();

  constructor(private readonly config: CliAgentConfig) {}

  readonly run: CliTurn = async (prompt, signal, onText, onRefused, onThinking) => {
    const sessionId = await this.start();
    // Stop pressed while the agent was still starting: nothing was asked yet.
    if (signal.aborted) return null;
    const turn: AcpTurn = { messageId: null, hasText: false, cost: null, refused: [], onText, ...(onRefused ? { onRefused } : {}), ...(onThinking ? { onThinking } : {}) };
    this.turn = turn;
    const cancel = () => this.notify('session/cancel', { sessionId });
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const text = this.isFirstPrompt ? `<instructions>\n${this.config.instructions}\n</instructions>\n\n${prompt}` : prompt;
      this.isFirstPrompt = false;
      let inputTokens = 0;
      let outputTokens = 0;
      let hasUsage = false;
      // Some agents (Antigravity) end the turn as soon as one of their own tools is refused, without
      // a word; they are told why and asked to carry on with the chart tools.
      for (let attempt = 0; ; attempt++) {
        const result = await this.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: attempt ? continuePrompt : text }] });
        const used = isObject(result) && isObject(result.usage) ? result.usage : null;
        if (used) {
          hasUsage = true;
          inputTokens += number(used.inputTokens);
          outputTokens += number(used.outputTokens);
        }
        if (isObject(result) && result.stopReason === 'refusal') throw new Error('The agent refused to answer.');
        const isSilentAfterRefusal = turn.refused.length > 0;
        if (signal.aborted || !isSilentAfterRefusal || attempt >= MAX_CONTINUES || (isObject(result) && result.stopReason === 'cancelled')) break;
        turn.refused = [];
      }
      return hasUsage ? { inputTokens, outputTokens, cost: turn.cost } : null;
    } finally {
      signal.removeEventListener('abort', cancel);
      this.turn = null;
    }
  };

  dispose(): void {
    if (this.child) killAgent(this.child);
    this.child = null;
    this.starting = null;
    this.isFirstPrompt = true;
    this.failAll(new Error('The agent was stopped.'));
  }

  private start(): Promise<string> {
    this.starting ??= this.open().catch((error: Error) => {
      this.dispose();
      throw error;
    });
    return this.starting;
  }

  private async open(): Promise<string> {
    const child = spawnAgent(this.config.argv, this.config);
    this.child = child;
    this.stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => { this.stderr = (this.stderr + chunk.toString()).slice(-STDERR_KEEP); });
    createInterface({ input: child.stdout! }).on('line', (line) => this.receive(line));
    child.on('error', (error) => this.failAll(new Error(`${path.basename(this.config.argv[0])} could not start: ${error.message}`)));
    const closed = (code: number | null) => {
      if (this.child !== child) return;
      this.child = null;
      this.starting = null;
      this.isFirstPrompt = true;
      this.failAll(new Error(`The agent exited${code === null ? '' : ` (exit ${code})`}: ${lastLines(this.stderr) || 'no output'}.`));
    };
    child.on('close', closed);
    child.on('exit', (code) => { setTimeout(() => closed(code), EXIT_GRACE_MS); });
    const timeout = async <T>(promise: Promise<T>): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The agent did not start in time.')), START_TIMEOUT_MS); })]);
      } finally {
        clearTimeout(timer);
      }
    };
    const init = await timeout(this.request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'openterm5', title: 'OpenTerm', version: '1' } }));
    // agentInfo.name is an identifier (often a package name); only the title is meant for people.
    const title = isObject(init) && isObject(init.agentInfo) && typeof init.agentInfo.title === 'string' ? init.agentInfo.title.trim() : '';
    if (title) this.config.onName?.(title.slice(0, 60));
    const capabilities = isObject(init) && isObject(init.agentCapabilities) && isObject(init.agentCapabilities.mcpCapabilities) ? init.agentCapabilities.mcpCapabilities : {};
    const { mcp } = this.config;
    // Every ACP agent can start a stdio server; HTTP is optional (Antigravity offers none).
    const server = capabilities.http === true
      ? { type: 'http', name: mcpServerName, url: mcp.url, headers: [{ name: 'Authorization', value: `Bearer ${mcp.token}` }] }
      : mcp.stdio
        ? { name: mcpServerName, command: mcp.stdio.command, args: mcp.stdio.args, env: Object.entries(mcp.stdio.env).map(([name, value]) => ({ name, value })) }
        : null;
    if (!server) throw new Error('This agent cannot connect to an HTTP MCP server, and no stdio bridge is available, so it cannot reach the chart tools.');
    const session = await timeout(this.request('session/new', { cwd: this.config.cwd, mcpServers: [server] }));
    if (!isObject(session) || typeof session.sessionId !== 'string') throw new Error('The agent did not open a session.');
    return session.sessionId;
  }

  private request(method: string, params: unknown): Promise<unknown> {
    const child = this.child;
    if (!child?.stdin) return Promise.reject(new Error('The agent is not running.'));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  private notify(method: string, params: unknown): void {
    this.child?.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  private reply(id: unknown, body: { result: unknown } | { error: { code: number; message: string } }): void {
    this.child?.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...body })}\n`);
  }

  private failAll(error: Error): void {
    for (const waiting of this.waiting.values()) waiting.reject(error);
    this.waiting.clear();
  }

  private receive(line: string): void {
    const message = parseLine(line);
    if (!message) return;
    if (message.method === undefined && typeof message.id === 'number') {
      const waiting = this.waiting.get(message.id);
      this.waiting.delete(message.id);
      if (message.error !== undefined) waiting?.reject(rpcError(message.error));
      else waiting?.resolve(message.result);
      return;
    }
    const params = isObject(message.params) ? message.params : {};
    if (message.method === 'session/update' && isObject(params.update)) return this.update(params.update);
    if (message.method === 'session/request_permission') return this.permit(message.id, params);
    if (message.id !== undefined) this.reply(message.id, { error: { code: -32601, message: 'OpenTerm offers no files or terminal to agents.' } });
  }

  private update(update: Record<string, unknown>): void {
    const turn = this.turn;
    if (!turn) return;
    if (update.sessionUpdate === 'agent_message_chunk' && isObject(update.content) && update.content.type === 'text' && typeof update.content.text === 'string') {
      const isNewMessage = update.messageId !== undefined && update.messageId !== turn.messageId;
      turn.onText(`${isNewMessage && turn.hasText ? '\n\n' : ''}${update.content.text}`);
      turn.messageId = update.messageId ?? turn.messageId;
      turn.hasText = true;
      turn.refused = [];
    }
    if (update.sessionUpdate === 'agent_thought_chunk' && isObject(update.content) && update.content.type === 'text' && typeof update.content.text === 'string') turn.onThinking?.(update.content.text);
    if (update.sessionUpdate === 'usage_update' && isObject(update.cost) && typeof update.cost.amount === 'number' && update.cost.currency === 'USD') turn.cost = update.cost.amount;
  }

  // Only OpenTerm's tools may run, each approved once; anything else the agent asks to do is refused.
  private permit(id: unknown, params: Record<string, unknown>): void {
    const call = isObject(params.toolCall) ? params.toolCall : {};
    const options = Array.isArray(params.options) ? params.options.filter(isObject) : [];
    const isAllowed = isChartToolCall(call);
    const option = isAllowed ? options.find((candidate) => candidate.kind === 'allow_once') : options.find((candidate) => candidate.kind === 'reject_once') ?? options.find((candidate) => candidate.kind === 'reject_always');
    this.reply(id, { result: { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } } });
    if (isAllowed || !this.turn) return;
    const request = describeRequest(call);
    this.turn.refused.push(request);
    this.turn.onRefused?.(request);
  }
}
