import type { ChartTimeframe } from './mt5-timeframes';
import { visibleChartIds, type ChartTab, type WorkspaceColor } from './chart-tabs';
import { tabTitle } from './layout-menu';
import { showNotice } from './notice';
import { Store } from './store';
import { activeChart, activeTab, makeChart, marketTabs, newId, openTab, openTabCopy, removeProfile, workspace, type ChartConfig, type WorkspaceState } from './workspace';
import { makeTab } from './chart-tabs';
import type { ChartProfile } from './presets';

// A workspace is a chart tab: its layout, instruments, timeframes, drawings and chart links. The
// person may name it; until then it is named after the chart in front.
export function workspaceName(tab: ChartTab, charts: readonly ChartConfig[]): string {
  return tab.name || tabTitle(tab, charts).replace(',', ' ');
}

// What a workspace holds, in words, for its row in the menu.
export function workspaceSummary(tab: ChartTab, charts: readonly ChartConfig[]): string {
  const shown = visibleChartIds(tab).map((id) => charts.find((chart) => chart.id === id)).filter((chart): chart is ChartConfig => !!chart);
  const symbols = [...new Set(shown.map((chart) => chart.symbol))];
  const drawings = shown.reduce((sum, chart) => sum + chart.drawings.length, 0) + Object.values(tab.drawings).reduce((sum, list) => sum + list.length, 0);
  const what = symbols.length === 1 ? `${symbols[0]} ${shown.map((chart) => chart.timeframe).join(', ')}` : symbols.slice(0, 4).join(', ') + (symbols.length > 4 ? ` and ${symbols.length - 4} more` : '');
  return `${what}${drawings ? ` · ${drawings} drawing${drawings === 1 ? '' : 's'}` : ''}`;
}

interface ClosedWorkspace {
  readonly tab: ChartTab;
  readonly charts: readonly ChartConfig[];
  readonly index: number;
}

// Workspaces closed since the app started, newest first. They keep their drawings until it quits.
export const closedWorkspaces = new Store<{ list: readonly ClosedWorkspace[] }>({ list: [] });

const closedLimit = 12;

function updateTab(id: string, patch: Partial<ChartTab>): void {
  workspace.set((state) => ({ tabs: state.tabs.map((tab) => tab.id === id ? { ...tab, ...patch } : tab) }));
}

export function renameWorkspace(id: string, name: string): void {
  const trimmed = name.trim().slice(0, 64);
  updateTab(id, { name: trimmed || undefined });
}

export function setWorkspaceColor(id: string, color: WorkspaceColor): void {
  updateTab(id, { color });
}

function restore(closed: readonly ClosedWorkspace[]): void {
  workspace.set((state) => {
    const tabs = [...state.tabs];
    for (const item of [...closed].sort((a, b) => a.index - b.index)) if (!tabs.some((tab) => tab.id === item.tab.id)) tabs.splice(Math.min(item.index, tabs.length), 0, item.tab);
    const charts = [...state.charts, ...closed.flatMap((item) => item.charts).filter((chart) => !state.charts.some((existing) => existing.id === chart.id))];
    return { tabs, charts, activeTabId: closed[0]?.tab.id ?? state.activeTabId, isChartMaximized: false };
  });
  const ids = new Set(closed.map((item) => item.tab.id));
  closedWorkspaces.set((state) => ({ list: state.list.filter((item) => !ids.has(item.tab.id)) }));
}

function remove(state: WorkspaceState, ids: ReadonlySet<string>): { patch: Partial<WorkspaceState>; closed: ClosedWorkspace[] } {
  const closed = state.tabs.flatMap((tab, index) => ids.has(tab.id) ? [{ tab, index, charts: state.charts.filter((chart) => tab.chartIds.includes(chart.id)) }] : []);
  const shown = marketTabs(state);
  const rest = shown.filter((tab) => !ids.has(tab.id));
  const front = activeTab(state);
  const index = front ? shown.findIndex((tab) => tab.id === front.id) : 0;
  const activeTabId = front && !ids.has(front.id) ? state.activeTabId : rest[Math.min(Math.max(index, 0), rest.length - 1)]?.id ?? '';
  const gone = new Set(closed.flatMap((item) => item.tab.chartIds));
  return { closed, patch: { tabs: state.tabs.filter((tab) => !ids.has(tab.id)), charts: state.charts.filter((chart) => !gone.has(chart.id)), activeTabId, isChartMaximized: false } };
}

function close(ids: ReadonlySet<string>, text: (closed: readonly ClosedWorkspace[]) => string): void {
  const { patch, closed } = remove(workspace.get(), ids);
  if (!closed.length) return;
  workspace.set(patch);
  closedWorkspaces.set((state) => ({ list: [...closed, ...state.list].slice(0, closedLimit) }));
  showNotice(text(closed), () => restore(closed));
}

// Closing does not ask first: it happens, and the notice offers Undo.
export function closeWorkspace(id: string): void {
  const state = workspace.get();
  close(new Set([id]), ([closed]) => `Closed ${workspaceName(closed.tab, state.charts)}`);
}

