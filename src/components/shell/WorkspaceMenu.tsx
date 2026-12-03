import { useRef, useState, type RefObject } from 'react';
import { layoutCells, layoutOf, layoutSyncs, defaultSizes, focusArrangement, type LayoutKey } from '../../lib/chart-layouts';
import { hasSync, tabActiveChartId, tabSizes, workspaceColorOf, workspaceColors, type ChartTab } from '../../lib/chart-tabs';
import { openMenuAt } from '../../lib/context-menu';
import { layoutMenuItems } from '../../lib/layout-menu';
import { isPoppedOut, popOutTab, dockTab } from '../../lib/popouts';
import { useStore } from '../../lib/store';
import { clearWorkspaceDrawings, closeOtherWorkspaces, closeWorkspace, closedWorkspaces, moveWorkspace, removeProfileWithUndo, renameWorkspace, reopenWorkspace, setWorkspaceColor, startWorkspace, workspaceDrawingCount, workspaceName, workspaceStarts, workspaceSummary } from '../../lib/workspaces';
import { activeTab, focusTab, loadProfile, marketTabs, openDialog, openTabCopy, saveProfile, setTabLayout, toggleLayoutSync, workspace } from '../../lib/workspace';
import { markets } from '../../../shared/protocol';
import { Glyph } from '../ui/Glyph';
import { Popover, type PopoverPlacement } from '../ui/Popover';
import { SwitchRow } from '../ui/SwitchRow';

interface WorkspaceThumbProps {
  tab: ChartTab;
}

// The workspace's panes at their real shares: cheap to draw for a dozen rows and never stale.
function WorkspaceThumb({ tab }: WorkspaceThumbProps) {
  const cells = layoutCells(layoutOf(tab.layout).tree, tabSizes(tab));
  return (
    <span className="wthumb" aria-hidden="true">
      {cells.map((cell, slot) => <span key={slot} className="wpane" style={{ left: `${cell.left * 100}%`, top: `${cell.top * 100}%`, width: `${cell.width * 100}%`, height: `${cell.height * 100}%` }}><span /></span>)}
    </span>
  );
}

interface LayoutGlyphProps {
  layout: LayoutKey;
}

function LayoutGlyph({ layout }: LayoutGlyphProps) {
  const tree = layoutOf(layout).tree;
  return (
    <span className="layout-glyph" aria-hidden="true">
      {layoutCells(tree, defaultSizes(tree)).map((cell, slot) => <i key={slot} style={{ left: `${cell.left * 100}%`, top: `${cell.top * 100}%`, width: `${cell.width * 100}%`, height: `${cell.height * 100}%` }} />)}
    </span>
  );
}

type View = { kind: 'list' } | { kind: 'manage'; tabId: string } | { kind: 'new' } | { kind: 'profiles' };

interface ViewProps {
  show: (view: View) => void;
  onClose: () => void;
}

function BackButton({ show }: Pick<ViewProps, 'show'>) {
  return <button type="button" className="tbtn tap icon-button" aria-label="All workspaces" title="All workspaces" onClick={() => show({ kind: 'list' })}><Glyph name="chevronLeft" /></button>;
}

