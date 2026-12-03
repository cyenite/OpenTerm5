import { useLayoutEffect, useMemo } from 'react';
import { setChartType, setTimeframe, showSymbol, togglePanel } from '../lib/commands';
import { chartInstance, chartUi } from '../lib/chart-instances';
import { openMenuAt } from '../lib/context-menu';
import { indicatorFavorites } from '../lib/indicator-favorites';
import { favoriteIndicatorItems, toggleIndicatorsDialog } from '../lib/indicator-menu';
import { timeframeFavorites, timeframeMenuItems, toolbarTimeframes } from '../lib/timeframe-favorites';
import { session, signingIn } from '../lib/session';
import { useStore } from '../lib/store';
import { useCompactLevel } from '../lib/compact-level';
import { useWatchedSpecs } from '../lib/watchlists';
import { drawingSyncs } from '../lib/chart-layouts';
import { visibleChartIds } from '../lib/chart-tabs';
import { exitReplay, replay, setReplayMode, startReplay } from '../lib/replay';
import { replayModes } from '../lib/replay-model';
import { drawingSyncMenuItems } from '../lib/layout-menu';
import { activeChart, activeTab, chartTypes, openDialog, workspace, type ChartType, type WorkspaceState } from '../lib/workspace';
import { LayoutPicker } from './chart/LayoutPicker';
import type { MenuItem } from './MenuBar';
import { SymbolSearch } from './SymbolSearch';
import { SymbolName } from './SymbolName';
import { canTradeSymbol, dataOnlyHint } from '../../shared/feeds';
import { chartSymbols, feedSymbols, loadFeedSymbols } from '../lib/feed-symbols';
import { hintProps, type HintContent } from './ui/Hint';
import { Icon, type IconName } from './ui/Icon';
import { Glyph, type GlyphName } from './ui/Glyph';
import { openPalette } from '../lib/palette';
import { priceAlerts } from '../lib/price-alerts';

interface ToolButtonProps {
  hint: HintContent;
  icon?: IconName;
  glyph?: GlyphName;
  text?: string;
  count?: number;
  isActive?: boolean;
  isPrimary?: boolean;
  isDisabled?: boolean;
  hasMenu?: boolean;
  // The toolbar level from which the label is dropped, and the one from which the whole button
  // moves into the More menu (see `Toolbar`).
  textLevel?: number;
  moveLevel?: number;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

export function ToolButton({ hint, icon, glyph, text, count, isActive, isPrimary, isDisabled, hasMenu, textLevel, moveLevel, onClick }: ToolButtonProps) {
  const className = ['tbtn', 'tap', 'tool-button', isActive && 'is-on', isPrimary && 'is-primary', text && 'has-text', hasMenu && 'has-menu'].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      className={className}
      aria-label={hint.title}
      aria-keyshortcuts={hint.shortcut}
      aria-pressed={hasMenu ? undefined : isActive}
      aria-haspopup={hasMenu ? 'menu' : undefined}
      aria-disabled={isDisabled || undefined}
      data-text-level={textLevel}
      data-move-level={moveLevel}
      onClick={(event) => { if (!isDisabled) onClick(event); }}
      {...hintProps(hint)}
    >
      {glyph ? <Glyph name={glyph} /> : icon && <Icon name={icon} size={14} />}
      {text && <span className="tool-text">{text}</span>}
      {!!count && <span className="tool-count">{count}</span>}
      {hasMenu && <Glyph name="chevronDown" size={10} isBold />}
    </button>
  );
}

interface IndicatorsButtonProps {
  chartId: string | undefined;
}

// TradingView's pair: the button toggles the Indicators dialog, and the arrow beside it, shown
// once something is starred, lists the favourites.
export function IndicatorsButton({ chartId }: IndicatorsButtonProps) {
  const hasFavorites = useStore(indicatorFavorites, (state) => state.types.length > 0);
  const count = useStore(workspace, (state) => state.charts.find((chart) => chart.id === chartId)?.indicators.length ?? 0);
  const isOpen = useStore(workspace, (state) => state.dialog?.kind === 'indicators');
  return (
    <span className="tool-split">
      <ToolButton glyph="fx" text="Indicators" textLevel={mainTextLevel} count={count} isActive={isOpen} hint={{ title: 'Indicators', shortcut: '/', description: 'Every indicator in one place: built-in studies, MetaTrader formulas and Pine scripts.' }} onClick={toggleIndicatorsDialog} />
      {hasFavorites && <ToolButton hasMenu hint={{ title: 'Favorite Indicators', description: 'The indicators you starred in the Indicators dialog.' }} onClick={(event) => menuBelow(event, favoriteIndicatorItems(chartId))} />}
    </span>
  );
}

interface ToolGroupProps {
  label: string;
  children: React.ReactNode;
}

