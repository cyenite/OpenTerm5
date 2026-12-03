import { useCallback, useRef, useState } from 'react';
import { layoutGroups, layoutSyncs } from '../../lib/chart-layouts';
import { hasSync } from '../../lib/chart-tabs';
import { useStore } from '../../lib/store';
import { activeTab, setTabLayout, toggleLayoutSync, workspace } from '../../lib/workspace';
import { Switch } from '../ui/Controls';
import { Glyph } from '../ui/Glyph';
import { hintProps } from '../ui/Hint';
import { Popover } from '../ui/Popover';
import { LayoutIcon } from './LayoutIcon';

// The chart bar's layout button: TradingView's layout setup, with every layout grouped by how many
// charts it holds, then the active tab's sync switches. Switches leave the panel open; a layout
// choice closes it.
interface LayoutPickerProps {
  // A popped-out tab's window sets up its own tab; the chart bar's follows the active tab.
  tabId?: string;
}

export function LayoutPicker({ tabId }: LayoutPickerProps) {
  const tab = useStore(workspace, (state) => tabId ? state.tabs.find((candidate) => candidate.id === tabId) : activeTab(state));
  const [isOpen, setIsOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setIsOpen(false), []);

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={`tbtn tap tool-button${isOpen ? ' is-on' : ''}`}
        aria-label="Layout Setup"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-disabled={!tab || undefined}
        onClick={() => tab && setIsOpen(!isOpen)}
        {...hintProps({ title: 'Layout Setup', description: 'Show several charts in this tab and choose what they keep in sync.' })}
      >
        {/* One chart shows the panes picture (what the button offers); several show their own arrangement. */}
        {tab && tab.layout !== 's' ? <LayoutIcon layout={tab.layout} /> : <Glyph name="panes" />}
      </button>
      {isOpen && tab && (
        <Popover anchor={anchor} label="Layout" width={320} className="layout-picker" onClose={close}>
          <div className="layout-picker-cap">Charts in this layout</div>
          <div className="layout-picker-grid">
            {layoutGroups().map((group) => (
              <div key={group.count} className="layout-picker-row" role="radiogroup" aria-label={`${group.count} chart${group.count === 1 ? '' : 's'}`}>
                <span className="layout-picker-count">{group.count}</span>
                {group.layouts.map((layout) => (
                  <button
                    key={layout.key}
                    type="button"
                    role="radio"
                    aria-checked={layout.key === tab.layout}
                    className={`plain tap layout-tile${layout.key === tab.layout ? ' is-on' : ''}`}
                    title={layout.label}
                    aria-label={layout.label}
                    onClick={() => { setTabLayout(tab.id, layout.key); close(); }}
                  >
                    <LayoutIcon layout={layout.key} size={22} />
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="layout-picker-cap">Sync in this layout</div>
          <div className="layout-picker-syncs">
            {layoutSyncs.map((sync) => <Switch key={sync.key} label={sync.label} hint={sync.description} isOn={hasSync(tab, sync.key)} onChange={() => toggleLayoutSync(tab.id, sync.key)} />)}
          </div>
        </Popover>
      )}
    </>
  );
}
