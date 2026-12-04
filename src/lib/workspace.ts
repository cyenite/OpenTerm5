import { markets, type Market, type OrderTypeKey } from '../../shared/protocol';
import { canTradeSymbol } from '../../shared/feeds';
import type { ChartTimeframe } from './mt5-timeframes';
import { defaultThemeId } from '@meridian/charts/themes';
import type { ChartSettings, InputValue } from '@meridian/charts';
import { restoreSettings, withThemeColors } from '@meridian/charts/settings';
import type { Drawing, IndicatorConfig } from './chart-model';
import { Store } from './store';
import { showAccountsView } from './accounts-page';
import { instrumentKey } from '../../shared/symbol-match';
import { drawingSyncs, type DrawingSync, type LayoutKey, type LayoutSync, type LinkGroup, type SplitSizes } from './chart-layouts';
import { copiedTab, hasSync, makeTab, steppedChartId, syncPeers, tabActiveChartId, visibleChartIds, withChartMoved, withLayout, withoutChart, type ChartTab } from './chart-tabs';
import { replayModes, replaySpeeds, type ReplayMode, type ReplaySpeed } from './replay-model';
import { isReplayingChart, replay, replayTradingHint } from './replay-session';
import { applyTemplate, captureProfile, captureTemplate, restoreProfiles, restoreTemplates, restoreWorkspaceCharts, type ChartProfile, type ChartTemplate } from './presets';
import type { IndicatorSection } from './indicator-catalog';
import { defaultLook, restoreLook, type Look } from './look';
import { clampDockWidth, clampToolboxHeight, defaultDockLayout, dockPanels, restoreDockLayout, withoutWeights, type DockLayout, type DockPanel, type DockSide, type StackItem } from './dock';

export type { Drawing, IndicatorConfig } from './chart-model';

export const chartTypes = [
  { key: 'bars', label: 'Bar Chart', shortcut: 'Alt+1', description: 'Each bar shows open, high, low and close.' },
  { key: 'candles', label: 'Candlesticks', shortcut: 'Alt+2', description: 'Filled bodies show whether price rose or fell.' },
  { key: 'hollow', label: 'Hollow Candles', shortcut: undefined, description: 'Rising candles drawn as outlines, falling ones filled.' },
  { key: 'line', label: 'Line Chart', shortcut: 'Alt+3', description: 'A single line through closing prices.' },
  { key: 'area', label: 'Area', shortcut: undefined, description: 'A line through closing prices with the area beneath it filled.' },
  { key: 'baseline', label: 'Baseline', shortcut: undefined, description: 'Closing prices coloured above and below a reference level.' },
  { key: 'heikinashi', label: 'Heikin Ashi', shortcut: undefined, description: 'Averaged candles that smooth out noise to show the trend.' },
] as const;

export type ChartType = (typeof chartTypes)[number]['key'];

// Quick tools for the toolbar and menus. Drawing tools hand over to Meridian's tool of the same
// kind; every other Meridian tool is on the drawing toolbar inside each chart.
export const tools = [
  { key: 'cursor', label: 'Cursor', description: 'Select, move and edit chart objects.', drawing: null },
  { key: 'crosshair', label: 'Crosshair', description: 'Read exact prices and times under the pointer.', drawing: null },
  { key: 'hline', label: 'Horizontal Line', description: 'Click to mark a price level.', drawing: 'horizontal-line' },
  { key: 'trend', label: 'Trendline', description: 'Click the two ends of the line.', drawing: 'trend-line' },
  { key: 'vline', label: 'Vertical Line', description: 'Click to mark a moment in time.', drawing: 'vertical-line' },
  { key: 'ray', label: 'Horizontal Ray', description: 'A price level that extends to the right from where you click.', drawing: 'horizontal-ray' },
  { key: 'rectangle', label: 'Rectangle', description: 'Click two opposite corners to box a price and time range.', drawing: 'rectangle' },
  { key: 'fibonacci', label: 'Fibonacci Retracement', description: 'Click a swing low and then a swing high, or the reverse.', drawing: 'fib-retracement' },
  { key: 'riskOrder', label: 'Risk Order', description: 'Drag the entry, then the stop loss and take profit; the volume follows your risk setting.', drawing: null },
] as const satisfies readonly { key: string; label: string; description: string; drawing: string | null }[];

export type Tool = (typeof tools)[number]['key'];

export interface ChartConfig {
  id: string;
  symbol: string;
  type: ChartType;
  timeframe: ChartTimeframe;
  drawings: Drawing[];
  indicators: IndicatorConfig[];
  isGridShown: boolean;
  isVolumeShown: boolean;
  // Chart Settings from the chart's own settings dialog; missing means the defaults.
  settings?: ChartSettings;
  // A Meridian theme id for this chart alone, from the chart menu; missing follows the application.
  theme?: string;
  // Symbol and interval sync only spread between charts of the same group (or of none).
  linkGroup?: LinkGroup;
}

// The Trades view of the trading panel: what the old Toolbox tabs held, with open positions and
// pending orders apart. `journal` is the application log, which the panel shows as its own tab.
export const tradeLists = [
  { key: 'trade', label: 'Positions' },
  { key: 'orders', label: 'Orders' },
  { key: 'history', label: 'History' },
  { key: 'exposure', label: 'Exposure' },
] as const;

