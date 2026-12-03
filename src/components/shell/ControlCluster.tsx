import { useLayoutEffect, useRef, useState } from 'react';
import { showSide, toggleFullScreen, togglePanel } from '../../lib/commands';
import { openMenuAt } from '../../lib/context-menu';
import { stepAppZoom } from '../../lib/app-zoom';
import { popOutTab } from '../../lib/popouts';
import { useCompactLevel } from '../../lib/compact-level';
import { useStore } from '../../lib/store';
import { activeTab, moveDockPanel, openSettings, toggleAnalysisPositions, workspace } from '../../lib/workspace';
import { modeOf } from '../../lib/backtest/runtime';
import type { MenuItem } from '../MenuBar';
import { AppearanceControls } from '../settings/AppearanceControls';
import { AgentMark } from '../ui/AgentMark';
import { Glyph } from '../ui/Glyph';
import { hintProps } from '../ui/Hint';
import { Popover } from '../ui/Popover';
import { AccountChip } from './AccountChip';
import { ModeSwitch } from './ModeSwitch';
import { WorkspaceButton } from './WorkspaceMenu';
import { PagesButton } from './TopBar';

function viewItems(): MenuItem[] {
  const state = workspace.get();
  const mode = modeOf(state);
  return [
    ...(mode === 'backtest' ? [] : [{ label: mode === 'trade' ? 'Side Panel' : 'Watchlist Panel', shortcut: 'Ctrl+M', isChecked: state.isSideShown, action: () => togglePanel('isSideShown') }]),
    ...(mode === 'trade' ? [{ label: 'Trading Panel', shortcut: 'Ctrl+T', isChecked: state.isToolboxShown, action: () => togglePanel('isToolboxShown') }] : []),
    ...(mode === 'backtest' ? [{ label: 'Backtest Panel', isChecked: state.isBacktestPanelShown, action: () => togglePanel('isBacktestPanelShown') }] : []),
    { label: 'AI Agent', shortcut: 'Ctrl+I', isChecked: state.isAgentPanelShown, action: () => togglePanel('isAgentPanelShown') },
    { label: 'AI Agent on the Left', isChecked: state.dock.sides.agent === 'left', action: () => moveDockPanel('agent', state.dock.sides.agent === 'left' ? 'right' : 'left') },
    { label: '', isSeparator: true },
    ...(mode === 'trade' ? [{ label: 'Drawing Toolbar', isChecked: state.isTradeDrawingToolbarShown, action: () => togglePanel('isTradeDrawingToolbarShown') }] : []),
    ...(mode === 'analysis' ? [{ label: 'Positions on Charts', isChecked: state.isAnalysisPositionsShown, action: toggleAnalysisPositions }] : []),
    { label: 'Data Window', shortcut: 'Ctrl+D', action: () => showSide('data') },
    { label: '', isSeparator: true },
    { label: 'Full Screen', shortcut: 'F11', action: toggleFullScreen },
    { label: 'Interface Zoom', items: [
      { label: 'Zoom In', shortcut: 'Ctrl+=', action: () => stepAppZoom('in') },
      { label: 'Zoom Out', shortcut: 'Ctrl+-', action: () => stepAppZoom('out') },
      { label: 'Actual Size', shortcut: 'Ctrl+0', action: () => stepAppZoom('reset') },
    ] },
    { label: 'Settings', shortcut: 'Ctrl+,', action: () => openSettings() },
  ];
}

// The few controls that sit over the chart at top right in Trade mode and at the end of the top
// bar elsewhere: what is on screen, the agent, the look, the workspace and the mode.
interface ControlClusterProps {
  // Without the side panel on screen the cluster carries the account and the way to the pages.
  isSideOnScreen: boolean;
}

const clusterLevels = 4;

export function ControlCluster({ isSideOnScreen }: ControlClusterProps) {
  const mode = useStore(workspace, modeOf);
  const isAgentShown = useStore(workspace, (state) => state.isAgentPanelShown);
  const tabId = useStore(workspace, (state) => activeTab(state)?.id);
  const lookTrigger = useRef<HTMLButtonElement>(null);
  // In a narrow window the cluster sheds detail before it reaches the instrument's name: the
  // workspace's name, the two buttons whose commands are also in the palette, the account's name
  // beside its avatar, and last some of the mode switch's width.
  const { element: cluster, level } = useCompactLevel<HTMLDivElement>(clusterLevels, `${mode} ${isSideOnScreen}`);

  // The trade header ends where the cluster starts, so its width is published as `--cw`.
  useLayoutEffect(() => {
    const element = cluster.current;
    if (!element) return;
    const root = element.ownerDocument.documentElement;
    const publish = () => root.style.setProperty('--cw', `${Math.ceil(element.getBoundingClientRect().width)}px`);
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    publish();
    return () => observer.disconnect();
  }, [cluster]);
  const [isLookOpen, setIsLookOpen] = useState(false);
  const openView = (event: React.MouseEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    openMenuAt(box.left, box.bottom + 6, viewItems(), event.currentTarget.ownerDocument.defaultView ?? window);
  };
  return (
    <div ref={cluster} className="cluster mv" data-level={level} role="toolbar" aria-label="Window">
      {mode === 'trade' && !isSideOnScreen && <PagesButton />}
      {mode === 'trade' && !isSideOnScreen && <AccountChip isCompact />}
      <button type="button" className="tbtn tap bar-button" aria-haspopup="menu" aria-label="Panels and view" onClick={openView} {...hintProps({ title: 'Panels and View', description: 'Show or hide the panels, go full screen and change the interface zoom.' })}>
        <Glyph name="panels" size={15} />
      </button>
      <button type="button" className={`tbtn tap bar-button agent-button${isAgentShown ? ' is-on' : ''}`} aria-pressed={isAgentShown} aria-label="AI Agent" onClick={() => togglePanel('isAgentPanelShown')} {...hintProps({ title: 'AI Agent', shortcut: 'Ctrl+I', description: 'Ask an AI agent about the chart. It reads the bars, adds indicators and draws its analysis.' })}>
        <AgentMark />
        <span className="agent-button-label">Agent</span>
      </button>
      <button ref={lookTrigger} type="button" className={`tbtn tap bar-button is-extra${isLookOpen ? ' is-on' : ''}`} aria-expanded={isLookOpen} aria-haspopup="dialog" aria-label="Appearance" title="Appearance" onClick={() => setIsLookOpen((open) => !open)}>
        <Glyph name="appearance" size={15} />
      </button>
      {tabId && (
        <button type="button" className="tbtn tap bar-button is-extra" aria-label="Pop the charts out into their own window" onClick={() => popOutTab(tabId, 'lite')} {...hintProps({ title: 'Picture in Picture', description: 'Open this workspace in a small window that stays on top.' })}>
          <Glyph name="popout" size={15} />
        </button>
      )}
      {mode === 'trade' && <WorkspaceButton />}
      <ModeSwitch />
      {isLookOpen && (
        <Popover anchor={lookTrigger} label="Appearance" width={344} placement="below-end" onClose={() => setIsLookOpen(false)}>
          <AppearanceControls isCompact onAllSettings={() => { setIsLookOpen(false); openSettings('appearance'); }} />
        </Popover>
      )}
    </div>
  );
}
