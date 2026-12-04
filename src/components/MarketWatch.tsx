import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canTradeSymbol, dataOnlyHint, feedSymbol, isBrokerSymbol, type FeedSymbol } from '../../shared/feeds';
import type { AccountSignIn, SymbolSpec } from '../../shared/protocol';
import { newOrder, showSymbol, toggleDepth } from '../lib/commands';
import { chartSymbols, feedSymbols, loadFeedSymbols } from '../lib/feed-symbols';
import { formatClock, formatPrice } from '../lib/format';
import { session, signingIn, signInName, type Direction } from '../lib/session';
import { useStore } from '../lib/store';
import { openChart, openDialog, workspace } from '../lib/workspace';
import type { WatchRow } from '../lib/watchlist-model';
import {
  addToWatchlist, addWatchSection, deleteActiveWatchlist, duplicateActiveWatchlist, moveWatchEntry, newWatchlist, removeFromWatchlist,
  removeWatchSection, renameActiveWatchlist, renameWatchSection, rowsOf, selectWatchlist, sortActiveWatchlist, toggleWatchSection,
  useActiveWatchlist, watchedFeedSymbols, watchedSpecs, watchlists,
} from '../lib/watchlists';
import type { MenuItem } from './MenuBar';
import { openContextMenu, openMenuAt } from '../lib/context-menu';
import { Panel } from './Panel';
import { SymbolSearch } from './SymbolSearch';
import { SigningIn } from './ui/SigningIn';
import { ListOptions } from './ui/ListOptions';
import { confirmAction } from '../lib/confirm';
import { Segments } from './ui/Segments';
import { listChoices } from '../lib/list-options';
import { watchStats } from '../lib/watch-stats';
import { Glyph } from './ui/Glyph';
import { SymbolName } from './SymbolName';

const tabs = ['Symbols', 'Details'] as const;
const entryType = 'text/x-openterm-watch-entry';

type DropSide = 'before' | 'after';

interface DragProps {
  dropSide: DropSide | null;
  onDragStart: (event: React.DragEvent) => void;
  onDragOver: (event: React.DragEvent) => void;
  onDrop: (event: React.DragEvent) => void;
  onDragEnd: () => void;
}

const dropClass = (side: DropSide | null) => (side ? ` is-drop-${side}` : '');

interface SparklineProps {
  closes: readonly number[];
  isUp: boolean;
}

// The last day of hourly closes as one line. It carries the direction too, so it has a label.
function Sparkline({ closes, isUp }: SparklineProps) {
  const low = Math.min(...closes), high = Math.max(...closes);
  const span = high - low || 1;
  const path = closes.map((close, index) => `${index ? 'L' : 'M'}${(index / Math.max(1, closes.length - 1) * 54 + 1).toFixed(1)} ${(20 - (close - low) / span * 18).toFixed(1)}`).join('');
  return <svg width="56" height="22" viewBox="0 0 56 22" role="img" aria-label={isUp ? 'Rising over the last day' : 'Falling over the last day'}><path className="spark" d={path} style={{ stroke: isUp ? 'var(--up)' : 'var(--down)' }} /></svg>;
}

interface Quote {
  readonly bid: number;
  readonly ask: number;
  readonly time: number;
}

interface RowProps extends DragProps {
  isSelected: boolean;
  onSelect: () => void;
  onMenu: (event: React.MouseEvent) => void;
}

interface QuoteRowProps extends RowProps {
  quote: Quote | undefined;
  point: number;
  title?: string;
  digits: number;
  symbol: string;
  direction: Direction;
  description: string;
  restingSpread: number | null;
  onOpen: () => void;
}

