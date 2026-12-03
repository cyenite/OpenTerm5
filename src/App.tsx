import { useEffect, useLayoutEffect, useState } from 'react';
import { CloseByDialog } from './components/dialogs/CloseByDialog';
import { ManagePositionDialog } from './components/dialogs/ManagePositionDialog';
import { AutomationPage } from './components/pages/AutomationPage';
import { TradeCopierPage } from './components/pages/TradeCopierPage';
import { SignalsPage } from './components/pages/SignalsPage';
import { JournalingPage } from './components/pages/JournalingPage';
import { SettingsPage } from './components/pages/SettingsPage';
import { AccountsPage } from './components/pages/AccountsPage';
import { JournalingNotice } from './components/journaling/JournalingNotice';
import { PriceAlertNotice } from './components/PriceAlertNotice';
import { DrawingObjectsDialog } from './components/dialogs/DrawingObjectsDialog';
import { SymbolSpecificationDialog } from './components/dialogs/SymbolSpecificationDialog';
import { PriceAlertsDialog } from './components/dialogs/PriceAlertsDialog';
import { WorkspacePresetDialog } from './components/dialogs/WorkspacePresetDialog';
import { IndicatorsDialog } from './components/dialogs/IndicatorsDialog';
import { BacktestDialog } from './components/backtest/BacktestDialog';
import { BacktestPanel } from './components/backtest/BacktestPanel';
import { BacktestOrderEditDialog, BacktestPositionDialog } from './components/backtest/BacktestTickets';
import { AgentPanel } from './components/agent/AgentPanel';
import { ChartWorkspace } from './components/ChartWorkspace';
import { ContextMenuHost } from './components/ContextMenu';
import { ChartPopouts } from './components/chart/ChartPopout';
import { TimeframePromptHost } from './components/chart/TimeframePrompt';
import { SymbolPromptHost } from './components/chart/SymbolPrompt';
import { SurfacePortal } from './components/ui/Surface';
import { focusedPopoutWindow } from './lib/popouts';
import { SymbolsDialog } from './components/dialogs/MiscDialogs';
import { ModifyOrderDialog, ModifyPositionDialog } from './components/dialogs/ModifyDialogs';
import { OrderDialog } from './components/dialogs/OrderDialog';
import { Toolbar } from './components/Toolbar';
import { HintBubble } from './components/ui/Hint';
import { ConfirmHost } from './components/ui/ConfirmDialog';
import { OnboardingHost } from './components/onboarding/OnboardingHost';
import { ResizeGrip, panelVariables } from './components/ui/ResizeGrip';
import { ControlCluster } from './components/shell/ControlCluster';
import { Inspector } from './components/shell/Inspector';
import { NoticeChip } from './components/shell/NoticeChip';
import { OutcomeBanner } from './components/shell/OutcomeBanner';
import { SidePanel } from './components/shell/SidePanel';
import { TopBar } from './components/shell/TopBar';
import { TradeActivity } from './components/shell/TradeActivity';
import { TradeHeader } from './components/shell/TradeHeader';
import { WindowButtons } from './components/shell/WindowButtons';
import { CommandPalette } from './components/shell/CommandPalette';
import { handleShortcut } from './lib/commands';
import { confirmStore } from './lib/confirm';
import { palette, togglePalette } from './lib/palette';
import { modeOf } from './lib/backtest/runtime';
import { visibleChartIds } from './lib/chart-tabs';
import { useStore } from './lib/store';
import { hasWindowButtons } from './lib/window-frame';
import { activeTab, closeDialog, pages, panelSizes, stageMinWidth, workspace, type Dialog, type SizedPanel, type WorkspaceState } from './lib/workspace';

interface ActiveDialogProps {
  dialog: Dialog;
}

function ActiveDialog({ dialog }: ActiveDialogProps) {
  switch (dialog.kind) {
    case 'order':
      return <OrderDialog initialSymbol={dialog.symbol} initialVolume={dialog.volume} initialPrice={dialog.price} initialType={dialog.type} />;
    case 'closeBy': return <CloseByDialog ticket={dialog.ticket} />;
    case 'manage': return <ManagePositionDialog ticket={dialog.ticket} />;
    case 'modifyPosition':
      return <ModifyPositionDialog ticket={dialog.ticket} />;
    case 'modifyOrder':
      return <ModifyOrderDialog ticket={dialog.ticket} />;
    case 'symbols':
      return <SymbolsDialog />;
    case 'specification': return <SymbolSpecificationDialog symbol={dialog.symbol} />;
    case 'objects': return <DrawingObjectsDialog chartId={dialog.chartId} />;
    case 'profile': return <WorkspacePresetDialog />;
    case 'template': return <WorkspacePresetDialog chartId={dialog.chartId} />;
    case 'alerts': return <PriceAlertsDialog />;
    case 'indicators': return <IndicatorsDialog initialSection={dialog.section} />;
    case 'backtests': return <BacktestDialog />;
    case 'backtestPosition': return <BacktestPositionDialog ticket={dialog.ticket} />;
    case 'backtestOrderEdit': return <BacktestOrderEditDialog ticket={dialog.ticket} />;
  }
}

