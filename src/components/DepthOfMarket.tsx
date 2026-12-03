import { Component } from 'react';
import type { Book, OrderTypeKey } from '../../shared/protocol';
import { canTradeSymbol } from '../../shared/feeds';
import { formatPrice } from '../lib/format';
import { session, signingIn, terminal, type SessionState } from '../lib/session';
import { openDialog } from '../lib/workspace';
import { Panel } from './Panel';
import { openContextMenu } from '../lib/context-menu';
import { SigningIn } from './ui/SigningIn';

interface DepthOfMarketProps {
  readonly symbol: string;
}

interface DepthOfMarketState {
  readonly book: Book | null;
  readonly error: string;
  readonly snapshot: SessionState;
}

export class DepthOfMarket extends Component<DepthOfMarketProps, DepthOfMarketState> {
  private epoch = 0;
  private isSubscribed = false;
  private offBook?: () => void;
  private offSession?: () => void;
  state: DepthOfMarketState = { book: null, error: '', snapshot: session.get() };

  componentDidMount(): void {
    this.offBook = terminal.on('book', (book) => {
      if (book.symbol === this.props.symbol) this.setState({ book, error: '' });
    });
    this.offSession = session.subscribe(() => {
      this.setState({ snapshot: session.get() });
      this.subscribe();
    });
    this.subscribe();
  }

  componentDidUpdate(previous: DepthOfMarketProps): void {
    if (previous.symbol !== this.props.symbol) {
      this.epoch++;
      this.isSubscribed = false;
      void terminal.request('book.unsubscribe', { symbol: previous.symbol }).catch(() => {});
      this.setState({ book: null, error: '' });
      this.subscribe();
    }
  }

  componentWillUnmount(): void {
    this.epoch++;
    // StrictMode remounts this same instance in development; the next mount must subscribe again.
    this.isSubscribed = false;
    this.offBook?.();
    this.offSession?.();
    void terminal.request('book.unsubscribe', { symbol: this.props.symbol }).catch(() => {});
  }

  private subscribe(): void {
    const snapshot = session.get();
    if (!snapshot.status?.isConnected || snapshot.link.state !== 'open') {
      if (this.isSubscribed) { this.epoch++; this.isSubscribed = false; this.setState({ book: null }); }
      return;
    }
    if (this.isSubscribed) return;
    this.isSubscribed = true;
    const epoch = ++this.epoch;
    void terminal.request('book.subscribe', { symbol: this.props.symbol }).then((book) => {
      if (this.epoch === epoch) this.setState((state) => ({ book: state.book ?? book }));
    }).catch((error: Error) => {
      if (this.epoch === epoch) this.setState({ error: error.message, book: null });
    });
  }

  private order(type: OrderTypeKey, price?: number): void {
    openDialog({ kind: 'order', symbol: this.props.symbol, type, ...(price === undefined ? {} : { price }) });
  }

  render() {
    const symbol = this.props.symbol;
    const snapshot = this.state.snapshot;
    const spec = snapshot.symbols[symbol];
    const tick = snapshot.ticks[symbol];
    const signIn = signingIn(snapshot);
    const digits = spec?.digits ?? 5;
    const step = spec?.tickSize || spec?.point || 10 ** -digits;
    const canTrade = snapshot.status?.isTradeAllowed === true && snapshot.link.state === 'open' && canTradeSymbol(symbol);
    const levels = this.state.book?.levels ?? [];
    const hasDepth = levels.length > 0;
    const largest = Math.max(1, ...levels.map((level) => level.volume));
    const prices = hasDepth ? [...new Set(levels.map((level) => level.price))] : tick && tick.bid > 0 && tick.ask > 0 ? [...new Set(Array.from({ length: 10 }, (_, index) => [Number((tick.ask + index * step).toFixed(digits)), Number((tick.bid - index * step).toFixed(digits))]).flat().filter((price) => price > 0))] : [];
    prices.sort((left, right) => right - left);
    const ask = tick?.ask ?? Infinity;
    const bid = tick?.bid ?? 0;
    const spread = tick ? Math.round((tick.ask - tick.bid) / (spec?.point || step)) : null;
    const volumeAt = (price: number) => levels.filter((level) => level.price === price).reduce((sum, level) => sum + level.volume, 0);
    const natural = (price: number): OrderTypeKey => price >= ask ? 'sellLimit' : 'buyLimit';
    const menu = (event: React.MouseEvent, price: number) => openContextMenu(event, [
      { label: `Sell ${price >= bid ? 'Limit' : 'Stop'} at ${formatPrice(price, digits)}`, isDisabled: !canTrade || !tick, action: () => this.order(price >= bid ? 'sellLimit' : 'sellStop', price) },
      { label: `Buy ${price <= ask ? 'Limit' : 'Stop'} at ${formatPrice(price, digits)}`, isDisabled: !canTrade || !tick, action: () => this.order(price <= ask ? 'buyLimit' : 'buyStop', price) },
    ]);
    const row = (price: number) => {
      const volume = volumeAt(price);
      const isAsk = price >= ask;
      return (
        <button key={price} type="button" className={`row tap depth-row is-${isAsk ? 'ask' : 'bid'}`} aria-disabled={!canTrade || !tick || undefined} aria-label={`${isAsk ? 'Sell' : 'Buy'} limit at ${formatPrice(price, digits)}${volume ? `, ${volume} offered` : ''}`} title="Press to prefill a limit order here. Right-click for stop orders." onClick={() => { if (canTrade && tick) this.order(natural(price), price); }} onContextMenu={(event) => menu(event, price)}>
          {volume > 0 && <span className="depth-bar" style={{ width: `${volume / largest * 100}%` }} />}
          <span className="depth-price">{formatPrice(price, digits)}</span>
          <span className="depth-size">{volume > 0 ? volume.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '-'}</span>
        </button>
      );
    };
    return (
      <Panel title={`Depth Of Market: ${symbol}`}>
        <div className="depth-head">
          <h2 className="h2">{symbol} depth</h2>
          <span>{spread === null ? '' : `Spread ${spread}`}</span>
        </div>
        <div className="depth-actions">
          <button type="button" className="tap depth-side is-sell" aria-disabled={!canTrade || undefined} onClick={() => { if (canTrade) this.order('sell'); }}>Sell</button>
          <button type="button" className="tap depth-side is-buy" aria-disabled={!canTrade || undefined} onClick={() => { if (canTrade) this.order('buy'); }}>Buy</button>
        </div>
        <div className="depth-cols" aria-hidden="true"><span>Price</span><span>{hasDepth ? 'Volume' : 'No broker depth'}</span></div>
        {this.state.error && <p className="callout is-warn depth-note">{this.state.error}</p>}
        <div className="scroll depth-list">
          {prices.filter((price) => price >= ask).map(row)}
          {tick && (
            <div className="depth-mid">
              <strong>{formatPrice(tick.bid, digits)}</strong>
              <span>bid</span>
              <span>ask {formatPrice(tick.ask, digits)}</span>
            </div>
          )}
          {prices.filter((price) => price < ask).map(row)}
          {!prices.length && <p className="empty is-centred">{signIn ? <SigningIn signIn={signIn} /> : snapshot.status?.isConnected ? 'Waiting for broker quotes and depth…' : 'Log in to view market depth and quotes.'}</p>}
          {prices.length > 0 && <p className="list-note depth-note">{hasDepth ? 'Broker depth, volume in instrument units.' : 'A quote ladder: the broker sends no depth volumes for this instrument.'}</p>}
        </div>
      </Panel>
    );
  }
}
