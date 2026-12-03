import { useEffect, useMemo, useRef, useState } from 'react';
import { orderType, type Account, type History, type Order, type Position } from '../../shared/protocol';
import { toggleDepth } from '../lib/commands';
import { downloadHistory } from '../lib/history-export';
import { formatMoney, formatPrice, formatTime, formatVolume } from '../lib/format';
import { closePosition, isTradePending, log, sendOrder, session, terminal } from '../lib/session';
import { useStore } from '../lib/store';
import { openDialog, type ToolboxTab } from '../lib/workspace';
import { openContextMenu, openMenuAt } from '../lib/context-menu';
import { listChoices } from '../lib/list-options';
import { formatClock } from '../lib/format';
import type { MenuItem } from './MenuBar';
import { Glyph } from './ui/Glyph';
import { Popover } from './ui/Popover';
import { confirmAction } from '../lib/confirm';
import { confirmBulk, type ConfirmedBulk } from '../lib/trade-confirm';
import { ListOptions } from './ui/ListOptions';
import { defaultSymbol } from '../lib/broker-symbols';
import { bulkKinds, type BulkKind } from '../../shared/automation';
import { runBulkTrades } from '../lib/automation';
import { hoverTrade, leaveTrade, orderGroup, positionGroup, togglePinnedTrade, tradeFocus } from '../lib/trade-focus';

async function runBulk(kind: BulkKind, ticket?: number, symbol?: string): Promise<void> {
  const label = `${bulkKinds.find((candidate) => candidate.key === kind)?.label ?? kind}${ticket ? ` #${ticket}` : ''}${symbol ? ` ${symbol}` : ''}`;
  try {
    const outcomes = await runBulkTrades(label, { kind, ticket, symbol });
    const failed = outcomes.filter((outcome) => !outcome.result.isSuccess);
    if (failed.length) log(`${kind}: ${failed.length} of ${outcomes.length} failed: ${failed[0].result.comment}`, 'Trades');
  } catch (error) {
    log(`${kind}: ${(error as Error).message}`, 'Trades');
  }
}

const historyPeriods = [
  { key: 'today', label: 'Today', days: 1 },
  { key: 'week', label: 'Last week', days: 7 },
  { key: 'month', label: 'Last month', days: 31 },
  { key: 'quarter', label: 'Last 3 months', days: 92 },
  { key: 'all', label: 'All history', days: 36500 },
] as const;

function useDigits(symbol: string): number {
  return useStore(session, (state) => state.symbols[symbol]?.digits ?? 5);
}

function profitClass(value: number): string {
  return value > 0 ? 'is-profit' : value < 0 ? 'is-loss' : '';
}

// Hovering a card highlights the trade on its charts; opening the card pins it there.
function useTradeFocus(group: string) {
  const isPinned = useStore(tradeFocus, (state) => state.pinned === group);
  return { isPinned, onMouseEnter: () => hoverTrade(group), onMouseLeave: () => leaveTrade(group), pin: () => togglePinnedTrade(group) };
}

// A pip is ten points on the three and five digit quotes brokers use for forex, and one point elsewhere.
function pipOf(digits: number): number {
  return (digits === 3 || digits === 5 ? 10 : 1) / 10 ** digits;
}

const signed = (value: number) => `${value > 0 ? '+' : ''}${formatMoney(value)}`;
const clamp = (share: number) => Math.min(100, Math.max(0, share * 100));

interface PositionCardProps {
  position: Position;
  onMenu: (event: React.MouseEvent) => void;
}