export type ToolboxTab = (typeof tradeLists)[number]['key'] | 'journal';

// Ctrl+1 to Ctrl+9 follow this order. The first five are the working pages the side panel lists;
// Accounts and Settings are reached from the account chip, the status line and the palette.
export const pages = [
  { key: 'trading', label: 'Trading', shortcut: 'Ctrl+1', isUtility: false },
  { key: 'copier', label: 'Trade Copier', shortcut: 'Ctrl+2', isUtility: false },
  { key: 'signals', label: 'Signals', shortcut: 'Ctrl+3', isUtility: false },
  { key: 'automation', label: 'Automation', shortcut: 'Ctrl+4', isUtility: false },
  { key: 'journaling', label: 'Journal', shortcut: 'Ctrl+5', isUtility: false },
  { key: 'accounts', label: 'Accounts', shortcut: 'Ctrl+6', isUtility: true },
  { key: 'settings', label: 'Settings', shortcut: 'Ctrl+7', isUtility: true },
] as const;

export type Page = (typeof pages)[number]['key'];

export const sideTabs = [
  { key: 'watch', label: 'Watchlist', shortcut: 'Ctrl+M' },
  { key: 'navigator', label: 'Navigator', shortcut: 'Ctrl+N' },
  { key: 'data', label: 'Data', shortcut: 'Ctrl+D' },
] as const;

export type SideTab = (typeof sideTabs)[number]['key'];

export const inspectorTabs = [
  { key: 'trades', label: 'Trades' },
  { key: 'depth', label: 'Depth' },
  { key: 'assist', label: 'Assist' },
  { key: 'log', label: 'Log' },
] as const;

export type InspectorTab = (typeof inspectorTabs)[number]['key'];

export const settingsSections = [
  { key: 'appearance', label: 'Appearance' },
  { key: 'chart', label: 'Chart' },
  { key: 'tradingview', label: 'TradingView' },
  { key: 'sync', label: 'Sync' },
  { key: 'connection', label: 'Connection' },
  { key: 'updates', label: 'Updates' },
  { key: 'shortcuts', label: 'Shortcuts' },
  { key: 'about', label: 'About' },
] as const;

export type SettingsSection = (typeof settingsSections)[number]['key'];

// The three panels a person can drag wider or narrower, with the limits layout.md gives them.
export const panelSizes = {
  side: { start: 280, min: 240, max: 420 },
  inspector: { start: 348, min: 300, max: 520 },
  agent: { start: 468, min: 380, max: 720 },
} as const;

export type SizedPanel = keyof typeof panelSizes;
export type PanelWidths = Readonly<Record<SizedPanel, number>>;

export const stageMinWidth = 640;

export const defaultPanelWidths: PanelWidths = { side: panelSizes.side.start, inspector: panelSizes.inspector.start, agent: panelSizes.agent.start };

// `room` is the window width left for this panel once the chart has kept its minimum.
export function clampPanelWidth(panel: SizedPanel, width: number, room = Number.POSITIVE_INFINITY): number {
  const { min, max } = panelSizes[panel];
  return Math.round(Math.max(min, Math.min(max, room, width)));
}

export function restorePanelWidths(value: unknown): PanelWidths {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<SizedPanel, unknown>>;
  const width = (panel: SizedPanel) => typeof raw[panel] === 'number' && Number.isFinite(raw[panel]) ? clampPanelWidth(panel, raw[panel] as number) : panelSizes[panel].start;
  return { side: width('side'), inspector: width('inspector'), agent: width('agent') };
}

export type Dialog =
  // `chartId` is the chart the ticket was opened from, so a replaying chart can refuse it.
  | { kind: 'order'; symbol: string; volume?: number; type?: OrderTypeKey; price?: number; chartId?: string }
  | { kind: 'modifyPosition'; ticket: number }
  | { kind: 'closeBy'; ticket: number }
  | { kind: 'manage'; ticket: number }
  | { kind: 'modifyOrder'; ticket: number }
  | { kind: 'symbols' }
  | { kind: 'specification'; symbol: string }
  | { kind: 'objects'; chartId: string }
  | { kind: 'alerts' }
  | { kind: 'profile' }
  | { kind: 'template'; chartId: string }
  | { kind: 'indicators'; section?: IndicatorSection }
  | { kind: 'backtests' }
  // Backtest dialogs change the simulated account, so analysis mode does not withhold them.
  | { kind: 'backtestPosition'; ticket: number }
  | { kind: 'backtestOrderEdit'; ticket: number };

// Former dialogs that are now places on the Accounts and Settings pages. `openDialog` takes them
// there, so secrets are never typed in a dialog over the chart.
export type PageDialog =
  | { kind: 'login'; profileId?: string }
  | { kind: 'accounts' }
  | { kind: 'connection' }
  | { kind: 'tradingview' }
  | { kind: 'sync' }
  | { kind: 'about' };

const pageDialogSections: Readonly<Record<Exclude<PageDialog['kind'], 'login' | 'accounts'>, SettingsSection>> = {
  connection: 'connection',
  tradingview: 'tradingview',
  sync: 'sync',
  about: 'about',
};

