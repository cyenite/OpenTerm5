import { feedSymbols } from '../../lib/feed-symbols';
import { formatPrice } from '../../lib/format';
import { session } from '../../lib/session';
import { useStore } from '../../lib/store';
import { activeChart, workspace } from '../../lib/workspace';
import { isBrokerSymbol } from '../../../shared/feeds';
import { SymbolButton } from '../Toolbar';

// The instrument in front and its price, large, above the chart. Without a signed-in account the
// last price the app had stays, marked as not live.
export function TradeHeader() {
  const symbol = useStore(workspace, (state) => activeChart(state)?.symbol);
  const spec = useStore(session, (state) => symbol ? state.symbols[symbol] : undefined);
  const tick = useStore(session, (state) => symbol ? state.ticks[symbol] : undefined);
  const direction = useStore(session, (state) => symbol ? state.directions[symbol] : undefined);
  const feedQuote = useStore(feedSymbols, (state) => symbol ? state.quotes[symbol] : undefined);
  const isLive = useStore(session, (state) => !!state.account);
  const isFeed = symbol !== undefined && !isBrokerSymbol(symbol);
  const feedDigits = useStore(feedSymbols, (state) => symbol ? state.symbols[symbol]?.digits : undefined);
  const digits = spec?.digits ?? feedDigits ?? 5;
  const bid = tick?.bid || feedQuote?.bid || 0;
  const ask = tick?.ask || feedQuote?.ask || 0;
  // With no price the row keeps its height (a zero-width space) and says so in small type: a
  // dash at this size reads as a stray bar.
  const text = bid ? formatPrice(bid, digits) : '\u200b';
  // The last two digits are the ones that move; they are set smaller, as price tickers do.
  const main = bid && digits >= 2 ? text.slice(0, -2) : text;
  const tail = bid && digits >= 2 ? text.slice(-2) : '';
  const spread = bid && ask && spec ? (ask - bid) * 10 ** digits : null;
  return (
    <header className="trade-header">
      <SymbolButton isLarge />
      <div className="trade-price" aria-live="off">
        <span className={`trade-price-value${direction === 'up' ? ' is-up' : direction === 'down' ? ' is-down' : ''}`}>{main}<span>{tail}</span></span>
        {!bid && <span className="trade-price-note">No price yet</span>}
        {spread !== null && <span className="trade-price-note">Spread {spread.toFixed(0)} points</span>}
        {bid > 0 && !isLive && !isFeed && <span className="tag is-warn">Last known · not live</span>}
        {isFeed && <span className="tag">Data only</span>}
      </div>
    </header>
  );
}

// The top bar's short form: the live price beside the instrument.
export function TopBarPrice() {
  const symbol = useStore(workspace, (state) => activeChart(state)?.symbol);
  const brokerDigits = useStore(session, (state) => symbol ? state.symbols[symbol]?.digits : undefined);
  const feedDigits = useStore(feedSymbols, (state) => symbol ? state.symbols[symbol]?.digits : undefined);
  const digits = brokerDigits ?? feedDigits ?? 5;
  const tick = useStore(session, (state) => symbol ? state.ticks[symbol] : undefined);
  const direction = useStore(session, (state) => symbol ? state.directions[symbol] : undefined);
  const feedQuote = useStore(feedSymbols, (state) => symbol ? state.quotes[symbol] : undefined);
  const bid = tick?.bid || feedQuote?.bid || 0;
  if (!bid) return null;
  return <span className={`topbar-price${direction === 'up' ? ' is-profit' : direction === 'down' ? ' is-loss' : ''}`}>{formatPrice(bid, digits)}</span>;
}