function QuoteRow({ quote: tick, point, title, digits, symbol, direction, description, restingSpread, isSelected, dropSide, onOpen, onSelect, onMenu, onDragStart, onDragOver, onDrop, onDragEnd }: QuoteRowProps) {
  const stat = useStore(watchStats, (state) => state.bySymbol[symbol]);
  const shown = useStore(listChoices, (state) => state.watch);
  const spread = tick ? Math.round((tick.ask - tick.bid) / point) : restingSpread;
  const change = tick && stat?.open ? (tick.bid - stat.open) / stat.open * 100 : null;
  const isUp = (change ?? 0) >= 0;
  const high = stat && tick ? Math.max(stat.high, tick.bid) : 0;
  const low = stat && tick ? Math.min(stat.low, tick.bid) : 0;
  const rangeAt = stat && tick && high > low ? (tick.bid - low) / (high - low) * 100 : null;
  const hasSub = shown.change || shown.spread || shown.ask || shown.time;
  const hasSpark = shown.spark && !!stat && stat.closes.length > 1;
  // A changed quote flashes its background once; the digits never roll or fade.
  const flash = direction === 'up' ? 'fl-up0' : direction === 'down' ? 'fl-down0' : '';
  return (
    <button
      type="button"
      data-key={symbol}
      className={`row tap quote-row${shown.spark ? ' has-spark' : ''}${shown.compact ? ' is-compact' : ''}${isSelected ? ' is-sel' : ''}${dropClass(dropSide)}`}
      aria-pressed={isSelected}
      title={title}
      onMouseDown={onSelect}
      onDoubleClick={onOpen}
      onContextMenu={onMenu}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/x-openterm-symbol', symbol);
        onDragStart(event);
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <span className="quote-id">
        <span className="quote-symbol">{isBrokerSymbol(symbol) ? symbol : shown.compact ? feedSymbol(symbol) : <SymbolName symbol={symbol} />}</span>
        {shown.name && description && <span className="quote-desc">{description}</span>}
      </span>
      {shown.spark && (hasSpark ? <Sparkline closes={stat.closes} isUp={isUp} /> : <span />)}
      <span className="quote-figures">
        <span key={tick?.time ?? 0} className={`quote-price ${flash}`}>{tick ? formatPrice(tick.bid, digits) : '-'}</span>
        {hasSub && (
          <span className="quote-sub">
            {shown.change && <span className={change === null ? '' : isUp ? 'is-profit' : 'is-loss'}>{change === null ? '-' : `${isUp ? '+' : ''}${change.toFixed(2)}%`}</span>}
            {shown.ask && <span>{tick ? formatPrice(tick.ask, digits) : '-'}</span>}
            {shown.spread && <span>{spread ?? '-'}</span>}
            {shown.time && <span>{tick ? formatClock(tick.time) : '-'}</span>}
          </span>
        )}
      </span>
      {shown.range && <span className="quote-range" aria-hidden="true">{rangeAt !== null && <span className={isUp ? 'is-up' : 'is-down'} style={{ left: `${rangeAt}%` }} />}</span>}
    </button>
  );
}

interface BrokerRowProps extends RowProps {
  spec: SymbolSpec;
}

function BrokerQuoteRow({ spec, ...row }: BrokerRowProps) {
  const tick = useStore(session, (state) => state.ticks[spec.name]);
  const direction = useStore(session, (state) => state.directions[spec.name] ?? 'flat');
  return (
    <QuoteRow
      {...row}
      quote={tick}
      point={spec.point}
      digits={spec.digits}
      symbol={spec.name}
      direction={direction}
      description={spec.description}
      restingSpread={spec.spread}
      onOpen={() => workspace.get().isAnalysisMode ? showSymbol(spec.name) : newOrder(spec.name)}
    />
  );
}

interface FeedRowProps extends RowProps {
  symbol: string;
}

