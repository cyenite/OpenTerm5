import { useState } from 'react';
import { newOrder, showInspector, showToolbox, toggleOneClick } from '../../lib/commands';
import { useTradingOff } from '../../lib/trading-off';
import { useVenue } from '../../lib/trading-venue';
import { sentence } from '../accounts/SignInFoot';
import { Glyph } from '../ui/Glyph';
import { log, session } from '../../lib/session';
import { useStore } from '../../lib/store';
import { activeChart, inspectorTabs, openDialog, tradeLists, workspace } from '../../lib/workspace';
import { canTradeSymbol } from '../../../shared/feeds';
import { formatPrice, formatVolume, roundToStep } from '../../lib/format';
import { DepthOfMarket } from '../DepthOfMarket';
import { ExposureTab, HistoryTab, JournalTab, OrdersList, PositionsList, TradeTools } from '../Toolbox';
import { TradeAssistant } from '../TradeAssistant';
import { Segments } from '../ui/Segments';

// What the trading panel shows when there is no signed-in account behind it. Balance, positions
// and orders are never shown from memory.
function AccountCover() {
  const signIn = useStore(session, (state) => state.signIn);
  const isBusy = signIn?.state === 'signing-in';
  const isFailed = signIn?.state === 'failed';
  const login = () => openDialog({ kind: 'login', ...(signIn?.id ? { profileId: signIn.id } : {}) });
  return (
    <div className="cover" role="status">
      {isBusy && <span className="busy is-lg" aria-hidden />}
      <h2>{isBusy ? 'Signing in…' : isFailed ? 'Sign-in failed' : 'Not logged in'}</h2>
      <p>{isBusy ? 'Positions and orders appear when the broker answers.' : isFailed ? `${sentence(signIn.error ?? 'The broker refused the sign-in')}${signIn.id ? '' : ' Nothing was saved.'}` : 'Log in to see your balance, positions and orders, and to trade. Charts and lists stay as you left them.'}</p>
      {!isBusy && <button type="button" className="is-go tap" onClick={login}>{isFailed ? 'Try again' : 'Log in'}</button>}
    </div>
  );
}