function PositionCard({ position, onMenu }: PositionCardProps) {
  const digits = useDigits(position.symbol);
  const spec = useStore(session, (state) => state.symbols[position.symbol]);
  const shown = useStore(listChoices, (state) => state.positions);
  const isClosing = useStore(session, (state) => isTradePending(state, { position: position.ticket }));
  const [isOpen, setIsOpen] = useState(false);
  const focus = useTradeFocus(positionGroup(position.ticket));
  const sign = position.side === 'buy' ? 1 : -1;
  const move = (position.priceCurrent - position.priceOpen) * sign;
  const risk = position.sl ? (position.priceOpen - position.sl) * sign : 0;
  const pips = move / pipOf(digits);
  const r = risk > 0 ? move / risk : null;
  const tone = profitClass(position.profit);
  const hasRange = !!position.sl && !!position.tp && position.tp !== position.sl;
  const at = (price: number) => clamp((price - position.sl) / (position.tp - position.sl));
  const entryAt = hasRange ? at(position.priceOpen) : 0;
  const currentAt = hasRange ? at(position.priceCurrent) : 0;
  const step = spec?.volumeStep || 0.01;
  const half = Math.floor(position.volume / 2 / step + 1e-9) * step;
  const canHalve = half >= (spec?.volumeMin ?? step) && half < position.volume;
  const isAtBreakEven = Math.abs(position.sl - position.priceOpen) < pipOf(digits) / 10;
  const report = (what: string) => (result: { isSuccess: boolean; comment: string }) => { if (!result.isSuccess) log(`${what} #${position.ticket} failed: ${result.comment}`, 'Trades'); };
  const hasSub = shown.prices || shown.pips || shown.r;
  return (
    <div className={['pcard', isOpen && 'is-open', isClosing && 'is-pending', focus.isPinned && 'is-focused'].filter(Boolean).join(' ')} aria-busy={isClosing} onContextMenu={onMenu} onMouseEnter={focus.onMouseEnter} onMouseLeave={focus.onMouseLeave}>
      <button type="button" className="pcard-head tap" aria-expanded={isOpen} onClick={() => { setIsOpen((open) => !open); focus.pin(); }} onDoubleClick={() => openDialog({ kind: 'modifyPosition', ticket: position.ticket })}>
        <span className="pcard-main">
          <span className="pcard-symbol">{position.symbol}</span>
          <span className={`pcard-side is-${position.side}`}>{position.side} {formatVolume(position.volume)}</span>
          <span className={`pcard-result ${tone}`}>{signed(position.profit)}</span>
        </span>
        {hasSub && (
          <span className="pcard-sub">
            {shown.prices && <span>{formatPrice(position.priceOpen, digits)} to {formatPrice(position.priceCurrent, digits)}</span>}
            <span className="pcard-space" />
            {shown.pips && <span className={`pcard-figure ${tone}`}>{pips >= 0 ? '+' : ''}{pips.toFixed(1)} pips</span>}
            {shown.r && <span className={`pcard-figure ${tone}`}>{r === null ? 'no stop' : `${r >= 0 ? '+' : ''}${r.toFixed(1)}R`}</span>}
          </span>
        )}
        {shown.bar && hasRange && (
          <span className="pcard-bar" role="img" aria-label={`${Math.round(currentAt)} percent of the way from stop to target`}>
            <span className="pcard-track" />
            <span className={`pcard-fill ${tone}`} style={{ left: `${Math.min(entryAt, currentAt)}%`, width: `${Math.abs(currentAt - entryAt)}%` }} />
            <span className="pcard-entry" style={{ left: `${entryAt}%` }} />
            <span className={`pcard-now ${tone}`} style={{ left: `${currentAt}%` }} />
          </span>
        )}
        {shown.levels && <span className="pcard-levels"><span>SL {position.sl ? formatPrice(position.sl, digits) : 'none'}</span><span>{position.tp ? `TP ${formatPrice(position.tp, digits)}` : 'No target'}</span></span>}
        {shown.ticket && <span className="pcard-levels"><span>#{position.ticket}</span><span>{formatTime(position.time)}</span></span>}
        {shown.swap && <span className="pcard-levels"><span>Swap</span><span>{formatMoney(position.swap)}</span></span>}
        {shown.comment && position.comment && <span className="pcard-levels"><span>{position.comment}</span></span>}
      </button>
      <div className="fold" style={{ gridTemplateRows: isOpen ? '1fr' : '0fr' }}>
        <div className="fold-in" style={{ visibility: isOpen ? 'visible' : 'hidden' }}>
          <dl className="pcard-stats">
            <div><dt>Entry</dt><dd>{formatPrice(position.priceOpen, digits)}</dd></div>
            <div><dt>Now</dt><dd>{formatPrice(position.priceCurrent, digits)}</dd></div>
            <div><dt>Swap</dt><dd>{formatMoney(position.swap)}</dd></div>
            <div><dt>Note</dt><dd>{position.comment || `#${position.ticket}`}</dd></div>
          </dl>
          <div className="pcard-actions">
            <button type="button" className="tap pcard-action is-close" disabled={isClosing} aria-label={`Close ${position.symbol} ${position.side} ${formatVolume(position.volume)}`} onClick={() => void closePosition(position).then(report('close'))}>{isClosing ? <span className="busy" aria-hidden /> : 'Close'}</button>
            <button type="button" className="tap pcard-action" disabled={isClosing || !canHalve} title={canHalve ? `Close ${formatVolume(half)} and keep the rest open` : 'The position is too small to close half of it'} onClick={() => void closePosition(position, half).then(report('close half of'))}>Half</button>
            <button type="button" className="tap pcard-action is-wide" disabled={isClosing || isAtBreakEven} title="Move the stop loss to the entry price" onClick={() => void sendOrder({ action: 'sltp', symbol: position.symbol, position: position.ticket, sl: position.priceOpen, tp: position.tp }, `Break-even #${position.ticket}`).then(report('break-even'))}>Break-even</button>
            <button type="button" className="tap pcard-action" onClick={() => openDialog({ kind: 'modifyPosition', ticket: position.ticket })}>Modify</button>
            <button type="button" className="tap pcard-action is-icon" aria-label={`More actions for ${position.symbol} #${position.ticket}`} title="More actions" onClick={onMenu}><Glyph name="more" /></button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface OrderCardProps {
  order: Order;
  onMenu: (event: React.MouseEvent) => void;
}

function OrderCard({ order, onMenu }: OrderCardProps) {
  const digits = useDigits(order.symbol);
  const isRemoving = useStore(session, (state) => isTradePending(state, { order: order.ticket }));
  const focus = useTradeFocus(orderGroup(order.ticket));
  const distance = order.priceCurrent ? Math.abs(order.priceOpen - order.priceCurrent) / pipOf(digits) : null;
  const cancel = async () => {
    const result = await sendOrder({ action: 'remove', order: order.ticket });
    if (!result.isSuccess) log(`delete order #${order.ticket} failed: ${result.comment}`, 'Trades');
  };
  return (
    <div className={['pcard', 'is-order', isRemoving && 'is-pending', focus.isPinned && 'is-focused'].filter(Boolean).join(' ')} aria-busy={isRemoving} onContextMenu={onMenu} onMouseEnter={focus.onMouseEnter} onMouseLeave={focus.onMouseLeave} onDoubleClick={() => openDialog({ kind: 'modifyOrder', ticket: order.ticket })}>
      <div className="pcard-main">
        <button type="button" className="tap plain pcard-symbol" title="Modify this order" onClick={() => openDialog({ kind: 'modifyOrder', ticket: order.ticket })}>{order.symbol}</button>
        <span className="pcard-side is-order">{orderType(order.type)?.label ?? order.type} {formatVolume(order.volume)}</span>
        <span className="pcard-price">{formatPrice(order.priceOpen, digits)}</span>
      </div>
      <div className="pcard-sub">
        <span>{distance === null ? '' : `${distance.toFixed(1)} pips away · `}SL {order.sl ? formatPrice(order.sl, digits) : 'none'} · TP {order.tp ? formatPrice(order.tp, digits) : 'none'}</span>
        <span className="pcard-space" />
        <button type="button" className="tap plain pcard-cancel" disabled={isRemoving} aria-label={`Cancel the ${order.symbol} order #${order.ticket}`} onClick={cancel}>{isRemoving ? <span className="busy" aria-hidden /> : 'Cancel'}</button>
      </div>
    </div>
  );
}

function askThen(kind: ConfirmedBulk, positions: readonly Position[], orders: readonly Order[]): void {
  void confirmBulk(kind, positions, orders, session.get().account?.currency ?? '').then((isConfirmed) => { if (isConfirmed) void runBulk(kind); });
}

function bulkItems(positions: readonly Position[], orders: readonly Order[]): MenuItem[] {
  return [
    { label: 'Close All Positions', isDisabled: positions.length === 0, action: () => askThen('closeAll', positions, orders) },
    { label: 'Close Profitable', isDisabled: positions.length === 0, action: () => void runBulk('closeProfitable') },
    { label: 'Close Losing', isDisabled: positions.length === 0, action: () => askThen('closeLosing', positions, orders) },
    { label: 'Delete All Pending Orders', isDisabled: orders.length === 0, action: () => askThen('deletePending', positions, orders) },
    { label: 'Move All Stops to Break-even', isDisabled: positions.length === 0, action: () => void runBulk('breakEvenAll') },
  ];
}

function reverse(position: Position): void {
  const other = position.side === 'buy' ? 'sell' : 'buy';
  void confirmAction({
    title: `Reverse ${position.symbol} ${position.side} ${formatVolume(position.volume)}?`,
    body: `Closes #${position.ticket} at market and opens ${formatVolume(position.volume)} ${position.symbol} ${other}. Two market orders are sent.`,
    rows: [{ label: 'Result of the close at current prices', value: signed(position.profit + position.swap), ...(position.profit + position.swap ? { tone: position.profit + position.swap > 0 ? 'profit' as const : 'loss' as const } : {}) }],
    keepLabel: 'Keep it open',
    goLabel: 'Reverse position',
    isDanger: true,
  }).then((isConfirmed) => { if (isConfirmed) void runBulk('reverse', position.ticket); });
}

function positionItems(position: Position, positions: readonly Position[], orders: readonly Order[], account: Account | null): MenuItem[] {
  return [
    { label: 'New Order', shortcut: 'F9', action: () => openDialog({ kind: 'order', symbol: position.symbol }) },
    { label: 'Close Position', action: () => void closePosition(position) },
    { label: 'Close By...', isDisabled: !account?.isHedging || account?.isFifo !== false || !positions.some((other) => other.symbol === position.symbol && other.side !== position.side), action: () => openDialog({ kind: 'closeBy', ticket: position.ticket }) },
    { label: 'Modify or Delete', action: () => openDialog({ kind: 'modifyPosition', ticket: position.ticket }) },
    { label: 'Manage (trailing, break-even, partials)...', action: () => openDialog({ kind: 'manage', ticket: position.ticket }) },
    { label: 'Reverse Position', action: () => reverse(position) },
    { label: 'Depth of Market', action: () => toggleDepth(position.symbol) },
    { label: '', isSeparator: true },
    { label: `Close All ${position.symbol}`, action: () => void runBulk('closeSymbol', undefined, position.symbol) },
    ...bulkItems(positions, orders),
  ];
}

export function PositionsList() {
  const positions = useStore(session, (state) => state.positions);
  const orders = useStore(session, (state) => state.orders);
  const account = useStore(session, (state) => state.account);
  const total = positions.reduce((sum, position) => sum + position.profit + position.swap, 0);
  const areaMenu = (event: React.MouseEvent) => openContextMenu(event, [{ label: 'New Order', shortcut: 'F9', action: () => openDialog({ kind: 'order', symbol: positions[0]?.symbol ?? defaultSymbol() }) }, { label: '', isSeparator: true }, ...bulkItems(positions, orders)]);
  return (
    <div className="scroll card-list" onContextMenu={areaMenu}>
      {!positions.length && <p className="empty is-centred">No open positions. Plan one from the Assist tab, or press New Order.</p>}
      {positions.map((position) => <PositionCard key={position.ticket} position={position} onMenu={(event) => { event.stopPropagation(); openContextMenu(event, positionItems(position, positions, orders, account)); }} />)}
      {positions.length > 1 && <div className="kv card-total"><span>{positions.length} positions, with swap</span><span className={profitClass(total)}>{signed(total)}</span></div>}
    </div>
  );
}

export function OrdersList() {
  const positions = useStore(session, (state) => state.positions);
  const orders = useStore(session, (state) => state.orders);
  const areaMenu = (event: React.MouseEvent) => openContextMenu(event, [{ label: 'New Order', shortcut: 'F9', action: () => openDialog({ kind: 'order', symbol: orders[0]?.symbol ?? defaultSymbol() }) }, { label: '', isSeparator: true }, ...bulkItems(positions, orders)]);
  const orderMenu = (event: React.MouseEvent, order: Order) => {
    event.stopPropagation();
    openContextMenu(event, [
      { label: 'Modify Order', action: () => openDialog({ kind: 'modifyOrder', ticket: order.ticket }) },
      { label: 'Delete Order', action: () => void sendOrder({ action: 'remove', order: order.ticket }) },
      { label: '', isSeparator: true },
      { label: 'Delete All Pending Orders', action: () => askThen('deletePending', positions, orders) },
    ]);
  };
  return (
    <div className="scroll card-list" onContextMenu={areaMenu}>
      {!orders.length && <p className="empty is-centred">No pending orders.</p>}
      {orders.map((order) => <OrderCard key={order.ticket} order={order} onMenu={(event) => orderMenu(event, order)} />)}
    </div>
  );
}

interface TradeToolsProps {
  list: ToolboxTab;
}

// What each card shows, and the actions that touch several trades at once.
export function TradeTools({ list }: TradeToolsProps) {
  const positions = useStore(session, (state) => state.positions);
  const orders = useStore(session, (state) => state.orders);
  const trigger = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      {list === 'trade' && <ListOptions kind="positions" noun="card" isFilled />}
      <button ref={trigger} type="button" className={`tbtn tap fill-button${isOpen ? ' is-on' : ''}`} aria-label="Bulk actions" title="Close or change several trades at once" aria-expanded={isOpen} aria-haspopup="dialog" onClick={() => setIsOpen((open) => !open)}><Glyph name="more" /></button>
      {isOpen && (
        <Popover anchor={trigger} label="Bulk actions" width={230} placement="below-end" className="is-list" onClose={() => setIsOpen(false)}>
          {bulkItems(positions, orders).map((item) => (
            <button key={item.label} type="button" className={`row tap mi${/Losing|Delete|All Positions/.test(item.label) ? ' is-danger' : ''}`} aria-disabled={item.isDisabled || undefined} onClick={() => { if (item.isDisabled) return; setIsOpen(false); item.action?.(); }}>{item.label}</button>
          ))}
        </Popover>
      )}
    </>
  );
}

// Net exposure by asset: what the open positions add up to in each base currency.
export function ExposureTab() {
  const positions = useStore(session, (state) => state.positions);
  const symbols = useStore(session, (state) => state.symbols);
  const currency = useStore(session, (state) => state.account?.currency ?? '');
  const rows = useMemo(() => {
    const totals = new Map<string, { volume: number; profit: number }>();
    for (const position of positions) {
      const spec = symbols[position.symbol];
      const units = position.volume * (spec?.contractSize ?? 1) * (position.side === 'buy' ? 1 : -1);
      const asset = spec?.currencyBase ?? position.symbol;
      const total = totals.get(asset) ?? { volume: 0, profit: 0 };
      totals.set(asset, { volume: total.volume + units, profit: total.profit + position.profit });
    }
    return [...totals.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [positions, symbols]);
  const largest = Math.max(1, ...rows.map(([, total]) => Math.abs(total.profit)));

  return (
    <div className="scroll card-list">
      {rows.length === 0 && <p className="empty is-centred">No open positions, so nothing is exposed.</p>}
      {rows.length > 0 && <p className="list-note">Net position in each asset, and its open result in {currency || 'the account currency'}.</p>}
      {rows.map(([asset, total]) => (
        <div key={asset} className="exposure-row">
          <div className="exposure-main">
            <strong>{asset}</strong>
            <span className={total.volume >= 0 ? 'is-profit' : 'is-loss'}>{total.volume >= 0 ? 'Long' : 'Short'} {Math.abs(total.volume).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
            <span className={`exposure-result ${profitClass(total.profit)}`}>{signed(total.profit)}</span>
          </div>
          <div className="exposure-bar"><div className={total.profit >= 0 ? 'is-profit' : 'is-loss'} style={{ width: `${Math.abs(total.profit) / largest * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

export function HistoryTab() {
  const [period, setPeriod] = useState<(typeof historyPeriods)[number]['key']>('week');
  const [history, setHistory] = useState<History | null>(null);
  const isLinked = useStore(session, (state) => state.link.state === 'open' && (state.status?.mode !== 'mt5-web' || !!state.account));
  const accountLogin = useStore(session, (state) => state.account?.login);
  const positionCount = useStore(session, (state) => state.positions.length + state.orders.length);
  const symbols = useStore(session, (state) => state.symbols);
  const shown = useStore(listChoices, (state) => state.history);

  useEffect(() => {
    let isCurrent = true;
    setHistory(null);
    if (!isLinked) return;
    const days = historyPeriods.find((candidate) => candidate.key === period)!.days;
    const to = Math.floor(Date.now() / 1000) + 86400;
    terminal
      .request('history.get', { from: to - days * 86400 - 86400, to })
      .then((result) => { if (isCurrent) setHistory(result); })
      .catch((error: Error) => log(`history request failed: ${error.message}`, 'History'));
    return () => { isCurrent = false; };
  }, [period, isLinked, positionCount, accountLogin]);

  const deals = [...(history?.deals ?? [])].sort((left, right) => right.time - left.time);
  const profit = deals.filter((deal) => deal.type === 'buy' || deal.type === 'sell').reduce((sum, deal) => sum + deal.profit + deal.swap + deal.commission + deal.fee, 0);
  const deposit = deals.filter((deal) => deal.type === 'balance').reduce((sum, deal) => sum + deal.profit, 0);
  const periodItems = (): MenuItem[] => historyPeriods.map((candidate) => ({ label: candidate.label, isChecked: period === candidate.key, action: () => setPeriod(candidate.key) }));
  const menu = (event: React.MouseEvent) => openContextMenu(event, [...periodItems(), { label: '', isSeparator: true }, { label: 'Export CSV', isDisabled: !history, action: () => history && downloadHistory(history) }]);

  return (
    <div className="scroll card-list" onContextMenu={menu}>
      <div className="list-bar">
        <button type="button" className="tbtn tap fill-button is-text" aria-haspopup="menu" onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); openMenuAt(box.left, box.bottom + 4, periodItems(), event.currentTarget.ownerDocument.defaultView ?? window); }}>{historyPeriods.find((candidate) => candidate.key === period)!.label}<Glyph name="chevronDown" size={10} isBold /></button>
        <span className="pcard-space" />
        <ListOptions kind="history" noun="row" />
      </div>
      {!history && <p className="empty is-centred">{isLinked ? 'Loading the deals for this period…' : 'History shows once an account is signed in.'}</p>}
      {history && !deals.length && <p className="empty is-centred">No deals in this period.</p>}
      {deals.map((deal) => {
        const isTrade = deal.type === 'buy' || deal.type === 'sell';
        const costs = deal.commission + deal.swap + deal.fee;
        return (
          <div key={deal.ticket} className="deal-row">
            <div className="deal-text">
              <div><strong>{deal.symbol || deal.type}</strong>{isTrade && <span className={deal.type === 'buy' ? 'is-profit' : 'is-loss'}> {deal.type} {deal.volume ? formatVolume(deal.volume) : ''}</span>}{isTrade && deal.entry ? <span className="deal-entry"> {deal.entry}</span> : null}</div>
              <div className="deal-sub">{formatTime(deal.time)}{isTrade ? ` · ${formatPrice(deal.price, symbols[deal.symbol]?.digits ?? 5)}` : ''}</div>
              {shown.ticket && <div className="deal-sub">Deal #{deal.ticket}{deal.order ? ` · order #${deal.order}` : ''}</div>}
              {shown.costs && isTrade && <div className="deal-sub">Commission {formatMoney(deal.commission)} · swap {formatMoney(deal.swap)}{costs ? ` · costs ${formatMoney(costs)}` : ''}</div>}
              {shown.comment && deal.comment && <div className="deal-sub">{deal.comment}</div>}
            </div>
            <span className={`deal-result ${profitClass(deal.profit)}`}>{signed(deal.profit)}</span>
          </div>
        );
      })}
      {history && deals.length > 0 && (
        <>
          <div className="kv card-total"><span>Profit, with costs</span><span className={profitClass(profit)}>{signed(profit)}</span></div>
          <div className="kv"><span>Deposits and withdrawals</span><span>{signed(deposit)}</span></div>
          <div className="kv"><span>Deals</span><span>{deals.length}</span></div>
        </>
      )}
      <button type="button" className="tbtn tap fill-button is-text is-centred" aria-disabled={!history || undefined} onClick={() => history && downloadHistory(history)}>Export CSV</button>
    </div>
  );
}

const logLimit = 400;

// The application log: every failure in the app is reported here, signed in or not.
export function JournalTab() {
  const journal = useStore(session, (state) => state.journal);
  const [query, setQuery] = useState('');
  const text = () => [...journal].reverse().map((entry) => `${formatTime(entry.time)}\t${entry.source}\t${entry.message}`).join('\n');
  const menu = (event: React.MouseEvent) => openContextMenu(event, [
    { label: 'Copy All', isDisabled: !journal.length, action: () => void navigator.clipboard.writeText(text()) },
    { label: 'Clear', isDisabled: !journal.length, action: () => session.set({ journal: [] }) },
  ]);
  const words = query.trim().toLowerCase();
  const matching = words ? journal.filter((entry) => `${entry.source} ${entry.message}`.toLowerCase().includes(words)) : journal;
  const entries = matching.slice(-logLimit).reverse();
  return (
    <div className="insp-view">
      <div className="log-head">
        <h2 className="h2">Application log</h2>
        <button type="button" className="tbtn tap fill-button is-text" aria-disabled={!journal.length || undefined} onClick={() => { if (journal.length) void navigator.clipboard.writeText(text()); }}>Copy all</button>
        <button type="button" className="tbtn tap fill-button is-text" aria-disabled={!journal.length || undefined} onClick={() => session.set({ journal: [] })}>Clear</button>
      </div>
      <label className="inp log-filter"><Glyph name="search" /><span className="sr-only">Filter the log</span><input className="plain" value={query} placeholder="Filter by source or text" spellCheck={false} onChange={(event) => setQuery(event.target.value)} /></label>
      <div className="scroll card-list" onContextMenu={menu} role="log" aria-label="Application log">
        {!entries.length && <p className="empty is-centred">{journal.length ? 'Nothing in the log matches.' : 'Nothing logged yet. Sign-in failures, refused orders, sync and update errors appear here.'}</p>}
        {entries.map((entry, index) => (
          <div key={`${entry.time}-${index}`} className="log-row">
            <div className="log-meta"><span>{formatClock(entry.time)}</span><span>{entry.source}</span></div>
            <div className="log-text">{entry.message}</div>
          </div>
        ))}
        {matching.length > logLimit && <p className="list-note">Showing the newest {logLimit} of {matching.length} lines. Copy all takes every line.</p>}
      </div>
    </div>
  );
}
