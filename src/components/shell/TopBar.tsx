import { useRef, useState } from 'react';
import { TabBar } from '../ChartWorkspace';
import { SymbolButton } from '../Toolbar';
import { TopBarPrice } from './TradeHeader';
import { Glyph } from '../ui/Glyph';
import { Popover } from '../ui/Popover';
import { useStore } from '../../lib/store';
import { openPalette } from '../../lib/palette';
import { modeOf } from '../../lib/backtest/runtime';
import { openSettings, workspace } from '../../lib/workspace';
import { AccountChip } from './AccountChip';
import { ControlCluster } from './ControlCluster';
import { PageRows } from './PageNav';

interface PagesMenuProps {
  onDone: () => void;
}

function PagesMenu({ onDone }: PagesMenuProps) {
  return (
    <>
      <AccountChip />
      <div className="popover-rule" />
      <nav aria-label="Pages"><PageRows onPick={onDone} /></nav>
      <div className="popover-actions">
        <button type="button" className="row mi tap" onClick={() => { workspace.set({ page: 'accounts' }); onDone(); }}><Glyph name="accounts" />Accounts</button>
        <button type="button" className="row mi tap" onClick={() => { openSettings(); onDone(); }}><Glyph name="cog" />Settings<span className="kbd">Ctrl ,</span></button>
        <button type="button" className="row mi tap" onClick={() => { openPalette(); onDone(); }}><Glyph name="search" />Search commands<span className="kbd">Ctrl K</span></button>
      </div>
    </>
  );
}

// Pages and the account, for wherever the side panel is not on screen.
export function PagesButton() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  return (
    <>
      <button ref={trigger} type="button" className={`tbtn tap bar-button${isMenuOpen ? ' is-on' : ''}`} aria-expanded={isMenuOpen} aria-haspopup="dialog" aria-label="Pages and account" title="Pages and account" onClick={() => setIsMenuOpen((open) => !open)}>
        <Glyph name="menu" size={16} />
      </button>
      {isMenuOpen && (
        <Popover anchor={trigger} label="Pages and account" width={270} onClose={() => setIsMenuOpen(false)}>
          <PagesMenu onDone={() => setIsMenuOpen(false)} />
        </Popover>
      )}
    </>
  );
}

// Analysis and Backtest have a bar across the top: pages and account, the instrument, the
// workspaces as tabs, and the window controls at its end.
export function TopBar() {
  const mode = useStore(workspace, modeOf);
  return (
    <header className="glass topbar" aria-label="Workspace">
      <PagesButton />
      <SymbolButton />
      <TopBarPrice />
      {mode === 'backtest' && <span className="tag is-warn" title="Backtest orders stay in the simulation: none reaches your broker, the journal or a copier.">Simulated trades</span>}
      <TabBar />
      <ControlCluster isSideOnScreen />
    </header>
  );
}
