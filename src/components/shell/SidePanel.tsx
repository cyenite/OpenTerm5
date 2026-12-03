import { showSide } from '../../lib/commands';
import { openPalette } from '../../lib/palette';
import { useStore } from '../../lib/store';
import { openSettings, sideTabs, workspace } from '../../lib/workspace';
import { DataWindow } from '../DataWindow';
import { MarketWatch } from '../MarketWatch';
import { Navigator } from '../Navigator';
import { Glyph } from '../ui/Glyph';
import { hintProps } from '../ui/Hint';
import { Segments } from '../ui/Segments';
import { AccountChip } from './AccountChip';
import { PageNav } from './PageNav';
import { StatusLine } from './StatusLine';

interface SidePanelProps {
  // Trade mode and the pages carry the account and the page list; Analysis mode keeps the lists.
  hasNavigation: boolean;
}

// The side panel: who is signed in, where to go, what the market is doing and whether the
// connection is healthy. It is the one panel that stays through every page.
export function SidePanel({ hasNavigation }: SidePanelProps) {
  const tab = useStore(workspace, (state) => state.sideTab);
  const isSettingsOpen = useStore(workspace, (state) => state.page === 'settings');
  return (
    <aside className="glass side mv" aria-label={hasNavigation ? 'Account, pages and watchlist' : 'Watchlist and chart details'}>
      {hasNavigation && (
        <div className="side-top">
          <div className="side-account">
            <AccountChip />
            <button type="button" className={`tbtn tap fill-button side-settings${isSettingsOpen ? ' is-on' : ''}`} aria-label="Settings" aria-current={isSettingsOpen ? 'page' : undefined} onClick={() => openSettings()} {...hintProps({ title: 'Settings', shortcut: 'Ctrl+,', description: 'Appearance, chart, sync, connection, updates and keyboard shortcuts.' })}>
              <Glyph name="cog" size={16} />
            </button>
          </div>
          <button type="button" className="side-search tap" onClick={() => openPalette()}>
            <Glyph name="search" />
            <span>Search</span>
            <span className="kbd">Ctrl K</span>
          </button>
          <PageNav />
        </div>
      )}
      <div className="side-tabs">
        <Segments label="Side panel" value={tab} height={28} options={sideTabs.map((item) => ({ key: item.key, label: item.label, title: `${item.label} (${item.shortcut})` }))} onChange={(key) => showSide(key)} />
      </div>
      <div className="side-body">
        {tab === 'watch' && <MarketWatch />}
        {tab === 'navigator' && <Navigator />}
        {tab === 'data' && <DataWindow />}
      </div>
      <StatusLine />
    </aside>
  );
}