// A data feed's market: quoted without an account, and a double-click charts it since it cannot trade.
function FeedQuoteRow({ symbol, ...row }: FeedRowProps) {
  const quote = useStore(feedSymbols, (state) => state.quotes[symbol]);
  const market = useStore(feedSymbols, (state) => state.symbols[symbol]);
  const direction = useStore(feedSymbols, (state) => state.directions[symbol] ?? 'flat');
  const isListLoaded = useStore(feedSymbols, (state) => Object.keys(state.symbols).length > 0);
  const digits = market?.digits ?? 5;
  return (
    <QuoteRow
      {...row}
      quote={quote}
      point={10 ** -digits}
      title={`${dataOnlyHint(symbol)}. Double-click to show it in the active chart.`}
      digits={digits}
      symbol={symbol}
      direction={direction}
      description={market?.description ?? (isListLoaded ? 'No longer listed' : '')}
      restingSpread={null}
      onOpen={() => showSymbol(symbol)}
    />
  );
}

interface MissingRowProps extends DragProps {
  name: string;
  signIn: AccountSignIn | null;
  isSelected: boolean;
  isOffline: boolean;
  onSelect: () => void;
  onMenu: (event: React.MouseEvent) => void;
}

function MissingRow({ name, signIn, isSelected, isOffline, dropSide, onSelect, onMenu, onDragStart, onDragOver, onDrop, onDragEnd }: MissingRowProps) {
  const shown = useStore(listChoices, (state) => state.watch);
  const reason = signIn ? `Quotes appear once ${signInName(signIn)} has signed in` : isOffline ? 'Quotes appear once an account is connected' : 'This account does not offer this symbol under any name';
  return (
    <button
      type="button"
      data-key={name}
      className={`row tap quote-row is-missing${shown.compact ? ' is-compact' : ''}${isSelected ? ' is-sel' : ''}${dropClass(dropSide)}`}
      aria-pressed={isSelected}
      title={reason}
      onMouseDown={onSelect}
      onContextMenu={onMenu}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <span className="quote-id">
        <span className="quote-symbol">{name}</span>
        {shown.name && <span className="quote-desc">{isOffline || signIn ? 'Waiting for an account' : 'Not offered by this account'}</span>}
      </span>
      <span className="quote-figures"><span className="quote-price">-</span></span>
    </button>
  );
}

interface SectionRowProps extends DragProps {
  row: Extract<WatchRow, { kind: 'section' }>;
  isEditing: boolean;
  onEdit: (isEditing: boolean) => void;
  onMenu: (event: React.MouseEvent) => void;
}

function SectionRow({ row, isEditing, dropSide, onEdit, onMenu, onDragStart, onDragOver, onDrop, onDragEnd }: SectionRowProps) {
  const { entry, count } = row;
  if (isEditing) {
    return (
      <div className="watch-section">
        <NameEditor initial={entry.name} label="Section name" onDone={(name) => {
          if (name !== null) renameWatchSection(entry.id, name);
          onEdit(false);
        }} />
      </div>
    );
  }
  return (
    <button
      type="button"
      className={`tap watch-section${entry.isCollapsed ? ' is-collapsed' : ''}${dropClass(dropSide)}`}
      aria-expanded={!entry.isCollapsed}
      title="Click to fold, double-click to rename"
      onClick={() => toggleWatchSection(entry.id)}
      onDoubleClick={() => onEdit(true)}
      onContextMenu={onMenu}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <span className="watch-section-name">{entry.name}</span>
      <span className="watch-section-count">{count}</span>
      <Glyph name="chevronDown" size={10} isBold />
    </button>
  );
}

interface NameEditorProps {
  initial: string;
  label: string;
  placeholder?: string;
  onDone: (name: string | null) => void;
}

// Commits on Enter or blur, cancels on Escape. A rejected name keeps the editor open with the reason.
function NameEditor({ initial, label, placeholder, onDone }: NameEditorProps) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  const commit = () => {
    if (!value.trim() || value.trim() === initial) return onDone(null);
    try {
      onDone(value);
    } catch (reason) {
      setError((reason as Error).message);
    }
  };
  return (
    <span className="watch-name-editor">
      <input
        autoFocus
        value={value}
        aria-label={label}
        placeholder={placeholder}
        maxLength={64}
        aria-invalid={!!error}
        title={error || undefined}
        onFocus={(event) => event.target.select()}
        onChange={(event) => { setValue(event.target.value); setError(''); }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') onDone(null);
        }}
        onBlur={commit}
      />
      {error && <span role="alert" className="watch-name-error">{error}</span>}
    </span>
  );
}