function ListView({ show, onClose }: ViewProps) {
  const state = useStore(workspace, (current) => current);
  const closed = useStore(closedWorkspaces, (current) => current.list);
  const shown = marketTabs(state);
  const front = activeTab(state);
  const others = state.tabs.filter((tab) => tab.market !== state.market);
  const otherMarket = markets.find((market) => market.key !== state.market);
  return (
    <>
      <div className="popover-title"><h2 className="h2">Workspaces</h2><span className="cap">Saved as you go</span></div>
      <div role="list">
        {shown.map((tab, index) => (
          <div key={tab.id} role="listitem" className={`row workspace-row${tab.id === front?.id ? ' is-sel' : ''}`}>
            <button type="button" className="plain tap workspace-pick" aria-label={`Show ${workspaceName(tab, state.charts)}`} aria-current={tab.id === front?.id ? 'true' : undefined} onClick={() => { if (isPoppedOut(tab.id)) dockTab(tab.id); focusTab(tab.id); onClose(); }}>
              <WorkspaceThumb tab={tab} />
              <span className="workspace-text">
                <span className="workspace-name"><i style={{ background: workspaceColorOf(tab, index).value }} />{workspaceName(tab, state.charts)}</span>
                <span className="workspace-line">{workspaceSummary(tab, state.charts)}</span>
                {isPoppedOut(tab.id) && <span className="workspace-line">In its own window</span>}
              </span>
            </button>
            <button type="button" className="tbtn tap icon-button" aria-label={`Manage ${workspaceName(tab, state.charts)}`} title="Manage this workspace" onClick={() => show({ kind: 'manage', tabId: tab.id })}><Glyph name="more" /></button>
          </div>
        ))}
      </div>
      {others.length > 0 && <div className="cap popover-cap">{otherMarket?.label ?? 'Other market'}: shown while an account of that market is active</div>}
      {others.map((tab, index) => (
        <div key={tab.id} className="row workspace-row is-dimmed">
          <span className="workspace-pick"><WorkspaceThumb tab={tab} /><span className="workspace-text"><span className="workspace-name"><i style={{ background: workspaceColorOf(tab, index).value }} />{workspaceName(tab, state.charts)}</span><span className="workspace-line">{workspaceSummary(tab, state.charts)}</span></span></span>
        </div>
      ))}
      {closed.length > 0 && <div className="cap popover-cap">Recently closed</div>}
      {closed.map((item) => (
        <div key={item.tab.id} className="row workspace-row is-dimmed">
          <span className="workspace-pick"><WorkspaceThumb tab={item.tab} /><span className="workspace-text"><span className="workspace-name">{workspaceName(item.tab, item.charts)}</span><span className="workspace-line">{workspaceSummary(item.tab, item.charts)}</span></span></span>
          <button type="button" className="pill tap" onClick={() => reopenWorkspace(item.tab.id)}>Reopen</button>
        </div>
      ))}
      <div className="popover-actions">
        <button type="button" className="row mi tap" onClick={() => show({ kind: 'new' })}><Glyph name="plus" size={13} />New workspace</button>
        <button type="button" className="row mi tap" onClick={() => show({ kind: 'profiles' })}><Glyph name="profile" size={13} />Profile<span className="mi-note">{state.activeProfile}</span></button>
      </div>
    </>
  );
}

const focusLayouts: readonly LayoutKey[] = ['s', focusArrangement(1, 0.62).layout, focusArrangement(2, 0.6).layout, focusArrangement(3, 0.6).layout];

interface ManageViewProps extends ViewProps {
  tabId: string;
}