const isPageDialog = (dialog: Dialog | PageDialog): dialog is PageDialog => dialog.kind in pageDialogSections || dialog.kind === 'login' || dialog.kind === 'accounts';

export interface WorkspaceState {
  page: Page;
  tool: Tool;
  // The market of the account in use, or of the last one when logged out; only its tabs show.
  market: Market;
  activeTabId: string;
  toolboxTab: ToolboxTab;
  sideTab: SideTab;
  inspectorTab: InspectorTab;
  settingsSection: SettingsSection;
  panelWidths: PanelWidths;
  // A Meridian theme id, or 'system' to follow the operating system.
  theme: string;
  // Accent, candle palette, corners, typeface, glass, grid and motion; see `look.ts`.
  look: Look;
  depthSymbol: string | null;
  dialog: Dialog | null;
  drawingSync: DrawingSync;
  // Panel sides, dock widths, stacked panel shares and the Toolbox height.
  dock: DockLayout;
  replayMode: ReplayMode;
  replaySpeed: ReplaySpeed;
  tabs: ChartTab[];
  charts: ChartConfig[];
  // The tab each market had in front when the account changed to another market.
  marketTabIds: Partial<Record<Market, string>>;
  profiles: ChartProfile[];
  templates: ChartTemplate[];
  activeProfile: string;
  // The trading panel on the right in Trade mode (the old Toolbox flag keeps its name and shortcut).
  isToolboxShown: boolean;
  // The side panel: account, pages and the watchlist in Trade mode, the watchlist in Analysis mode.
  isSideShown: boolean;
  isNavigatorShown: boolean;
  isStatusBarShown: boolean;
  isDataWindowShown: boolean;
  isChartBarShown: boolean;
  isMarketWatchShown: boolean;
  isTradeAssistantShown: boolean;
  isBacktestPanelShown: boolean;
  isAgentPanelShown: boolean;
  // Backtest mode: the interface given over to backtesting, set and cleared by the backtest runtime
  // (which keeps the settings it replaced); not saved, so OpenTerm always starts outside it.
  isBacktestMode: boolean;
  // Trade mode keeps the chart's drawing rail closed unless asked; analysis mode always shows it.
  isTradeDrawingToolbarShown: boolean;
  isOneClickEnabled: boolean;
  hasAcceptedOneClick: boolean;
  // Analysis mode swaps the terminal chrome for a chart-first layout. Accounts, copiers, signals
  // and automation keep running; only the controls that place or change trades are withdrawn.
  isAnalysisMode: boolean;
  isAnalysisPositionsShown: boolean;
  // The active tab's active chart fills the layout; not saved.
  isChartMaximized: boolean;
  // New tabs start with crosshair sync as it was last set.
  isCrosshairSyncedByDefault: boolean;
  // Chart Settings that new charts start with, such as ones imported from TradingView; missing
  // means the defaults.
  defaultChartSettings?: ChartSettings;
  // The theme the chart menu last chose, which new charts start with; missing follows the application.
  defaultChartTheme?: string;
}

const STORAGE_KEY = 'openterm.workspace.v1';

export const newId = () => Math.random().toString(36).slice(2, 10);

export function makeChart(symbol: string, timeframe: ChartTimeframe = 'H1'): ChartConfig {
  return {
    id: newId(),
    symbol,
    type: 'candles',
    timeframe,
    drawings: [],
    indicators: [],
    isGridShown: true,
    isVolumeShown: false,
  };
}

// A market shown for the first time starts with one BTC chart, set up to look like a working
// chart: Bollinger Bands and SuperTrend over volume, RSI below. Hyperliquid's BTC needs no account,
// so a new user sees it live before the first login; a crypto exchange lists BTC itself.
const starterSymbols: Record<Market, string> = { fx: 'HYPERLIQUID:BTC', crypto: 'BTCUSDT' };
const starterStudies = ['bollinger-bands', 'supertrend', 'rsi'] as const;

function defaultTab(market: Market): { tab: ChartTab; charts: ChartConfig[] } {
  const chart: ChartConfig = {
    ...makeChart(starterSymbols[market], 'H1'),
    isVolumeShown: true,
    indicators: starterStudies.map((kind) => ({ kind, id: newId(), params: {} })),
  };
  return { tab: makeTab(newId(), [chart.id], 's', ['crosshair'], market), charts: [chart] };
}