interface DialogHostProps {
  dialog: Dialog;
}

// A dialog opens in the window it was asked for from: a chart's pop-out window or the main one.
// Closing that window closes the dialog with it.
function DialogHost({ dialog }: DialogHostProps) {
  const [view] = useState(focusedPopoutWindow);
  useEffect(() => {
    if (!view) return;
    const close = () => closeDialog();
    view.addEventListener('pagehide', close);
    return () => view.removeEventListener('pagehide', close);
  }, [view]);
  return <SurfacePortal view={view}><ActiveDialog dialog={dialog} /></SurfacePortal>;
}

type Slot = 'side' | 'inspector' | 'agent' | 'none';

function useWindowWidth(): number {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

interface Frame {
  readonly left: Slot;
  readonly right: Slot;
  // The chart runs under the left panel: one chart, edge to edge, with the glass over it.
  readonly isUnder: boolean;
}

const isUtilityPage = (page: WorkspaceState['page']) => pages.some((item) => item.key === page && item.isUtility);

// Which panel sits on each edge. The agent panel takes an edge whole, covering the panel that
// lives there, so the chart never has to share its width with three panels.
function frameOf(state: WorkspaceState, page: WorkspaceState['page']): Frame {
  const mode = modeOf(state);
  const agent = state.isAgentPanelShown && page === 'trading' ? state.dock.sides.agent : null;
  if (page !== 'trading') return { left: 'side', right: 'none', isUnder: false };
  const tab = activeTab(state);
  const isSingle = !tab || visibleChartIds(tab).length < 2 || state.isChartMaximized;
  if (mode === 'trade') {
    const left = agent === 'left' ? 'agent' : state.isSideShown ? 'side' : 'none';
    return { left, right: agent === 'right' ? 'agent' : state.isToolboxShown ? 'inspector' : 'none', isUnder: left === 'side' && isSingle };
  }
  const own = mode === 'analysis' ? (state.isSideShown ? 'side' : 'none') : state.isBacktestPanelShown ? 'inspector' : 'none';
  return { left: agent === 'left' ? 'agent' : 'none', right: agent === 'right' ? 'agent' : own, isUnder: false };
}

const widthOf = (slot: Slot, widths: WorkspaceState['panelWidths']) => slot === 'none' ? 0 : widths[slot] + 20;

interface Fit {
  readonly frame: Frame;
  readonly widths: WorkspaceState['panelWidths'];
}

// A narrow window never squeezes the chart: remembered widths give way first, down to each
// panel's narrowest, and when two panels still cannot share the window the left one steps aside.
// It stays one press away, in the cluster's menu.
function fitted(frame: Frame, saved: WorkspaceState['panelWidths'], windowWidth: number, isChartShown: boolean): Fit {
  const slots = [frame.left, frame.right].filter((slot): slot is SizedPanel => slot !== 'none');
  if (!isChartShown || !slots.length) return { frame, widths: saved };
  const room = windowWidth - stageMinWidth - slots.length * 20;
  const wanted = slots.reduce((sum, slot) => sum + saved[slot], 0);
  const narrowest = slots.reduce((sum, slot) => sum + panelSizes[slot].min, 0);
  if (wanted <= room) return { frame, widths: saved };
  if (narrowest > room && slots.length === 2) return fitted({ ...frame, left: 'none', isUnder: false }, saved, windowWidth, isChartShown);
  const spare = Math.max(0, room - narrowest);
  const give = wanted - narrowest;
  const widths = { ...saved };
  for (const slot of slots) widths[slot] = Math.round(panelSizes[slot].min + (give > 0 ? (saved[slot] - panelSizes[slot].min) * spare / give : 0));
  return { frame, widths };
}

// The window is one stacking context: the chart edge to edge at the back, glass panels floating
// over it, popovers and dialogs in front. Trade, Analysis and Backtest move the same elements.
export function App() {
  const state = useStore(workspace, (current) => current);
  const mode = modeOf(state);
  const isAnalysis = state.isAnalysisMode;
  const page = isAnalysis && !isUtilityPage(state.page) ? 'trading' : state.page;
  const isTrading = page === 'trading';
  const windowWidth = useWindowWidth();
  const { frame, widths } = fitted(frameOf(state, page), state.panelWidths, windowWidth, isTrading);
  const isSideOnScreen = frame.left === 'side' || frame.right === 'side';
  const isAgentOnScreen = frame.left === 'agent' || frame.right === 'agent';
  const hasTopBar = isTrading && mode !== 'trade';

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        togglePalette();
        return;
      }
      if (!workspace.get().dialog && !palette.get().isOpen && !confirmStore.get().queue.length) {
        handleShortcut(event);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // One variable per panel on the root: a resize drag writes it directly, and everything that
  // depends on a width reads it.
  useLayoutEffect(() => {
    for (const panel of Object.keys(panelVariables) as SizedPanel[]) document.documentElement.style.setProperty(panelVariables[panel], `${widths[panel]}px`);
  }, [widths.side, widths.inspector, widths.agent]);

  const room = (panel: SizedPanel) => () => {
    const other = frame.left === panel ? frame.right : frame.left;
    return window.innerWidth - stageMinWidth - widthOf(other, widths) - 20;
  };
  const edgeOf = (panel: Slot) => frame.left === panel ? 'left' : 'right';

  return (
    <div className={`app${isAnalysis ? ' is-analysis' : ''}${state.isBacktestMode ? ' is-backtest' : ''}`} data-mode={mode} data-page={page} data-left={frame.left} data-right={frame.right} data-under={frame.isUnder ? 'on' : 'off'}>
      <a className="skip-link" href="#stage">Skip to the chart</a>
      {/* The stage stays mounted under every page and mode, so the charts survive a switch. */}
      <main id="stage" className={`stage mv${isTrading ? '' : ' is-offstage'}`} aria-hidden={!isTrading} aria-label="Charts">
        {mode === 'trade' && <TradeHeader />}
        <div className="stage-body">
          <ChartWorkspace />
          {isTrading && <Toolbar />}
          {isTrading && mode !== 'backtest' && <OutcomeBanner />}
          <div className="stage-notices">
            {mode !== 'backtest' && <TradeActivity />}
            <NoticeChip />
          </div>
        </div>
      </main>
      {hasTopBar && <TopBar />}
      {isTrading && mode === 'trade' && <ControlCluster isSideOnScreen={isSideOnScreen} />}
      {isSideOnScreen && <SidePanel hasNavigation={!hasTopBar} />}
      {isSideOnScreen && isTrading && <ResizeGrip panel="side" edge={edgeOf('side')} label="Resize the side panel" room={room('side')} />}
      {frame.right === 'inspector' && (mode === 'backtest' ? <aside className="glass insp mv" aria-label="Backtest panel"><BacktestPanel /></aside> : <Inspector />)}
      {frame.right === 'inspector' && <ResizeGrip panel="inspector" edge="right" label={mode === 'backtest' ? 'Resize the backtest panel' : 'Resize the trading panel'} room={room('inspector')} />}
      {isAgentOnScreen && <aside className={`glass agent-dock mv is-${edgeOf('agent')}`} aria-label="AI Agent"><AgentPanel /></aside>}
      {isAgentOnScreen && <ResizeGrip panel="agent" edge={edgeOf('agent')} label="Resize the agent panel" room={room('agent')} />}
      {!isTrading && (
        <div className="page scroll">
          {page === 'copier' && <TradeCopierPage />}
          {page === 'signals' && <SignalsPage />}
          {page === 'automation' && <AutomationPage />}
          {page === 'journaling' && <JournalingPage />}
          {page === 'accounts' && <AccountsPage />}
          {page === 'settings' && <SettingsPage />}
        </div>
      )}
      {hasWindowButtons && <div className="window-grab" aria-hidden />}
      {hasWindowButtons && <WindowButtons />}
      <PriceAlertNotice />
      <JournalingNotice />
      {state.dialog && <DialogHost dialog={state.dialog} />}
      <CommandPalette />
      <OnboardingHost />
      <ConfirmHost />
      <ChartPopouts />
      <ContextMenuHost />
      <TimeframePromptHost />
      <SymbolPromptHost />
      <HintBubble />
    </div>
  );
}