export function ToolGroup({ label, children }: ToolGroupProps) {
  return <div className="toolbar-group" role="group" aria-label={label}>{children}</div>;
}

export const chartTypeIcons: Record<ChartType, IconName> = { bars: 'bars', candles: 'candles', hollow: 'hollow', line: 'line', area: 'area', baseline: 'baseline', heikinashi: 'heikinashi' };

const menuBelow = (event: React.MouseEvent<HTMLElement>, items: readonly MenuItem[]) => {
  const box = event.currentTarget.getBoundingClientRect();
  openMenuAt(box.left, box.bottom + 4, items, event.currentTarget.ownerDocument.defaultView ?? window);
};

// The toolbar gives way in steps as it runs out of room, least needed first:
// 1. the labels of Draw and Risk order go;
// 2. Undo, Redo, the drawing tools switch and drawing sync move into the More menu;
// 3. the bar tightens and the labels of Alert and Replay go;
// 4. the label of Indicators goes, and the bar may wrap.
const compactLevels = 4;
const sideTextLevel = 1;
const moveLevel = 2;
const nextTextLevel = 3;
const mainTextLevel = 4;

interface ChartPickerProps {
  // A pop-out window's chart; the toolbar's pickers follow the active chart.
  chartId?: string;
}

const pickedChart = (state: WorkspaceState, chartId: string | undefined) => chartId ? state.charts.find((chart) => chart.id === chartId) : activeChart(state);

export function SymbolPicker({ chartId }: ChartPickerProps) {
  const symbol = useStore(workspace, (state) => pickedChart(state, chartId)?.symbol);
  const signIn = useStore(session, signingIn);
  const brokerSymbols = useStore(session, (state) => state.symbols);
  const feeds = useStore(feedSymbols, (state) => state.symbols);
  const symbols = chartSymbols(brokerSymbols, feeds);
  const watchedSpecs = useWatchedSpecs();
  const watched = useMemo(() => new Set(watchedSpecs.map((spec) => spec.name)), [watchedSpecs]);
  return (
    <div className="chart-symbol" title={symbol ? symbols[symbol]?.description : undefined}>
      <strong>{symbol ? <SymbolName symbol={symbol} /> : 'No chart'}</strong>
      <SymbolSearch symbols={symbols} watched={watched} signIn={signIn} onPick={showSymbol} onFocus={() => void loadFeedSymbols()} label="Change symbol" placeholder="Symbol search" />
    </div>
  );
}

interface SymbolButtonProps {
  // The large form heads the chart in Trade mode; the small one sits in the top bar with the price.
  isLarge?: boolean;
}

// The instrument in front. Pressing it opens the palette, where a symbol is one search away.
export function SymbolButton({ isLarge = false }: SymbolButtonProps) {
  const symbol = useStore(workspace, (state) => activeChart(state)?.symbol);
  const description = useStore(session, (state) => symbol ? state.symbols[symbol]?.description : undefined);
  return (
    <button type="button" className={`tap symbol-button${isLarge ? ' is-large' : ' tbtn'}`} aria-label="Change symbol" title="Change symbol (or type on the chart)" onClick={() => { void loadFeedSymbols(); openPalette(); }}>
      <span className="symbol-button-name">{symbol ? <SymbolName symbol={symbol} /> : 'No chart'}</span>
      <span className="symbol-button-chevron"><Glyph name="chevronDown" size={10} isBold /></span>
      {isLarge && description && <span className="symbol-button-desc">{description}</span>}
    </button>
  );
}

// The toolbar's timeframes are the favourites starred in the menu, which lists them all. A thumb
// springs to the one in use.
export function TimeframePicker({ chartId }: ChartPickerProps) {
  const timeframe = useStore(workspace, (state) => pickedChart(state, chartId)?.timeframe);
  const favorites = useStore(timeframeFavorites, (state) => state.labels);
  const shown = toolbarTimeframes(favorites, timeframe);
  const index = timeframe ? shown.indexOf(timeframe) : -1;
  return (
    <div className="tf-group" role="group" aria-label="Timeframe">
      {index >= 0 && <span className="thumb" style={{ left: `calc(${index} * var(--tfw))`, width: 'var(--tfw)' }} />}
      {shown.map((candidate) => (
        <button key={candidate} type="button" className={`seg tap${timeframe === candidate ? ' is-on' : ''}`} aria-pressed={timeframe === candidate} aria-disabled={!timeframe || undefined} onClick={() => { if (timeframe) setTimeframe(candidate); }} {...hintProps({ title: `Timeframe ${candidate}`, description: 'The period each bar on the active chart covers. Type a timeframe on the chart (15, 4h, 1D) to change it from the keyboard.' })}>{candidate}</button>
      ))}
      <ToolButton hasMenu isDisabled={!timeframe} hint={{ title: 'All Timeframes', description: 'Seconds, minutes, hours, days, weeks and months. Star one to keep it on the toolbar.' }} onClick={(event) => menuBelow(event, timeframeMenuItems(timeframe, setTimeframe))} />
    </div>
  );
}