function initialState(): WorkspaceState {
  const { tab, charts } = defaultTab('fx');
  const defaults: WorkspaceState = {
    page: 'trading',
    tool: 'cursor',
    market: 'fx',
    activeTabId: tab.id,
    toolboxTab: 'trade',
    sideTab: 'watch',
    inspectorTab: 'trades',
    settingsSection: 'appearance',
    panelWidths: defaultPanelWidths,
    theme: defaultThemeId,
    look: defaultLook,
    depthSymbol: null,
    dialog: null,
    drawingSync: 'layout',
    dock: structuredClone(defaultDockLayout),
    replayMode: 'allCharts',
    replaySpeed: '1x',
    tabs: [tab],
    charts,
    marketTabIds: {},
    profiles: [],
    templates: [],
    activeProfile: 'Default',
    isToolboxShown: true,
    isSideShown: true,
    isNavigatorShown: true,
    isStatusBarShown: true,
    isDataWindowShown: false,
    isChartBarShown: true,
    isMarketWatchShown: true,
    isTradeAssistantShown: false,
    isBacktestPanelShown: false,
    isAgentPanelShown: false,
    isBacktestMode: false,
    isTradeDrawingToolbarShown: false,
    isOneClickEnabled: false,
    hasAcceptedOneClick: false,
    isAnalysisMode: false,
    isAnalysisPositionsShown: false,
    isChartMaximized: false,
    isCrosshairSyncedByDefault: true,
  };
  defaults.profiles = [captureProfile(defaults, 'Default')];
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as (Partial<WorkspaceState> & Record<string, unknown>) | null;
    // MT5 colour schemes gave way to Meridian themes, and MT5 chart windows to layout tabs; the
    // old window fields are read once by `restoreWorkspaceCharts` and dropped.
    const { scheme, layout, activeChartId, windowStack, ...saved } = stored ?? {};
    if (stored && Array.isArray(saved.charts)) {
      const charts = restoreWorkspaceCharts(stored);
      const drawingSync = drawingSyncs.find((candidate) => candidate.key === saved.drawingSync)?.key ?? defaults.drawingSync;
      const replayMode = replayModes.find((candidate) => candidate.key === saved.replayMode)?.key ?? defaults.replayMode;
      const replaySpeed = replaySpeeds.find((candidate) => candidate.key === saved.replaySpeed)?.key ?? defaults.replaySpeed;
      const market = markets.find((candidate) => candidate.key === saved.market)?.key ?? defaults.market;
      const page = pages.find((candidate) => candidate.key === saved.page)?.key ?? defaults.page;
      const marketTabIds = Object.fromEntries(markets.flatMap(({ key }) => typeof saved.marketTabIds?.[key] === 'string' ? [[key, saved.marketTabIds[key]]] : []));
      const restored = { ...defaults, ...saved, ...charts, page, market, marketTabIds, drawingSync, dock: restoreDockLayout(saved.dock), look: restoreLook(saved.look), panelWidths: restorePanelWidths(saved.panelWidths), sideTab: sideTabs.find((candidate) => candidate.key === saved.sideTab)?.key ?? defaults.sideTab, inspectorTab: inspectorTabs.find((candidate) => candidate.key === saved.inspectorTab)?.key ?? defaults.inspectorTab, settingsSection: settingsSections.find((candidate) => candidate.key === saved.settingsSection)?.key ?? defaults.settingsSection, toolboxTab: saved.toolboxTab === 'journal' || tradeLists.some((candidate) => candidate.key === saved.toolboxTab) ? saved.toolboxTab as ToolboxTab : defaults.toolboxTab, replayMode, replaySpeed, profiles: restoreProfiles(saved.profiles), templates: restoreTemplates(saved.templates), dialog: null, depthSymbol: null, tool: 'cursor' as const, isChartMaximized: false, isBacktestMode: false };
      if (!restored.profiles.some((profile) => profile.name === restored.activeProfile)) restored.activeProfile = 'Default';
      if (!restored.profiles.some((profile) => profile.name === 'Default')) restored.profiles = [captureProfile(restored, 'Default'), ...restored.profiles];
      if (saved.defaultChartSettings === undefined) delete restored.defaultChartSettings;
      else restored.defaultChartSettings = restoreSettings(saved.defaultChartSettings);
      if (typeof saved.defaultChartTheme !== 'string') delete restored.defaultChartTheme;
      return restored;
    }
  } catch {
    // Storage can be unavailable or hold a stale shape; fall back to the default profile.
  }
  return defaults;
}

export const workspace = new Store<WorkspaceState>(initialState());

workspace.subscribe(() => {
  const state = workspace.get();
  const { dialog, depthSymbol, tool, isChartMaximized, isBacktestMode, ...persisted } = state;
  persisted.profiles = state.profiles.map((profile) => profile.name === state.activeProfile ? captureProfile(state, profile.name) : profile);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // Persisting the profile is a convenience; the terminal works without it.
  }
});

// The tabs the account in use can show.
export function marketTabs(state: WorkspaceState): ChartTab[] {
  return state.tabs.filter((tab) => tab.market === state.market);
}

export function activeTab(state: WorkspaceState): ChartTab | undefined {
  const tabs = marketTabs(state);
  return tabs.find((tab) => tab.id === state.activeTabId) ?? tabs[0];
}

export function tabOfChart(state: WorkspaceState, chartId: string): ChartTab | undefined {
  return state.tabs.find((tab) => tab.chartIds.includes(chartId));
}

export function activeChart(state: WorkspaceState): ChartConfig | undefined {
  const tab = activeTab(state);
  const id = tab ? tabActiveChartId(tab) : undefined;
  return state.charts.find((chart) => chart.id === id);
}

const noDrawings: readonly Drawing[] = [];

// Drawing lists that arrived from another computer: the chart shows them without offering an undo.
const syncedDrawingLists = new WeakSet<readonly Drawing[]>();

export function markSyncedDrawings(drawings: Drawing[]): Drawing[] {
  syncedDrawingLists.add(drawings);
  return drawings;
}

export const isSyncedDrawings = (drawings: readonly Drawing[]) => syncedDrawingLists.has(drawings);

