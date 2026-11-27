import type { AgentConversation, AgentMethod, AgentMethods, AgentModel, AgentSettings, AgentView } from '../../../shared/agent';
import { agentProvider } from '../../../shared/agent';
import { Store } from '../store';
import { activeChart, updateChart, workspace } from '../workspace';

export interface AgentState {
  readonly view: AgentView | null;
  readonly error: string | null;
  readonly models: readonly AgentModel[];
  readonly modelsError: string | null;
  readonly conversation: AgentConversation | null;
  readonly isSettingsOpen: boolean;
}

export const agentStore = new Store<AgentState>({ view: null, error: null, models: [], modelsError: null, conversation: null, isSettingsOpen: false });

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
  return !!view && (view.hasKey || !agentProvider(view.settings.provider).isKeyRequired);
}

export function startAgent(): void {
  const agent = window.agent;
  if (!agent) return;
  agent.on('view', (view) => agentStore.set({ view }));
  agent.on('conversation', (conversation) => agentStore.set({ conversation }));
  void request('agent.view', {}).then((view) => view && agentStore.set({ view, isSettingsOpen: !isAgentConnected(view) }));
  void request('agent.conversation', {}).then((conversation) => conversation && agentStore.set({ conversation }));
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

export async function sendToAgent(text: string): Promise<boolean> {
  const chart = activeChart(workspace.get());
  const conversation = await request('agent.send', { text, ...(chart ? { chartId: chart.id } : {}) });
  if (conversation) agentStore.set({ conversation });
  return !!conversation;
}

export function stopAgent(): void {
  void request('agent.stop', {});
}

export async function newAgentConversation(): Promise<void> {
  const conversation = await request('agent.reset', {});
  if (conversation) agentStore.set({ conversation });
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