export function ChartTypePicker({ chartId }: ChartPickerProps) {
  const type = useStore(workspace, (state) => pickedChart(state, chartId)?.type);
  const current = chartTypes.find((candidate) => candidate.key === type) ?? chartTypes[1];
  const items: MenuItem[] = chartTypes.map((candidate) => ({ label: candidate.label, shortcut: candidate.shortcut, isChecked: candidate.key === type, action: () => setChartType(candidate.key) }));
  return <ToolButton icon={chartTypeIcons[current.key]} hasMenu isDisabled={!type} hint={{ title: `Chart Type: ${current.label}`, description: 'Candles, bars, line, area, baseline or Heikin Ashi.' }} onClick={(event) => menuBelow(event, items)} />;
}

interface ReplayButtonProps {
  isDisabled: boolean;
}

// In a multi-chart tab the mode menu beside it chooses between replaying every chart on one clock
// and replaying the active chart alone.
function ReplayButton({ isDisabled }: ReplayButtonProps) {
  const tab = useStore(workspace, activeTab);
  const mode = useStore(workspace, (state) => state.replayMode);
  const isReplaying = useStore(replay, (state) => !!state.session && state.session.purpose === 'replay' && state.session.tabId === tab?.id);
  // A backtest runs its own clock; bar replay waits until it ends.
  const isBacktesting = useStore(replay, (state) => state.session?.purpose === 'backtest');
  const isMultiChart = !!tab && visibleChartIds(tab).length > 1;
  const modes: MenuItem[] = replayModes.map((candidate) => ({ label: candidate.label, isChecked: candidate.key === mode, action: () => setReplayMode(candidate.key) }));
  const current = replayModes.find((candidate) => candidate.key === mode) ?? replayModes[0];
  return (
    <>
      <ToolButton glyph="replay" text="Replay" textLevel={nextTextLevel} isActive={isReplaying} isDisabled={isDisabled || isBacktesting} hint={{ title: 'Bar Replay', description: isBacktesting ? 'End the backtest session to use bar replay.' : isMultiChart ? `Hide the later bars and play forward from a bar you pick. ${current.description}` : 'Hide the later bars and play the chart forward from a bar you pick.' }} onClick={() => (isReplaying ? exitReplay() : startReplay())} />
      {isMultiChart && !isBacktesting && <ToolButton hasMenu hint={{ title: `Replay: ${current.label}`, description: 'Replay every chart of the layout together, or only the active chart.' }} onClick={(event) => menuBelow(event, modes)} />}
    </>
  );
}

// TradingView shows drawing sync only where there is another chart to sync with.
function DrawingSyncMenu() {
  const isMultiChart = useStore(workspace, (state) => { const tab = activeTab(state); return !!tab && visibleChartIds(tab).length > 1; });
  const drawingSync = useStore(workspace, (state) => state.drawingSync);
  const current = drawingSyncs.find((candidate) => candidate.key === drawingSync) ?? drawingSyncs[0];
  if (!isMultiChart) return null;
  return <ToolButton icon="link" hasMenu moveLevel={moveLevel} isActive={drawingSync !== 'off'} hint={{ title: `Sync Drawings: ${current.label}`, description: current.description }} onClick={(event) => menuBelow(event, drawingSyncMenuItems())} />;
}

// The Risk Order tool plans a trade with lines on the chart; the ticket and One-click live in the
// trading panel.
function RiskOrderButton() {
  const tool = useStore(workspace, (state) => state.tool);
  const symbol = useStore(workspace, (state) => activeChart(state)?.symbol);
  const isDataOnly = symbol !== undefined && !canTradeSymbol(symbol);
  return <ToolButton glyph="target" text="Risk order" textLevel={sideTextLevel} isActive={tool === 'riskOrder'} isDisabled={isDataOnly} hint={{ title: 'Risk Order', description: isDataOnly ? `${dataOnlyHint(symbol)}.` : 'Drag the entry, then the stop loss and take profit on the chart; the volume follows your risk setting.' }} onClick={() => workspace.set({ tool: tool === 'riskOrder' ? 'cursor' : 'riskOrder' })} />;
}

interface AlertButtonProps {
  symbol: string | undefined;
}

// The count is the alerts still armed on the instrument in front.
function AlertButton({ symbol }: AlertButtonProps) {
  const count = useStore(priceAlerts, (state) => state.alerts.filter((alert) => alert.isEnabled && alert.triggeredAt === null && alert.symbol === symbol).length);
  return <ToolButton glyph="alert" text="Alert" textLevel={nextTextLevel} count={count} hint={{ title: 'Price Alerts', description: count ? `${count} armed on ${symbol}. Get notified when price reaches a level.` : 'Get notified when price reaches a level.' }} onClick={() => openDialog({ kind: 'alerts' })} />;
}