// Drawings shared across the chart's tab for the chart's symbol.
export function layoutDrawings(state: WorkspaceState, chart: ChartConfig): readonly Drawing[] {
  return tabOfChart(state, chart.id)?.drawings[instrumentKey(chart.symbol)] ?? noDrawings;
}

function updateTab(id: string, patch: Partial<ChartTab> | ((tab: ChartTab) => Partial<ChartTab>)): void {
  workspace.set((state) => ({ tabs: state.tabs.map((tab) => tab.id === id ? { ...tab, ...(typeof patch === 'function' ? patch(tab) : patch) } : tab) }));
}

export function updateChart(id: string, patch: Partial<ChartConfig> | ((chart: ChartConfig) => Partial<ChartConfig>)): void {
  workspace.set((state) => ({
    charts: state.charts.map((chart) => (chart.id === id ? { ...chart, ...(typeof patch === 'function' ? patch(chart) : patch) } : chart)),
  }));
}

export function updateActiveChart(patch: Partial<ChartConfig> | ((chart: ChartConfig) => Partial<ChartConfig>)): void {
  const chart = activeChart(workspace.get());
  if (chart) {
    updateChart(chart.id, patch);
  }
}

// Changes a chart's symbol, and with symbol sync every chart of its tab in the same sync group.
export function setChartSymbol(chartId: string, symbol: string): void {
  const state = workspace.get();
  const tab = tabOfChart(state, chartId);
  const peers = tab && hasSync(tab, 'symbol') ? syncPeers(tab, state.charts, chartId).map((chart) => chart.id) : [];
  const ids = new Set([chartId, ...peers]);
  workspace.set({ charts: state.charts.map((chart) => ids.has(chart.id) ? { ...chart, symbol } : chart) });
}

export function setChartTimeframe(chartId: string, timeframe: ChartTimeframe): void {
  const state = workspace.get();
  const tab = tabOfChart(state, chartId);
  const peers = tab && hasSync(tab, 'interval') ? syncPeers(tab, state.charts, chartId).map((chart) => chart.id) : [];
  const ids = new Set([chartId, ...peers]);
  workspace.set({ charts: state.charts.map((chart) => ids.has(chart.id) ? { ...chart, timeframe } : chart) });
}

function withChartDefaults(state: WorkspaceState, chart: ChartConfig): ChartConfig {
  return {
    ...chart,
    ...(state.defaultChartSettings ? { settings: structuredClone(state.defaultChartSettings) } : {}),
    ...(state.defaultChartTheme ? { theme: state.defaultChartTheme } : {}),
  };
}

function newChart(state: WorkspaceState, symbol: string, timeframe?: ChartTimeframe): ChartConfig {
  return withChartDefaults(state, makeChart(symbol, timeframe ?? activeChart(state)?.timeframe ?? 'H1'));
}

// The chart menu's theme is for one chart, and charts opened later start with it. The chart drops
// colours of its own so the theme shows, and so do the settings new charts start with.
export function setChartTheme(chartId: string, theme: string | undefined): void {
  workspace.set((state) => ({
    charts: state.charts.map((chart) => chart.id === chartId ? { ...chart, theme, ...(chart.settings ? { settings: withThemeColors(chart.settings) } : {}) } : chart),
    defaultChartTheme: theme,
    ...(state.defaultChartSettings ? { defaultChartSettings: withThemeColors(state.defaultChartSettings) } : {}),
  }));
}

// Opens a chart in a tab of its own.
export function openChart(symbol: string, timeframe?: ChartTimeframe): void {
  const state = workspace.get();
  const chart = newChart(state, symbol, timeframe);
  const tab = makeTab(newId(), [chart.id], 's', state.isCrosshairSyncedByDefault ? ['crosshair'] : [], state.market);
  workspace.set((current) => ({ charts: [...current.charts, chart], tabs: [...current.tabs, tab], activeTabId: tab.id, isChartMaximized: false }));
}

// A new tab with a copy of the active chart, as TradingView's new tab does.
export function openTab(): void {
  const source = activeChart(workspace.get());
  if (!source) return;
  openChart(source.symbol, source.timeframe);
}

// A new tab that starts as a copy of another: its charts, drawings, studies and settings.
export function openTabCopy(tabId: string): void {
  workspace.set((state) => {
    const tab = state.tabs.find((candidate) => candidate.id === tabId);
    if (!tab) return {};
    const copy = copiedTab(tab, state.charts, newId);
    return { charts: [...state.charts, ...copy.charts], tabs: [...state.tabs, copy.tab], activeTabId: copy.tab.id, isChartMaximized: false };
  });
}

// Chart Settings for every open chart, and optionally their chart type. With `isDefault`, charts
// opened later start with them too.
export function applyChartSettingsToAll(settings: ChartSettings, type?: ChartType, isDefault = false): void {
  workspace.set((state) => ({
    charts: state.charts.map((chart) => ({ ...chart, settings: structuredClone(settings), ...(type ? { type } : {}) })),
    ...(isDefault ? { defaultChartSettings: structuredClone(settings) } : {}),
  }));
}