function ManageView({ tabId, show, onClose }: ManageViewProps) {
  const state = useStore(workspace, (current) => current);
  const shown = marketTabs(state);
  const index = shown.findIndex((candidate) => candidate.id === tabId);
  const tab = shown[index];
  if (!tab) return <><BackButton show={show} /><p className="empty">This workspace was closed.</p></>;
  const name = workspaceName(tab, state.charts);
  const color = workspaceColorOf(tab, index);
  const drawings = workspaceDrawingCount(tab, state.charts);
  const done = (run: () => void) => () => { run(); onClose(); };
  return (
    <>
      <div className="popover-title">
        <BackButton show={show} />
        <label className="sr-only" htmlFor="workspace-name">Workspace name</label>
        <input id="workspace-name" className="rn" defaultValue={tab.name ?? ''} placeholder={name} maxLength={64} spellCheck={false} autoComplete="off" onBlur={(event) => renameWorkspace(tab.id, event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
      </div>
      <div className="cap popover-cap">Colour</div>
      <div className="swatch-row" role="radiogroup" aria-label="Workspace colour">
        {workspaceColors.map((candidate) => <button key={candidate.key} type="button" role="radio" aria-checked={candidate.key === color.key} aria-label={candidate.label} title={candidate.label} className="plain tap swatch" style={{ background: candidate.value }} onClick={() => setWorkspaceColor(tab.id, candidate.key)} />)}
      </div>
      <div className="cap popover-cap">Layout</div>
      <div className="layout-row" role="group" aria-label="Layout">
        {focusLayouts.map((layout) => <button key={layout} type="button" className={`tbtn tap${tab.layout === layout ? ' is-on' : ''}`} aria-pressed={tab.layout === layout} aria-label={layoutOf(layout).label} title={layoutOf(layout).label} onClick={() => setTabLayout(tab.id, layout)}><LayoutGlyph layout={layout} /></button>)}
        <button type="button" className="tbtn tap" aria-haspopup="menu" onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); openMenuAt(box.left, box.bottom + 4, layoutMenuItems(tab), event.currentTarget.ownerDocument.defaultView ?? window); }}>All 55</button>
      </div>
      <div className="cap popover-cap">Link the charts</div>
      {layoutSyncs.map((sync) => <SwitchRow key={sync.key} label={sync.label} isOn={hasSync(tab, sync.key)} onChange={() => toggleLayoutSync(tab.id, sync.key)} />)}
      <div className="popover-actions">
        <button type="button" className="row mi tap" onClick={done(() => openTabCopy(tab.id))}>Duplicate</button>
        <button type="button" className="row mi tap" onClick={done(() => openDialog({ kind: 'template', chartId: tabActiveChartId(tab) }))}>Save as a template…</button>
        <button type="button" className="row mi tap" onClick={done(() => popOutTab(tab.id, 'lite'))}>Pop out as picture in picture</button>
        <button type="button" className="row mi tap" aria-disabled={!drawings || undefined} onClick={() => { if (drawings) clearWorkspaceDrawings(tab.id); }}>{drawings ? `Clear ${drawings} drawing${drawings === 1 ? '' : 's'}` : 'No drawings to clear'}</button>
        <div className="mi-pair">
          <button type="button" className="row mi tap" aria-disabled={index === 0 || undefined} onClick={() => moveWorkspace(tab.id, -1)}>Move earlier</button>
          <button type="button" className="row mi tap" aria-disabled={index === shown.length - 1 || undefined} onClick={() => moveWorkspace(tab.id, 1)}>Move later</button>
        </div>
      </div>
      <div className="popover-actions">
        <button type="button" className="row mi tap" aria-disabled={shown.length < 2 || undefined} onClick={done(() => closeOtherWorkspaces(tab.id))}>Close the others</button>
        <button type="button" className="row mi tap is-danger" onClick={done(() => closeWorkspace(tab.id))}>Close workspace</button>
      </div>
    </>
  );
}

