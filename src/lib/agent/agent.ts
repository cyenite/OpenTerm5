import type { AgentConversation, AgentHistoryEntry, AgentMethod, AgentMethods, AgentModel, AgentSettings, AgentView } from '../../../shared/agent';
import { agentName, agentProvider } from '../../../shared/agent';
import { Store } from '../store';
import { activeChart, updateChart, workspace } from '../workspace';

export interface AgentState {
  readonly view: AgentView | null;
  readonly error: string | null;
  readonly models: readonly AgentModel[];
  readonly modelsError: string | null;
  readonly conversation: AgentConversation | null;
  // What is typed in the message box, kept here so the panel can fill it in.
  readonly draft: string;
  readonly history: readonly AgentHistoryEntry[];
  readonly isHistoryOpen: boolean;
  readonly isSettingsOpen: boolean;
}

export const agentStore = new Store<AgentState>({ view: null, error: null, models: [], modelsError: null, conversation: null, draft: '', history: [], isHistoryOpen: false, isSettingsOpen: false });

export const strategyTemplate = [
  'Backtest this strategy on the chart, analyse the results and suggest upgrades:',
  '- Entry: ',
  '- Stop loss: ',
  '- Take profit: ',
  '- Filters (trend, session, news): ',
  '- Test period: the last 6 months',
].join('\n');

export function setAgentDraft(draft: string): void {
  agentStore.set({ draft });
}

async function request<M extends AgentMethod>(method: M, params: AgentMethods[M][0]): Promise<AgentMethods[M][1] | null> {
  if (!window.agent) return null;
  try {
    const result = await window.agent.request(method, params);
    agentStore.set({ error: null });
    return result;
  } catch (error) {
    agentStore.set({ error: (error as Error).message });
    return null;
  }
}

export function isAgentConnected(view: AgentView | null): boolean {
  if (!view) return false;
  const provider = agentProvider(view.settings.provider);
  return provider.kind === 'cli' ? view.commandPath !== null : view.hasKey || !provider.isKeyRequired;
}

// What the panel's bar calls the agent in use.
export function agentLabel(view: AgentView): string {
  const provider = agentProvider(view.settings.provider);
  const name = agentName(provider.key, view.settings.command, view.reportedName);
  if (provider.kind === 'cli') return view.settings.model ? `${name} · ${view.settings.model}` : name;
  return view.settings.model || `${name} · automatic`;
}

export function startAgent(): void {
  const agent = window.agent;
  if (!agent) return;
  agent.on('view', (view) => agentStore.set({ view }));
  agent.on('conversation', (conversation) => agentStore.set({ conversation }));
  void loadAgent();
  // A missed update must not leave the panel looking busy: while a turn runs, the state is
  // fetched again every few seconds, and whenever the window comes back to the front.
  setInterval(() => { if (agentStore.get().conversation?.isRunning) void refreshConversation(); }, RESYNC_MS);
  window.addEventListener('focus', () => void refreshConversation());
  // Coming back from a terminal with setup open is the moment a sign-in or an install shows.
  window.addEventListener('focus', () => { if (agentStore.get().isSettingsOpen) void checkAgent(); });
}

const RESYNC_MS = 3_000;

async function refreshConversation(): Promise<void> {
  const conversation = await window.agent?.request('agent.conversation', {}).catch(() => null);
  if (conversation) agentStore.set({ conversation });
}

export async function showAgentHistory(isOpen: boolean): Promise<void> {
  agentStore.set({ isHistoryOpen: isOpen });
  if (!isOpen) return;
  const history = await request('agent.history', {});
  if (history) agentStore.set({ history });
}

export async function openAgentConversation(id: string): Promise<void> {
  const conversation = await request('agent.open', { id });
  if (conversation) agentStore.set({ conversation, isHistoryOpen: false });
}

export async function forgetAgentConversation(id: string): Promise<void> {
  const history = await request('agent.forget', { id });
  if (history) agentStore.set({ history });
  await refreshConversation();
}

// Also the panel's Retry, when the first load failed.
export async function loadAgent(): Promise<void> {
  const view = await request('agent.view', {});
  if (!view) return;
  // Setup opens by itself when there is nothing to talk to yet, and once when the app has picked an
  // installed agent: the person sees what will be used, and what is sent to it, before it is.
  agentStore.set({ view, isSettingsOpen: !isAgentConnected(view) || view.isSuggested });
  const conversation = await request('agent.conversation', {});
  if (conversation) agentStore.set({ conversation });
}

// Looks again for installed agents and asks the chosen one whether it is signed in: after an
// install or a sign-in done in a terminal.
export async function checkAgent(): Promise<void> {
  const view = await request('agent.check', {});
  if (view) agentStore.set({ view });
}

export function setAgentSettingsOpen(isSettingsOpen: boolean): void {
  agentStore.set({ isSettingsOpen, error: null });
  if (isSettingsOpen) void loadAgentModels();
}

export async function loadAgentModels(): Promise<void> {
  if (!window.agent) return;
  try {
    agentStore.set({ models: await window.agent.request('agent.models', {}), modelsError: null });
  } catch (error) {
    agentStore.set({ models: [], modelsError: (error as Error).message });
  }
}

export async function configureAgent(patch: Partial<AgentSettings>): Promise<void> {
  const view = await request('agent.configure', patch);
  if (!view) return;
  agentStore.set({ view });
  if (patch.provider !== undefined || patch.baseUrl !== undefined) await loadAgentModels();
  if (patch.provider !== undefined) agentStore.set({ conversation: await window.agent?.request('agent.conversation', {}) ?? null });
}

export async function saveAgentKey(key: string): Promise<boolean> {
  const view = await request('agent.saveKey', { key });
  if (view) {
    agentStore.set({ view });
    await loadAgentModels();
  }
  return !!view;
}

export async function forgetAgentKey(): Promise<void> {
  const view = await request('agent.forgetKey', {});
  if (view) agentStore.set({ view, models: [] });
}

export async function signInToAgent(): Promise<void> {
  const view = await request('agent.signIn', {});
  if (!view) return;
  agentStore.set({ view });
  await loadAgentModels();
}

export async function sendToAgent(text: string, options: { isWake?: boolean; isDemo?: boolean } = {}): Promise<boolean> {
  const chart = activeChart(workspace.get());
  const conversation = await request('agent.send', { text, ...(chart ? { chartId: chart.id } : {}), ...(options.isWake ? { isWake: true } : {}), ...(options.isDemo ? { isDemo: true } : {}) });
  if (conversation) agentStore.set({ conversation });
  return !!conversation;
}

export function stopAgent(): void {
  void request('agent.stop', {});
}

export async function newAgentConversation(): Promise<void> {
  const conversation = await request('agent.reset', {});
  if (conversation) agentStore.set({ conversation, isHistoryOpen: false });
}

// A reply's drawings may sit on any chart by now, so every chart's own list is checked.
export function removeAgentDrawings(ids: readonly string[]): void {
  const wanted = new Set(ids);
  for (const chart of workspace.get().charts) {
    if (chart.drawings.some((drawing) => wanted.has(drawing.id))) updateChart(chart.id, (current) => ({ drawings: current.drawings.filter((drawing) => !wanted.has(drawing.id)) }));
  }
}

export function agentDrawingsLeft(ids: readonly string[], charts: readonly { drawings: readonly { id: string }[] }[]): number {
  const wanted = new Set(ids);
  return charts.reduce((count, chart) => count + chart.drawings.filter((drawing) => wanted.has(drawing.id)).length, 0);
}