// Closing the tab in front brings its neighbour of the same market forward.
function withoutTab(state: WorkspaceState, tabId: string): Partial<WorkspaceState> {
  const shown = marketTabs(state);
  const index = shown.findIndex((tab) => tab.id === tabId);
  const tab = state.tabs.find((candidate) => candidate.id === tabId);
  if (!tab) return {};
  const rest = shown.filter((candidate) => candidate.id !== tabId);
  const activeTabId = activeTab(state)?.id === tabId ? rest[Math.min(Math.max(index, 0), rest.length - 1)]?.id ?? '' : state.activeTabId;
  return { tabs: state.tabs.filter((candidate) => candidate.id !== tabId), activeTabId, charts: state.charts.filter((chart) => !tab.chartIds.includes(chart.id)), isChartMaximized: false };
}

export function closeTab(tabId: string): void {
  workspace.set((state) => withoutTab(state, tabId));
}

// In a multi-chart tab the layout steps down to fit the charts left; the last chart closes its tab.
export function closeChart(id: string): void {
  workspace.set((state) => {
    const tab = tabOfChart(state, id);
    if (!tab || tab.chartIds.length === 1) return tab ? withoutTab(state, tab.id) : { charts: state.charts.filter((chart) => chart.id !== id) };
    return {
      tabs: state.tabs.map((candidate) => candidate.id === tab.id ? withoutChart(tab, id) : candidate),
      charts: state.charts.filter((chart) => chart.id !== id),
      isChartMaximized: state.isChartMaximized && visibleChartIds(withoutChart(tab, id)).length > 1,
    };
  });
}

// Follows the account to its market: that market's tabs come back with the one last in front. A
// market shown for the first time starts with its default layout.
export function setMarket(market: Market): void {
  workspace.set((state) => {
    if (state.market === market) return {};
    const marketTabIds = { ...state.marketTabIds, [state.market]: activeTab(state)?.id ?? '' };
    const tabs = state.tabs.filter((tab) => tab.market === market);
    if (tabs.length || market in state.marketTabIds) {
      const activeTabId = tabs.find((tab) => tab.id === state.marketTabIds[market])?.id ?? tabs[0]?.id ?? '';
      return { market, marketTabIds, activeTabId, isChartMaximized: false };
    }
    const { tab, charts } = defaultTab(market);
    return { market, marketTabIds, tabs: [...state.tabs, tab], charts: [...state.charts, ...charts.map((chart) => withChartDefaults(state, chart))], activeTabId: tab.id, isChartMaximized: false };
  });
}

export function focusTab(tabId: string): void {
  workspace.set({ activeTabId: tabId, isChartMaximized: false });
}

// Puts a tab in front of another in the tab bar, or last for null.
export function moveTab(tabId: string, beforeTabId: string | null): void {
  workspace.set((state) => {
    const tab = state.tabs.find((candidate) => candidate.id === tabId);
    if (!tab || tabId === beforeTabId) return {};
    const rest = state.tabs.filter((candidate) => candidate.id !== tabId);
    const index = beforeTabId === null ? -1 : rest.findIndex((candidate) => candidate.id === beforeTabId);
    return { tabs: index < 0 ? [...rest, tab] : [...rest.slice(0, index), tab, ...rest.slice(index)] };
  });
}

export function focusChart(id: string): void {
  const state = workspace.get();
  const tab = tabOfChart(state, id);
  if (!tab || state.activeTabId === tab.id && tab.activeChartId === id) return;
  workspace.set({ activeTabId: tab.id, tabs: state.tabs.map((candidate) => candidate.id === tab.id ? { ...candidate, activeChartId: id } : candidate) });
}

// Tab and Shift+Tab: the next or previous chart of the layout in reading order. A maximized
// layout shows the chart it moves to.
export function stepChart(step: 1 | -1): void {
  const tab = activeTab(workspace.get());
  if (tab) focusChart(steppedChartId(tab, step));
}

export function moveChart(chartId: string, step: 1 | -1): void {
  const tab = tabOfChart(workspace.get(), chartId);
  if (tab) updateTab(tab.id, (current) => withChartMoved(current, chartId, step));
}

export function toggleMaximized(): void {
  workspace.set((state) => {
    const tab = activeTab(state);
    return { isChartMaximized: !state.isChartMaximized && !!tab && visibleChartIds(tab).length > 1 };
  });
}

// Choosing a layout also restores a maximized chart, so picking the current one does just that.
export function setTabLayout(tabId: string, layout: LayoutKey): void {
  workspace.set((state) => {
    const tab = state.tabs.find((candidate) => candidate.id === tabId);
    const source = tab && state.charts.find((chart) => chart.id === tabActiveChartId(tab));
    if (!tab || !source) return { isChartMaximized: false };
    const clone = (): ChartConfig => ({
      ...structuredClone(source),
      id: newId(),
      drawings: [],
      indicators: source.indicators.map((indicator) => ({ ...structuredClone(indicator), id: newId() })),
    });
    const { tab: next, added } = withLayout(tab, layout, clone);
    return { tabs: state.tabs.map((candidate) => candidate.id === tabId ? next : candidate), charts: [...state.charts, ...added], isChartMaximized: false };
  });
}