export function closeOtherWorkspaces(id: string): void {
  const others = new Set(marketTabs(workspace.get()).filter((tab) => tab.id !== id).map((tab) => tab.id));
  close(others, (closed) => `Closed ${closed.length} workspace${closed.length === 1 ? '' : 's'}`);
}

export function reopenWorkspace(id: string): void {
  const closed = closedWorkspaces.get().list.find((item) => item.tab.id === id);
  if (closed) restore([closed]);
}

export function moveWorkspace(id: string, step: 1 | -1): void {
  workspace.set((state) => {
    const shown = marketTabs(state);
    const from = shown.findIndex((tab) => tab.id === id);
    const neighbour = shown[from + step];
    if (from < 0 || !neighbour) return {};
    const tabs = [...state.tabs];
    const a = tabs.findIndex((tab) => tab.id === id), b = tabs.findIndex((tab) => tab.id === neighbour.id);
    [tabs[a], tabs[b]] = [tabs[b], tabs[a]];
    return { tabs };
  });
}

export function workspaceDrawingCount(tab: ChartTab, charts: readonly ChartConfig[]): number {
  return charts.filter((chart) => tab.chartIds.includes(chart.id)).reduce((sum, chart) => sum + chart.drawings.length, 0) + Object.values(tab.drawings).reduce((sum, list) => sum + list.length, 0);
}

export function clearWorkspaceDrawings(id: string): void {
  const state = workspace.get();
  const tab = state.tabs.find((candidate) => candidate.id === id);
  if (!tab) return;
  const count = workspaceDrawingCount(tab, state.charts);
  if (!count) return;
  const before = { drawings: tab.drawings, charts: new Map(state.charts.filter((chart) => tab.chartIds.includes(chart.id)).map((chart) => [chart.id, chart.drawings])) };
  workspace.set((current) => ({
    tabs: current.tabs.map((candidate) => candidate.id === id ? { ...candidate, drawings: {} } : candidate),
    charts: current.charts.map((chart) => tab.chartIds.includes(chart.id) ? { ...chart, drawings: [] } : chart),
  }));
  showNotice(`Cleared ${count} drawing${count === 1 ? '' : 's'}`, () => workspace.set((current) => ({
    tabs: current.tabs.map((candidate) => candidate.id === id ? { ...candidate, drawings: before.drawings } : candidate),
    charts: current.charts.map((chart) => before.charts.has(chart.id) ? { ...chart, drawings: before.charts.get(chart.id)! } : chart),
  })));
}

const majors: Record<WorkspaceState['market'], readonly string[]> = {
  fx: ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD'],
  crypto: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'],
};

const topDown: readonly ChartTimeframe[] = ['H1', 'D1', 'H4'];

export const workspaceStarts = [
  { key: 'blank', label: 'Blank chart', description: 'One chart of the instrument in front.' },
  { key: 'topDown', label: 'Top-down set', description: 'The instrument in front on H1, with D1 and H4 beside it.' },
  { key: 'majors', label: 'Four majors', description: 'Four charts in a grid, one market each.' },
  { key: 'copy', label: 'Copy of this workspace', description: 'The same charts, drawings and settings, to change freely.' },
] as const;

export type WorkspaceStart = (typeof workspaceStarts)[number]['key'];

function open(charts: ChartConfig[], layout: ChartTab['layout'], syncs: ChartTab['syncs'], name: string): void {
  workspace.set((state) => {
    const tab = { ...makeTab(newId(), charts.map((chart) => chart.id), layout, syncs, state.market), ...(name ? { name } : {}) };
    return { charts: [...state.charts, ...charts], tabs: [...state.tabs, tab], activeTabId: tab.id, isChartMaximized: false };
  });
}

// A new workspace opens in front.
export function startWorkspace(kind: WorkspaceStart): void {
  const state = workspace.get();
  const front = activeChart(state);
  const tab = activeTab(state);
  const symbol = front?.symbol ?? majors[state.market][0];
  if (kind === 'copy' && tab) openTabCopy(tab.id);
  else if (kind === 'topDown') open(topDown.map((timeframe) => makeChart(symbol, timeframe)), '3s', ['symbol', 'crosshair'], `${symbol} top-down`);
  else if (kind === 'majors') open(majors[state.market].map((major) => makeChart(major, front?.timeframe ?? 'H1')), '4', ['crosshair'], 'Majors');
  else if (front) openTab();
  else open([makeChart(symbol)], 's', ['crosshair'], '');
}

export function removeProfileWithUndo(name: string): void {
  const profile: ChartProfile | undefined = workspace.get().profiles.find((candidate) => candidate.name === name);
  if (!profile) return;
  removeProfile(name);
  showNotice(`Removed the profile ${name}`, () => workspace.set((state) => state.profiles.some((candidate) => candidate.name === name) ? {} : { profiles: [...state.profiles, profile] }));
}