interface DetailsProps {
  spec: SymbolSpec | undefined;
  market: FeedSymbol | undefined;
}

function SymbolDetails({ spec, market }: DetailsProps) {
  if (!spec && !market) {
    return <p className="empty">Select a symbol</p>;
  }
  const rows: [string, string | number][] = !spec ? [
    ['Description', market!.description],
    ['Path', market!.path],
    ['Digits', market!.digits],
    ['Trade', 'Data only'],
  ] : [
    ['Description', spec.description],
    ['Path', spec.path],
    ['Digits', spec.digits],
    ['Contract size', spec.contractSize],
    ['Spread', spec.isSpreadFloat ? 'floating' : spec.spread],
    ['Stops level', spec.stopsLevel],
    ['Margin currency', spec.currencyMargin],
    ['Profit currency', spec.currencyProfit],
    ['Minimal volume', spec.volumeMin],
    ['Maximal volume', spec.volumeMax],
    ['Volume step', spec.volumeStep],
    ['Swap long', spec.swapLong],
    ['Swap short', spec.swapShort],
    ['Trade', spec.tradeMode],
  ];
  return (
    <table className="grid details">
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label}>
            <th>{label}</th>
            <td>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Editing = { kind: 'create' } | { kind: 'rename' } | { kind: 'section'; at?: number } | { kind: 'sectionName'; id: string };

interface WatchlistBarProps {
  editing: Editing | null;
  onEdit: (editing: Editing | null) => void;
  onAddSymbol: () => void;
}

function WatchlistBar({ editing, onEdit, onAddSymbol }: WatchlistBarProps) {
  const lists = useStore(watchlists, (state) => state.lists);
  const list = useActiveWatchlist();
  const button = useRef<HTMLButtonElement>(null);

  const openMenu = () => {
    const box = button.current?.getBoundingClientRect();
    if (!box) return;
    openMenuAt(box.left, box.bottom + 2, [
      ...lists.map((item) => ({ label: item.name, isChecked: item.id === list.id, action: () => selectWatchlist(item.id) })),
      { label: '', isSeparator: true },
      { label: 'New Watchlist...', action: () => onEdit({ kind: 'create' }) },
      { label: 'Rename...', action: () => onEdit({ kind: 'rename' }) },
      { label: 'Duplicate', action: duplicateActiveWatchlist },
      { label: 'Add Section...', action: () => onEdit({ kind: 'section' }) },
      { label: 'Sort by Name', isDisabled: list.entries.length < 2, action: sortActiveWatchlist },
      { label: '', isSeparator: true },
      { label: lists.length > 1 ? 'Delete Watchlist' : 'Clear Watchlist', isDisabled: lists.length === 1 && !list.entries.length, action: () => {
        void confirmAction(lists.length > 1
          ? { title: `Delete the watchlist ${list.name}?`, body: `Its ${list.entries.length} entries leave this list. Charts, drawings and your other watchlists stay as they are.`, keepLabel: 'Keep it', goLabel: 'Delete watchlist', isDanger: true }
          : { title: `Clear the watchlist ${list.name}?`, body: 'Every symbol and section is removed from it. Charts and drawings stay as they are.', keepLabel: 'Keep them', goLabel: 'Clear watchlist', isDanger: true },
        ).then((isConfirmed) => { if (isConfirmed) deleteActiveWatchlist(); });
      } },
    ]);
  };

  const isNaming = editing?.kind === 'create' || editing?.kind === 'rename' || editing?.kind === 'section';
  return (
    <div className="watch-sets">
      <div className="watch-sets-row">
        {isNaming ? (
          <NameEditor
            initial={editing.kind === 'rename' ? list.name : ''}
            label={editing.kind === 'section' ? 'Section name' : 'Watchlist name'}
            placeholder={editing.kind === 'section' ? 'Section name' : 'Watchlist name'}
            onDone={(name) => {
              if (name !== null) {
                if (editing.kind === 'create') newWatchlist(name);
                else if (editing.kind === 'rename') renameActiveWatchlist(name);
                else addWatchSection(name, editing.at);
              }
              onEdit(null);
            }}
          />
        ) : (
          <button ref={button} type="button" className="row tap watch-list-button" aria-haspopup="menu" title="Switch, create or edit watchlists" onClick={openMenu}>
            <span className="watch-list-name">{list.name}</span>
            <Glyph name="chevronDown" size={10} isBold />
          </button>
        )}
        <span className="watch-sets-space" />
        <ListOptions kind="watch" noun="row" />
        <button type="button" className="row tap mini-button" aria-label="Add a symbol to this watchlist" title="Add a symbol to this watchlist (or start typing in the list)" onClick={onAddSymbol}><Glyph name="plus" /></button>
      </div>
    </div>
  );
}

export function MarketWatch() {
  const list = useActiveWatchlist();
  const lists = useStore(watchlists, (state) => state.lists);
  const all = useStore(session, (state) => state.symbols);
  const markets = useStore(feedSymbols, (state) => state.symbols);
  const signIn = useStore(session, signingIn);
  const hasCharts = useStore(workspace, (state) => state.charts.length > 0);
  const isAnalysis = useStore(workspace, (state) => state.isAnalysisMode);
  const [tab, setTab] = useState<(typeof tabs)[number]>('Symbols');
  const [selected, setSelected] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ index: number; side: DropSide } | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const search = useRef<SymbolSearch>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const time = useStore(session, (state) => Math.max(0, ...Object.values(state.ticks).map((tick) => tick.time)));
  const symbolCount = useMemo(() => Object.keys(all).length, [all]);
  const rows = rowsOf(list, all);
  const specs = watchedSpecs(list, all);
  const feedNames = watchedFeedSymbols(list);
  const searchable = chartSymbols(all, markets);
  const watched = useMemo(() => new Set([...specs.map((spec) => spec.name), ...feedNames]), [specs, feedNames]);
  const isOffline = symbolCount === 0;
  const symbolRows = rows.filter((row): row is Extract<WatchRow, { kind: 'symbol' }> => row.kind === 'symbol');
  const keyOf = (row: Extract<WatchRow, { kind: 'symbol' }>) => row.symbol ?? row.name;

  useEffect(() => {
    if (selected) scroller.current?.querySelector(`[data-key="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  // Stable, so the search field does not re-render with every quote.
  const pick = useCallback((name: string) => {
    if (!watched.has(name)) addToWatchlist([name]);
    setSelected(name);
  }, [watched]);

  const remove = (name: string) => {
    const index = symbolRows.findIndex((row) => keyOf(row) === name);
    removeFromWatchlist([name]);
    if (selected === name) setSelected(symbolRows[index + 1] ? keyOf(symbolRows[index + 1]) : symbolRows[index - 1] ? keyOf(symbolRows[index - 1]) : null);
  };

  const removeUnused = () => {
    const { positions, orders } = session.get();
    removeFromWatchlist(specs.map((spec) => spec.name).filter((name) => !positions.some((item) => item.symbol === name) && !orders.some((item) => item.symbol === name)));
  };

  const otherLists = (name: string): MenuItem[] => lists.filter((item) => item.id !== list.id).map((item) => ({ label: item.name, action: () => addToWatchlist([name], item.id) }));

  const symbolMenu = (event: React.MouseEvent, row: Extract<WatchRow, { kind: 'symbol' }>) => {
    const name = keyOf(row);
    setSelected(name);
    const others = otherLists(name);
    const isListed = row.symbol !== null;
    const canTrade = isListed && canTradeSymbol(name);
    openContextMenu(event, [
      ...(isAnalysis ? [] : [{ label: 'New Order', shortcut: 'F9', isDisabled: !canTrade, action: () => newOrder(name) }]),
      { label: 'Chart in New Layout', isDisabled: !isListed, action: () => openChart(name) },
      { label: 'Show in Active Chart', isDisabled: !isListed || !hasCharts, action: () => showSymbol(name) },
      ...(isAnalysis ? [] : [{ label: 'Depth of Market', shortcut: 'Alt+B', isDisabled: !canTrade, action: () => toggleDepth(name) }]),
      { label: 'Specification...', isDisabled: !canTrade, action: () => openDialog({ kind: 'specification', symbol: name }) },
      { label: '', isSeparator: true },
      { label: 'Add to Watchlist', isDisabled: !others.length, items: others },
      { label: 'Add Section Above...', action: () => setEditing({ kind: 'section', at: row.index }) },
      { label: 'Remove', shortcut: 'Del', action: () => remove(name) },
      { label: 'Symbols...', shortcut: 'Ctrl+U', action: () => openDialog({ kind: 'symbols' }) },
    ]);
  };

  const sectionMenu = (event: React.MouseEvent, row: Extract<WatchRow, { kind: 'section' }>) => openContextMenu(event, [
    { label: row.entry.isCollapsed ? 'Expand' : 'Collapse', action: () => toggleWatchSection(row.entry.id) },
    { label: 'Rename...', action: () => setEditing({ kind: 'sectionName', id: row.entry.id }) },
    { label: 'Add Section Above...', action: () => setEditing({ kind: 'section', at: row.index }) },
    { label: '', isSeparator: true },
    { label: 'Remove Section, Keep Symbols', action: () => removeWatchSection(row.entry.id, false) },
    { label: 'Remove Section and Its Symbols', isDisabled: !row.count, action: () => {
      void confirmAction({ title: `Remove ${row.entry.name} and its ${row.count} symbol${row.count === 1 ? '' : 's'}?`, body: 'They leave this watchlist. Charts, drawings and your other watchlists stay as they are.', keepLabel: 'Keep them', goLabel: 'Remove section', isDanger: true }).then((isConfirmed) => { if (isConfirmed) removeWatchSection(row.entry.id, true); });
    } },
  ]);

  const drag = (row: WatchRow): DragProps => ({
    dropSide: drop?.index === row.index ? drop.side : null,
    onDragStart: (event) => {
      event.dataTransfer.setData(entryType, String(row.index));
      event.dataTransfer.effectAllowed = 'copyMove';
    },
    onDragOver: (event) => {
      if (!event.dataTransfer.types.includes(entryType)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const box = event.currentTarget.getBoundingClientRect();
      const side: DropSide = event.clientY > box.top + box.height / 2 ? 'after' : 'before';
      if (drop?.index !== row.index || drop.side !== side) setDrop({ side, index: row.index });
    },
    onDrop: (event) => {
      const from = Number(event.dataTransfer.getData(entryType));
      setDrop(null);
      if (!Number.isInteger(from)) return;
      event.preventDefault();
      moveWatchEntry(from, drop?.side === 'after' ? row.index + 1 : row.index);
    },
    onDragEnd: () => setDrop(null),
  });

  const onListKey = (event: React.KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    const at = symbolRows.findIndex((row) => keyOf(row) === selected);
    if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      search.current?.focusWith(event.key);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && symbolRows.length) {
      event.preventDefault();
      const next = at < 0 ? 0 : Math.max(0, Math.min(symbolRows.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)));
      setSelected(keyOf(symbolRows[next]));
      // Stepping through the watchlist flips the chart along with it, as in charting apps.
      if (isAnalysis && symbolRows[next].symbol) showSymbol(symbolRows[next].symbol);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && selected && at >= 0) {
      event.preventDefault();
      remove(selected);
    } else if (event.key === 'Enter' && selected && (all[selected] || !isBrokerSymbol(selected))) {
      event.preventDefault();
      if (isAnalysis) showSymbol(selected);
      else openChart(selected);
    }
  };

  return (
    <Panel title={`Market Watch: ${time ? formatClock(time) : '--:--:--'}`}>
      <WatchlistBar editing={editing} onEdit={setEditing} onAddSymbol={() => { setTab('Symbols'); requestAnimationFrame(() => search.current?.focus()); }} />
      {tab === 'Symbols' ? (
        <div
          ref={scroller}
          className="scroll watch-scroll"
          tabIndex={0}
          aria-label={`Watchlist ${list.name}`}
          onKeyDown={onListKey}
          onContextMenu={(event) => openContextMenu(event, [
            ...(isAnalysis ? [] : [{ label: 'New Order', shortcut: 'F9', action: () => newOrder(selected && all[selected] ? selected : specs[0]?.name) }]),
            { label: 'Add Symbol', action: () => search.current?.focus() },
            { label: 'Add Section...', action: () => setEditing({ kind: 'section' }) },
            { label: 'Sort by Name', isDisabled: list.entries.length < 2, action: sortActiveWatchlist },
            { label: 'Symbols...', shortcut: 'Ctrl+U', action: () => openDialog({ kind: 'symbols' }) },
            { label: 'Remove All Unused', isDisabled: !specs.length, action: removeUnused },
          ])}
        >
          {signIn && <p className="empty"><SigningIn signIn={signIn} /></p>}
          <div className="quotes" role="list">
            {!rows.length && !signIn && <p className="empty is-centred">No symbols in this list yet. Add one with the plus button, or type a symbol while a chart is focused.</p>}
            {rows.map((row) => {
              if (row.kind === 'section') {
                return <SectionRow key={row.entry.id} row={row} isEditing={editing?.kind === 'sectionName' && editing.id === row.entry.id} onEdit={(isEditing) => setEditing(isEditing ? { kind: 'sectionName', id: row.entry.id } : null)} onMenu={(event) => sectionMenu(event, row)} {...drag(row)} />;
              }
              const key = keyOf(row);
              const spec = row.symbol ? all[row.symbol] : undefined;
              if (row.symbol && !isBrokerSymbol(row.symbol)) {
                return <FeedQuoteRow key={`${row.index}:${key}`} symbol={row.symbol} isSelected={selected === key} onSelect={() => setSelected(key)} onMenu={(event) => symbolMenu(event, row)} {...drag(row)} />;
              }
              return spec ? (
                <BrokerQuoteRow key={`${row.index}:${key}`} spec={spec} isSelected={selected === key} onSelect={() => setSelected(key)} onMenu={(event) => symbolMenu(event, row)} {...drag(row)} />
              ) : (
                <MissingRow key={`${row.index}:${key}`} name={row.name} signIn={signIn} isOffline={isOffline} isSelected={selected === key} onSelect={() => setSelected(key)} onMenu={(event) => symbolMenu(event, row)} {...drag(row)} />
              );
            })}
            <div className="quote-add">
              <SymbolSearch ref={search} symbols={searchable} watched={watched} signIn={signIn} onPick={pick} onFocus={loadFeedSymbols} />
            </div>
          </div>
          <div className="panel-footer">{specs.length} / {symbolCount}</div>
        </div>
      ) : (
        <div className="scroll">
          <SymbolDetails spec={selected ? all[selected] : specs[0]} market={selected ? markets[selected] : undefined} />
        </div>
      )}
      <div className="pane-foot">
        <Segments label="Watchlist view" value={tab} height={26} options={tabs.map((name) => ({ key: name, label: name }))} onChange={setTab} />
      </div>
    </Panel>
  );
}
