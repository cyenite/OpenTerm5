import { useEffect, useMemo, useRef, useState } from 'react';
import { showSymbol } from '../../lib/commands';
import { chartSymbols, feedSymbols, loadFeedSymbols } from '../../lib/feed-symbols';
import { closePalette, palette } from '../../lib/palette';
import { session } from '../../lib/session';
import { useStore } from '../../lib/store';
import { searchSymbols } from '../../lib/symbol-search';
import { focusTab, marketTabs, pages, workspace } from '../../lib/workspace';
import { workspaceName } from '../../lib/workspaces';
import { useWatchedSpecs } from '../../lib/watchlists';
import { useMenus, type MenuItem } from '../MenuBar';

interface PaletteItem {
  readonly key: string;
  readonly title: string;
  readonly sub?: string;
  readonly badge?: string;
  readonly shortcut?: string;
  readonly isChecked?: boolean;
  readonly isDisabled?: boolean;
  readonly run: () => void;
}

interface PaletteGroup {
  readonly name: string;
  readonly items: PaletteItem[];
}

// Menus nest; the palette is flat. Each leaf keeps the path that led to it, so "Remove Profile"
// and "Remove Template" stay apart and a search for "theme" finds every theme.
function flattened(items: readonly MenuItem[], path: readonly string[]): PaletteItem[] {
  return items.flatMap((item): PaletteItem[] => {
    if (item.isSeparator) return [];
    const label = item.label.replace(/\.\.\.$/, '');
    if (item.items) return flattened(item.items, [...path, label]);
    if (!item.action) return [];
    return [{ key: [...path, label].join(' › '), title: label, sub: path.join(' › '), shortcut: item.shortcut, isChecked: item.isChecked, isDisabled: item.isDisabled, run: item.action }];
  });
}

const matches = (item: PaletteItem, words: readonly string[]) => {
  const text = `${item.title} ${item.sub ?? ''}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

const groupLimit = 40;

interface PaletteBodyProps {
  initialQuery: string;
}

function PaletteBody({ initialQuery }: PaletteBodyProps) {
  const menus = useMenus();
  const state = useStore(workspace, (current) => current);
  const brokerSymbols = useStore(session, (current) => current.symbols);
  const feeds = useStore(feedSymbols, (current) => current.symbols);
  const [query, setQuery] = useState(initialQuery);
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const symbols = useMemo(() => chartSymbols(brokerSymbols, feeds), [brokerSymbols, feeds]);
  const watched = useWatchedSpecs();

  useEffect(() => { void loadFeedSymbols(); }, []);

  const groups = useMemo((): PaletteGroup[] => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const found = words.length ? searchSymbols(symbols, query.trim(), { limit: 8 }) : watched.slice(0, 8);
    const symbolItems: PaletteItem[] = found.map((symbol) => ({ key: `symbol ${symbol.name}`, title: symbol.name, sub: symbol.description, badge: 'Symbol', run: () => showSymbol(symbol.name) }));
    const pageItems: PaletteItem[] = pages.map((page) => ({ key: `page ${page.key}`, title: page.label, sub: 'Page', shortcut: page.shortcut, isChecked: state.page === page.key, run: () => workspace.set({ page: page.key }) }));
    const workspaceItems: PaletteItem[] = marketTabs(state).map((tab) => ({ key: `workspace ${tab.id}`, title: workspaceName(tab, state.charts), sub: 'Workspace', run: () => focusTab(tab.id) }));
    const commandGroups = menus.map((menu) => ({ name: menu.label, items: flattened(menu.items, [menu.label]) }));
    const all: PaletteGroup[] = [{ name: 'Symbols', items: symbolItems }, { name: 'Pages', items: pageItems }, { name: 'Workspaces', items: workspaceItems }, ...commandGroups];
    return all.map((group) => ({ name: group.name, items: (words.length && group.name !== 'Symbols' ? group.items.filter((item) => matches(item, words)) : group.items).slice(0, words.length ? groupLimit : 12) })).filter((group) => group.items.length);
  }, [menus, query, state, symbols, watched]);

  const flat = groups.flatMap((group) => group.items);
  const selected = Math.min(index, Math.max(0, flat.length - 1));
  const run = (item: PaletteItem | undefined) => {
    if (!item || item.isDisabled) return;
    closePalette();
    item.run();
  };

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  let position = -1;
  return (
    <div className="scrim palette-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) closePalette(); }}>
      <div className="glass palette pop" role="dialog" aria-modal="true" aria-label="Search symbols and commands">
        <div className="palette-search">
          <label className="sr-only" htmlFor="palette-query">Search symbols, pages and commands</label>
          <input
            id="palette-query"
            className="plain"
            value={query}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="Search symbols, pages and commands"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={flat[selected] ? `palette-${selected}` : undefined}
            onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(Math.min(flat.length - 1, selected + 1)); }
              else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(Math.max(0, selected - 1)); }
              else if (event.key === 'Enter') { event.preventDefault(); run(flat[selected]); }
              else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePalette(); }
            }}
          />
          <button type="button" className="kbd plain" onClick={closePalette}>Esc</button>
        </div>
        <div ref={list} id="palette-list" className="palette-list scroll" role="listbox" aria-label="Results">
          {!flat.length && <p className="empty">No results. Try a symbol like XAUUSD, or "new order".</p>}
          {groups.map((group) => (
            <div key={group.name} role="group" aria-label={group.name}>
              <div className="cap palette-cap">{group.name}</div>
              {group.items.map((item) => {
                position += 1;
                const at = position;
                return (
                  <button key={item.key} id={`palette-${at}`} type="button" role="option" aria-selected={at === selected} aria-disabled={item.isDisabled || undefined} className={`row palette-row${at === selected ? ' is-sel' : ''}`} onMouseMove={() => setIndex(at)} onClick={() => run(item)}>
                    {item.badge && <span className="tag">{item.badge}</span>}
                    <span className="palette-title">{item.title}</span>
                    {item.sub && <span className="palette-sub">{item.sub}</span>}
                    {item.isChecked && <span className="tag is-accent">On</span>}
                    {item.shortcut && <span className="kbd">{item.shortcut.replace(/\+/g, ' ')}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="palette-foot"><span><span className="kbd">↑</span> <span className="kbd">↓</span> Move</span><span><span className="kbd">Enter</span> Run</span><span>{flat.length} result{flat.length === 1 ? '' : 's'}</span></div>
      </div>
    </div>
  );
}

// One searchable home for every command the menus held, every page, workspace and instrument.
export function CommandPalette() {
  const { isOpen, query } = useStore(palette, (state) => state);
  return isOpen ? <PaletteBody initialQuery={query} /> : null;
}