// The tab's layout, its charts in slot order (the first ones fill the slots, the rest stay hidden)
// and that layout's divider sizes, in one change.
export function arrangeTab(tabId: string, layout: LayoutKey, chartIds: readonly string[], sizes: SplitSizes): void {
  updateTab(tabId, (tab) => ({ layout, chartIds: [...chartIds, ...tab.chartIds.filter((id) => !chartIds.includes(id))], sizes: { ...tab.sizes, [layout]: sizes } }));
}

export function setTabSizes(tabId: string, sizes: SplitSizes): void {
  updateTab(tabId, (tab) => ({ sizes: { ...tab.sizes, [tab.layout]: sizes } }));
}

export function resetTabSizes(tabId: string): void {
  updateTab(tabId, (tab) => ({ sizes: Object.fromEntries(Object.entries(tab.sizes).filter(([key]) => key !== tab.layout)) }));
}

// Turning symbol or interval sync on brings each group into line: the active chart's group
// follows the active chart, any other group its first chart.
function aligned(tab: ChartTab, charts: readonly ChartConfig[], field: 'symbol' | 'timeframe'): ChartConfig[] {
  const members = tab.chartIds.map((id) => charts.find((chart) => chart.id === id)).filter((chart): chart is ChartConfig => !!chart);
  const active = members.find((chart) => chart.id === tabActiveChartId(tab));
  const leaders = new Map<LinkGroup | undefined, ChartConfig>();
  if (active) leaders.set(active.linkGroup, active);
  for (const chart of members) if (!leaders.has(chart.linkGroup)) leaders.set(chart.linkGroup, chart);
  const ids = new Set(tab.chartIds);
  return charts.map((chart) => ids.has(chart.id) ? { ...chart, [field]: leaders.get(chart.linkGroup)![field] } : chart);
}

export function toggleLayoutSync(tabId: string, sync: LayoutSync): void {
  workspace.set((state) => {
    const tab = state.tabs.find((candidate) => candidate.id === tabId);
    if (!tab) return {};
    const isOn = !tab.syncs.includes(sync);
    const next = { ...tab, syncs: isOn ? [...tab.syncs, sync] : tab.syncs.filter((candidate) => candidate !== sync) };
    const charts = isOn && sync === 'symbol' ? aligned(next, state.charts, 'symbol') : isOn && sync === 'interval' ? aligned(next, state.charts, 'timeframe') : state.charts;
    return {
      tabs: state.tabs.map((candidate) => candidate.id === tabId ? next : candidate),
      charts,
      ...(sync === 'crosshair' ? { isCrosshairSyncedByDefault: isOn } : {}),
    };
  });
}

// Joining a group with symbol or interval sync on takes the group's symbol and interval.
export function setLinkGroup(chartId: string, linkGroup: LinkGroup | undefined): void {
  workspace.set((state) => {
    const tab = tabOfChart(state, chartId);
    const leader = tab?.chartIds.map((id) => state.charts.find((chart) => chart.id === id)).find((chart) => chart && chart.id !== chartId && chart.linkGroup === linkGroup);
    return {
      charts: state.charts.map((chart) => {
        if (chart.id !== chartId) return chart;
        const { linkGroup: previous, ...rest } = chart;
        return {
          ...rest,
          ...(linkGroup ? { linkGroup } : {}),
          ...(leader && hasSync(tab, 'symbol') ? { symbol: leader.symbol } : {}),
          ...(leader && hasSync(tab, 'interval') ? { timeframe: leader.timeframe } : {}),
        };
      }),
    };
  });
}

export function setLayoutDrawings(chartId: string, symbol: string, drawings: readonly Drawing[]): void {
  const tab = tabOfChart(workspace.get(), chartId);
  if (!tab) return;
  const key = instrumentKey(symbol);
  updateTab(tab.id, (current) => {
    const rest = Object.fromEntries(Object.entries(current.drawings).filter(([candidate]) => candidate !== key));
    return { drawings: drawings.length ? { ...rest, [key]: [...drawings] } : rest };
  });
}

export function setDrawingSync(drawingSync: DrawingSync): void {
  workspace.set({ drawingSync });
}

// Copies the chart's studies to every other chart of its tab, replacing theirs.
export function applyIndicatorsToLayout(chartId: string): void {
  workspace.set((state) => {
    const tab = tabOfChart(state, chartId);
    const source = state.charts.find((chart) => chart.id === chartId);
    if (!tab || !source) return {};
    const others = new Set(tab.chartIds.filter((id) => id !== chartId));
    return { charts: state.charts.map((chart) => others.has(chart.id) ? { ...chart, indicators: source.indicators.map((indicator) => ({ ...structuredClone(indicator), id: newId() })) } : chart) };
  });
}

// The chart fills in the study's default inputs when it adds it.
export function addIndicator(chartId: string, kind: string, params: Record<string, InputValue> = {}): void {
  updateChart(chartId, (chart) => ({ indicators: [...chart.indicators, { id: newId(), kind, params }] }));
}

const tradeDialogs: ReadonlySet<Dialog['kind']> = new Set(['order', 'modifyPosition', 'modifyOrder', 'closeBy', 'manage']);

export function isTradeDialog(dialog: Dialog): boolean {
  return tradeDialogs.has(dialog.kind);
}

