import { isBrokerSymbol, type FeedQuote, type FeedSymbol } from '../../shared/feeds';
import type { SymbolSpec } from '../../shared/protocol';
import { log, session, terminal, type Direction } from './session';
import { Store } from './store';

// Markets and quotes of the data feeds other than the broker. Kept apart from the session's
// symbols and ticks, which the trading panels read: a feed's quote must never make one tradable.
export interface FeedState {
  symbols: Readonly<Record<string, FeedSymbol>>;
  quotes: Readonly<Record<string, FeedQuote>>;
  directions: Readonly<Record<string, Direction>>;
}

export const feedSymbols = new Store<FeedState>({ symbols: {}, quotes: {}, directions: {} });

const QUOTE_BATCH_MS = 16;
const WATCH_RETRY_MS = 30_000;

let loading: Promise<void> | null = null;

export function loadFeedSymbols(): Promise<void> {
  loading ??= terminal.request('feeds.symbols', {})
    .then((symbols) => feedSymbols.set({ symbols: Object.fromEntries(symbols.map((symbol) => [symbol.name, symbol])) }))
    .catch((error: Error) => {
      // A later chart or search tries again.
      loading = null;
      log(error.message, 'Hyperliquid');
    });
  return loading;
}

const merged = new WeakMap<object, WeakMap<object, Record<string, SymbolSpec | FeedSymbol>>>();

// The broker's symbols and the data feeds' markets, for a chart's symbol search. The same pair of
// lists gives the same record, which keeps the search index (cached per record) across renders.
export function chartSymbols(broker: Readonly<Record<string, SymbolSpec>>, feeds: Readonly<Record<string, FeedSymbol>>): Readonly<Record<string, SymbolSpec | FeedSymbol>> {
  const byFeeds = merged.get(broker) ?? new WeakMap<object, Record<string, SymbolSpec | FeedSymbol>>();
  merged.set(broker, byFeeds);
  let found = byFeeds.get(feeds);
  if (!found) {
    found = { ...feeds, ...broker };
    byFeeds.set(feeds, found);
  }
  return found;
}

// The main process sends a watchlist's quotes in a burst every 250 ms; one store update per burst
// keeps a long list from copying the quote record once per market.
function applyQuotes(batch: ReadonlyMap<string, FeedQuote>): void {
  feedSymbols.set((state) => {
    const quotes = { ...state.quotes };
    const directions = { ...state.directions };
    for (const quote of batch.values()) {
      const previous = quotes[quote.symbol];
      if (previous && previous.bid !== quote.bid) directions[quote.symbol] = quote.bid > previous.bid ? 'up' : 'down';
      quotes[quote.symbol] = quote;
    }
    return { quotes, directions };
  });
}

let sentWatch: string | null = null;
let isWatchFailing = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

// Market Watch's data feed markets are quoted without a chart. Only a changed set is sent; a
// failed send (the market list did not load) is tried again later.
function watchFeedQuotes(): void {
  const symbols = session.get().watchedSymbols.filter((name) => !isBrokerSymbol(name));
  const key = symbols.join('\n');
  if (key === sentWatch) return;
  sentWatch = key;
  clearTimeout(retryTimer);
  if (symbols.length) void loadFeedSymbols();
  terminal.request('feeds.watchQuotes', { symbols }).then(() => { isWatchFailing = false; }, (error: Error) => {
    if (!isWatchFailing) log(`Market Watch quotes could not start: ${error.message}`, 'Hyperliquid');
    isWatchFailing = true;
    if (sentWatch !== key) return;
    sentWatch = null;
    retryTimer = setTimeout(watchFeedQuotes, WATCH_RETRY_MS);
  });
}

export function startFeedQuotes(): void {
  let pending = new Map<string, FeedQuote>();
  let batchTimer: ReturnType<typeof setTimeout> | undefined;
  terminal.on('feedQuote', (quote) => {
    pending.set(quote.symbol, quote);
    batchTimer ??= setTimeout(() => {
      const batch = pending;
      pending = new Map();
      batchTimer = undefined;
      applyQuotes(batch);
    }, QUOTE_BATCH_MS);
  });
  session.subscribe(watchFeedQuotes);
  watchFeedQuotes();
}

// Price decimals for a symbol: the broker's, else a data feed's, else five.
export function symbolDigits(symbol: string): number {
  return session.get().symbols[symbol]?.digits ?? feedSymbols.get().symbols[symbol]?.digits ?? 5;
}