// The chart's own controls, in a row above it: what each bar covers, how it is drawn, what is
// drawn on it, and how the charts are arranged. The three most used keep their words; the rest
// are pictures, and what is used least waits in the More menu.
export function Toolbar() {
  const state = useStore(workspace, (current) => current);
  const isAnalysis = state.isAnalysisMode;
  const chart = activeChart(state);
  const hasChart = chart !== undefined;
  const ui = useStore(chartUi, (current) => (chart ? current.byId[chart.id] : undefined));
  const engine = () => chartInstance(chart?.id);
  const { element: toolbar, level } = useCompactLevel<HTMLDivElement>(compactLevels);
  const tab = activeTab(state);
  const isMultiChart = !!tab && visibleChartIds(tab).length > 1;

  // What a chart draws in its top corner (legend, one-click strip, status) starts below the
  // toolbar, however many rows it takes, so its height is published as `--tbh`.
  useLayoutEffect(() => {
    const bar = toolbar.current;
    const host = bar?.parentElement;
    if (!bar || !host) return;
    const publish = () => host.style.setProperty('--tbh', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    const observer = new ResizeObserver(publish);
    observer.observe(bar);
    publish();
    return () => { observer.disconnect(); host.style.removeProperty('--tbh'); };
  }, [toolbar]);

  // Always there: the chart's objects, its settings and its picture. Joined by whatever the bar
  // had no room for.
  const moved: MenuItem[] = level < moveLevel ? [] : [
    { label: 'Undo', shortcut: 'Ctrl+Z', isDisabled: !ui?.canUndo, action: () => engine()?.undo() },
    { label: 'Redo', shortcut: 'Ctrl+Y', isDisabled: !ui?.canRedo, action: () => engine()?.redo() },
    ...(isAnalysis ? [] : [{ label: 'Drawing tools', isChecked: state.isTradeDrawingToolbarShown, action: () => togglePanel('isTradeDrawingToolbarShown') }]),
    ...(isMultiChart ? [{ label: 'Sync drawings', items: drawingSyncMenuItems() }] : []),
    { label: '', isSeparator: true },
  ];
  const more: MenuItem[] = [
    ...moved,
    { label: 'Object tree', isChecked: !!ui?.isObjectTreeShown, isDisabled: !ui, action: () => engine()?.toggleObjectTree() },
    { label: 'Chart settings…', isDisabled: !ui, action: () => engine()?.openChartSettings() },
    { label: 'Save chart image', isDisabled: !hasChart, action: () => window.dispatchEvent(new Event('openterm:chart-image')) },
  ];

  return (
    <div ref={toolbar} className="glass tb chart-toolbar mv" data-level={level} role="toolbar" aria-label="Chart">
      <TimeframePicker />
      <span className="toolbar-divider" />
      <ToolGroup label="Chart">
        <ChartTypePicker />
        <IndicatorsButton chartId={chart?.id} />
        {!state.isBacktestMode && <AlertButton symbol={chart?.symbol} />}
        {!state.isBacktestMode && <ReplayButton isDisabled={!ui} />}
      </ToolGroup>
      <span className="toolbar-divider" />
      <ToolGroup label="Layout">
        <LayoutPicker />
        <DrawingSyncMenu />
      </ToolGroup>
      <span className="toolbar-divider" />
      <ToolGroup label="Tools">
        {!isAnalysis && <ToolButton glyph="pencil" text="Draw" textLevel={sideTextLevel} moveLevel={moveLevel} isActive={state.isTradeDrawingToolbarShown} hint={{ title: 'Drawing Tools', description: 'Show or hide the drawing tools beside the chart.' }} onClick={() => togglePanel('isTradeDrawingToolbarShown')} />}
        {!isAnalysis && <RiskOrderButton />}
        <ToolButton glyph="undo" moveLevel={moveLevel} isDisabled={!ui?.canUndo} hint={{ title: 'Undo', shortcut: 'Ctrl+Z', description: 'Undo the last change to drawings or indicators.' }} onClick={() => engine()?.undo()} />
        <ToolButton glyph="redo" moveLevel={moveLevel} isDisabled={!ui?.canRedo} hint={{ title: 'Redo', shortcut: 'Ctrl+Y' }} onClick={() => engine()?.redo()} />
      </ToolGroup>
      <span className="toolbar-divider" />
      <ToolButton glyph="more" hasMenu hint={{ title: 'More', description: 'The object tree, chart settings and saving the chart as an image.' }} onClick={(event) => menuBelow(event, more)} />
    </div>
  );
}