export function openDialog(dialog: Dialog | PageDialog): void {
  if (isPageDialog(dialog)) {
    if (dialog.kind === 'login' || dialog.kind === 'accounts') {
      showAccountsView(dialog.kind === 'login' ? { kind: 'signIn', ...(dialog.profileId ? { profileId: dialog.profileId } : {}) } : null);
      workspace.set({ page: 'accounts' });
    } else openSettings(pageDialogSections[dialog.kind]);
    return;
  }
  // Every trading entry point reaches the tickets through here, so this is the one gate that
  // keeps analysis mode from placing or changing trades, whatever menu or shortcut asked. A ticket
  // opened from a replaying chart is refused too; the reason shows in the replay toolbar. So is one for
  // a data feed's market, or from a chart of one; the chart's own controls say why.
  const state = workspace.get();
  if (state.isAnalysisMode && isTradeDialog(dialog)) return;
  if (dialog.kind === 'order' && [dialog.symbol, state.charts.find((chart) => chart.id === dialog.chartId)?.symbol].some((symbol) => symbol !== undefined && !canTradeSymbol(symbol))) return;
  if (dialog.kind === 'order' && isReplayingChart(replay.get().session, dialog.chartId)) {
    replay.set((state) => (state.session ? { session: { ...state.session, notice: `${replayTradingHint}.` } } : state));
    return;
  }
  workspace.set({ dialog });
}

function setDock(patch: (dock: DockLayout) => Partial<DockLayout>): void {
  workspace.set((state) => ({ dock: { ...state.dock, ...patch(state.dock) } }));
}

// Moving a panel also shows it, so a menu's "Dock Right" never leaves it hidden.
export function moveDockPanel(panel: DockPanel, side: DockSide): void {
  const flag = dockPanels.find((candidate) => candidate.key === panel)!.flag;
  workspace.set((state) => ({ [flag]: true, dock: { ...state.dock, sides: { ...state.dock.sides, [panel]: side } } }));
}

export function setDockWidth(side: DockSide, width: number): void {
  setDock((dock) => ({ widths: { ...dock.widths, [side]: clampDockWidth(width) } }));
}

export function setDockWeights(weights: DockLayout['weights']): void {
  setDock(() => ({ weights }));
}

export function resetDockWeights(items: readonly StackItem[]): void {
  setDock((dock) => ({ weights: withoutWeights(dock.weights, items) }));
}

export function setPanelWidth(panel: SizedPanel, width: number, room?: number): void {
  workspace.set((state) => ({ panelWidths: { ...state.panelWidths, [panel]: clampPanelWidth(panel, width, room) } }));
}

export function openSettings(section?: SettingsSection): void {
  workspace.set({ page: 'settings', ...(section ? { settingsSection: section } : {}) });
}

export function setToolboxHeight(height: number, available?: number): void {
  setDock(() => ({ toolboxHeight: clampToolboxHeight(height, available) }));
}

export function toggleAnalysisMode(): void {
  workspace.set((state) => state.isAnalysisMode
    ? { isAnalysisMode: false }
    : {
      isAnalysisMode: true,
      page: 'trading',
      tool: state.tool === 'riskOrder' ? 'cursor' : state.tool,
      depthSymbol: null,
      dialog: state.dialog && isTradeDialog(state.dialog) ? null : state.dialog,
    });
}

export function toggleAnalysisPositions(): void {
  workspace.set((state) => ({ isAnalysisPositionsShown: !state.isAnalysisPositionsShown }));
}

export function closeDialog(): void {
  workspace.set({ dialog: null });
}

export function saveProfile(name: string): void {
  const state = workspace.get();
  const profile = captureProfile(state, name);
  const profiles = state.profiles.map((candidate) => candidate.name === state.activeProfile ? captureProfile(state, candidate.name) : candidate);
  workspace.set({ profiles: [...profiles.filter((candidate) => candidate.name !== profile.name), profile], activeProfile: profile.name });
}

export function loadProfile(name: string): void {
  const state = workspace.get();
  if (name === state.activeProfile) return;
  const profile = state.profiles.find((candidate) => candidate.name === name);
  if (!profile) return;
  const profiles = state.profiles.map((candidate) => candidate.name === state.activeProfile ? captureProfile(state, candidate.name) : candidate);
  const { name: profileName, ...settings } = structuredClone(profile);
  workspace.set({ ...settings, profiles, activeProfile: profileName, dialog: null, tool: 'cursor', isChartMaximized: false });
}

export function removeProfile(name: string): void {
  if (name === 'Default') throw new Error('The default profile cannot be removed.');
  if (name === workspace.get().activeProfile) throw new Error('Switch to another profile before removing the current profile.');
  workspace.set((state) => ({ profiles: state.profiles.filter((profile) => profile.name !== name) }));
}

export function saveTemplate(chartId: string, name: string): void {
  const state = workspace.get();
  const chart = state.charts.find((candidate) => candidate.id === chartId);
  if (!chart) throw new Error('This chart has been closed.');
  const template = captureTemplate(chart, name);
  workspace.set({ templates: [...state.templates.filter((candidate) => candidate.name !== template.name), template] });
}

export function loadTemplate(chartId: string, name: string): void {
  const template = workspace.get().templates.find((candidate) => candidate.name === name);
  if (!template) return;
  updateChart(chartId, (chart) => applyTemplate(chart, template, newId));
}