function NewView({ show, onClose }: ViewProps) {
  const templates = useStore(workspace, (state) => state.templates);
  return (
    <>
      <div className="popover-title"><BackButton show={show} /><h2 className="h2">New workspace</h2></div>
      {workspaceStarts.map((start) => (
        <button key={start.key} type="button" className="row start-row tap" onClick={() => { startWorkspace(start.key); onClose(); }}>
          <strong>{start.label}</strong>
          <span>{start.description}</span>
        </button>
      ))}
      {templates.length > 0 && <div className="cap popover-cap">Chart templates apply from the chart's menu: right-click a chart, then Template.</div>}
    </>
  );
}

function ProfilesView({ show }: ViewProps) {
  const profiles = useStore(workspace, (state) => state.profiles);
  const active = useStore(workspace, (state) => state.activeProfile);
  const [draft, setDraft] = useState('');
  const name = draft.trim();
  const isReplacing = profiles.some((profile) => profile.name === name);
  return (
    <>
      <div className="popover-title"><BackButton show={show} /><h2 className="h2">Profiles</h2></div>
      <p className="popover-text">A profile is the whole set of open workspaces: their charts, indicators, drawings and layout. Changes to the active profile are saved as you go.</p>
      <div role="radiogroup" aria-label="Profiles">
        {profiles.map((profile) => (
          <div key={profile.name} className={`row workspace-row${profile.name === active ? ' is-sel' : ''}`}>
            <button type="button" role="radio" aria-checked={profile.name === active} className="plain tap workspace-pick" onClick={() => loadProfile(profile.name)}>
              <span className="radio" />
              <span className="workspace-text"><span className="workspace-name">{profile.name}</span><span className="workspace-line">{profile.tabs.length} workspace{profile.tabs.length === 1 ? '' : 's'}{profile.name === active ? ' · in use' : ''}</span></span>
            </button>
            {profile.name !== 'Default' && profile.name !== active && <button type="button" className="tbtn tap icon-button" aria-label={`Remove the profile ${profile.name}`} title="Remove" onClick={() => removeProfileWithUndo(profile.name)}><Glyph name="trash" /></button>}
          </div>
        ))}
      </div>
      <label className="cap popover-cap" htmlFor="profile-name">Save profile as</label>
      <div className="popover-form">
        <input id="profile-name" className="rn" value={draft} placeholder="Name" maxLength={64} autoComplete="off" spellCheck={false} onChange={(event) => setDraft(event.target.value)} />
        <button type="button" className="pill tap" aria-disabled={!name || undefined} onClick={() => { if (!name) return; saveProfile(name); setDraft(''); }}>Save profile</button>
      </div>
      <p className="popover-text">{isReplacing ? `Saving replaces the profile ${name}.` : 'The Default profile and the one in use cannot be removed.'}</p>
    </>
  );
}

interface WorkspaceMenuProps {
  anchor: RefObject<HTMLElement | null>;
  initial?: View;
  placement?: PopoverPlacement;
  onClose: () => void;
}

// The one place workspaces are seen and managed, the same from the button and from a tab.
export function WorkspaceMenu({ anchor, initial = { kind: 'list' }, placement = 'below-end', onClose }: WorkspaceMenuProps) {
  const [view, setView] = useState<View>(initial);
  return (
    <Popover anchor={anchor} label="Workspaces" width={348} placement={placement} onClose={onClose}>
      {view.kind === 'list' && <ListView show={setView} onClose={onClose} />}
      {view.kind === 'manage' && <ManageView tabId={view.tabId} show={setView} onClose={onClose} />}
      {view.kind === 'new' && <NewView show={setView} onClose={onClose} />}
      {view.kind === 'profiles' && <ProfilesView show={setView} onClose={onClose} />}
    </Popover>
  );
}

// Trade mode has no top bar, so one button carries the workspace in front and opens the menu.
export function WorkspaceButton() {
  const state = useStore(workspace, (current) => current);
  const trigger = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const shown = marketTabs(state);
  const front = activeTab(state);
  const index = front ? shown.findIndex((tab) => tab.id === front.id) : 0;
  return (
    <>
      <button ref={trigger} type="button" className={`tbtn tap workspace-button${isOpen ? ' is-on' : ''}`} aria-expanded={isOpen} aria-haspopup="dialog" title="Workspaces" onClick={() => setIsOpen((open) => !open)}>
        <i style={{ background: front ? workspaceColorOf(front, index).value : 'var(--fill)' }} />
        <span className="workspace-label">{front ? workspaceName(front, state.charts) : 'No workspace'}</span>
        {shown.length > 1 && <span className="workspace-count">{shown.length}</span>}
        <Glyph name="chevronDown" size={10} isBold />
      </button>
      {isOpen && <WorkspaceMenu anchor={trigger} onClose={() => setIsOpen(false)} />}
    </>
  );
}