const grouped = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Equity first, because it is the number that says how the account stands right now.
function AccountSummary() {
  const account = useStore(session, (state) => state.account);
  if (!account) return null;
  const floating = account.equity - account.balance;
  const used = account.equity > 0 ? Math.min(100, account.margin / account.equity * 100) : 0;
  return (
    <div className="summary">
      <div className="summary-cap"><span>Equity</span><span>{account.currency}</span></div>
      <div className="summary-equity">{grouped(account.equity)}</div>
      <div className={`summary-float ${floating > 0 ? 'is-profit' : floating < 0 ? 'is-loss' : ''}`}>{floating > 0 ? '+' : ''}{grouped(floating)} <span>open P/L</span></div>
      <div className="summary-margin"><span>Margin used {used.toFixed(1)}%</span><span>Level {account.marginLevel ? `${account.marginLevel.toFixed(0)}%` : '-'}</span></div>
      <div className="summary-bar" role="progressbar" aria-label="Margin used" aria-valuenow={Math.round(used)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${used}%` }} /></div>
      <dl className="summary-stats">
        <div><dt>Balance</dt><dd>{grouped(account.balance)}</dd></div>
        <div><dt>Margin</dt><dd>{grouped(account.margin)}</dd></div>
        <div><dt>Free</dt><dd>{grouped(account.marginFree)}</dd></div>
      </dl>
    </div>
  );
}

function TradesView() {
  const list = useStore(workspace, (state) => state.toolboxTab === 'journal' ? 'trade' : state.toolboxTab);
  const positions = useStore(session, (state) => state.positions.length);
  const orders = useStore(session, (state) => state.orders.length);
  const counts: Partial<Record<typeof list, number>> = { trade: positions, orders };
  return (
    <div className="insp-view">
      <AccountSummary />
      <div className="insp-lists">
        <Segments label="Trades" value={list} height={30} isFitted options={tradeLists.map((item) => ({ key: item.key, label: item.label, count: counts[item.key] }))} onChange={showToolbox} />
        <TradeTools list={list} />
      </div>
      {list === 'trade' && <PositionsList />}
      {list === 'orders' && <OrdersList />}
      {list === 'history' && <HistoryTab />}
      {list === 'exposure' && <ExposureTab />}
    </div>
  );
}

interface QuickTicketProps {
  symbol: string;
  isOff: boolean;
}

// Sell and Buy at market with the volume between them. It is only on screen while One-click is
// on, which the person agreed to once.
function QuickTicket({ symbol, isOff }: QuickTicketProps) {
  const venue = useVenue(false);
  const tick = venue.quotes[symbol];
  const spec = useStore(session, (state) => state.symbols[symbol]);
  const [volume, setVolume] = useState(0.1);
  const [pendingSide, setPendingSide] = useState<'buy' | 'sell' | null>(null);
  const digits = spec?.digits ?? 5;
  const step = spec?.volumeStep ?? 0.01;
  const isBlocked = isOff || !venue.canTrade || !!pendingSide || !tick;
  const adjust = (delta: number) => setVolume(roundToStep(Math.min(spec?.volumeMax ?? 100, Math.max(spec?.volumeMin ?? 0.01, volume + delta)), step));
  const trade = async (side: 'buy' | 'sell') => {
    setPendingSide(side);
    try {
      const result = await venue.sendOrder({ action: 'deal', symbol, type: side, volume });
      if (!result.isSuccess) log(`one click ${side} ${formatVolume(volume)} ${symbol} failed: ${result.comment}`, 'Trades');
    } finally {
      setPendingSide(null);
    }
  };
  return (
    <div className="quick-ticket">
      <button type="button" className="tap quick-side is-sell" disabled={isBlocked} aria-busy={pendingSide === 'sell'} onClick={() => void trade('sell')}>
        <span>SELL</span>
        <strong>{tick ? formatPrice(tick.bid, digits) : '-'}</strong>
      </button>
      <div className="quick-volume">
        <span>{spec?.volumeStep && spec.contractSize === 1 ? 'Size' : 'Lots'}</span>
        <div>
          <button type="button" className="tbtn tap" aria-label="Decrease volume" onClick={() => adjust(-step)}><Glyph name="minus" size={11} isBold /></button>
          <b>{formatVolume(volume)}</b>
          <button type="button" className="tbtn tap" aria-label="Increase volume" onClick={() => adjust(step)}><Glyph name="plus" size={11} isBold /></button>
        </div>
      </div>
      <button type="button" className="tap quick-side is-buy" disabled={isBlocked} aria-busy={pendingSide === 'buy'} onClick={() => void trade('buy')}>
        <span>BUY</span>
        <strong>{tick ? formatPrice(tick.ask, digits) : '-'}</strong>
      </button>
    </div>
  );
}

// One-click and the full ticket, always in the same place under the lists.
function TicketStrip() {
  const chartId = useStore(workspace, (state) => activeChart(state)?.id);
  const symbol = useStore(workspace, (state) => activeChart(state)?.symbol);
  const isOneClickEnabled = useStore(workspace, (state) => state.isOneClickEnabled);
  const reason = useTradingOff({ symbol, chartId });
  const isOpen = isOneClickEnabled && !!symbol;
  return (
    <div className="ticket-strip">
      <div className="fold" style={{ gridTemplateRows: isOpen ? '1fr' : '0fr' }}>
        <div className="fold-in" style={{ visibility: isOpen ? 'visible' : 'hidden' }}>
          {isOpen && <QuickTicket symbol={symbol} isOff={!!reason} />}
        </div>
      </div>
      {reason && <p className="ticket-off" role="status">{reason}</p>}
      <div className="ticket-row">
        <button type="button" role="switch" aria-checked={isOneClickEnabled} className="tap ticket-one-click" title="Buy and sell at once, without a ticket. Turning it on asks once." onClick={() => void toggleOneClick()}>
          <Glyph name="bolt" />One-click<span className="sw"><i /></span>
        </button>
        <button type="button" className="tap ticket-new" aria-disabled={!!reason || undefined} title={reason ?? 'Open the order ticket for the active chart'} onClick={() => { if (!reason) newOrder(); }}>
          New Order<span>F9</span>
        </button>
      </div>
    </div>
  );
}

// The trading panel: positions and orders, depth, the Trade Assistant and the application log.
export function Inspector() {
  const tab = useStore(workspace, (state) => state.inspectorTab);
  const depthSymbol = useStore(workspace, (state) => state.depthSymbol ?? activeChart(state)?.symbol ?? null);
  const hasAccount = useStore(session, (state) => !!state.account);
  const needsAccount = tab !== 'log';
  return (
    <aside className="glass insp mv" aria-label="Trading panel">
      <div className="insp-head">
        <Segments label="Trading panel" value={tab} height={32} options={inspectorTabs} onChange={(key) => showInspector(key)} />
      </div>
      <div className="insp-body">
        {!hasAccount && needsAccount && <AccountCover />}
        {tab === 'trades' && <TradesView />}
        {tab === 'depth' && (depthSymbol && canTradeSymbol(depthSymbol) ? <DepthOfMarket symbol={depthSymbol} /> : <p className="empty is-centred">Depth of Market needs a chart of an instrument your account trades.</p>)}
        {tab === 'assist' && <TradeAssistant />}
        {tab === 'log' && <JournalTab />}
      </div>
      {tab !== 'log' && <TicketStrip />}
    </aside>
  );
}
