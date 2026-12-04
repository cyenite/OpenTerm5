import assert from 'node:assert/strict';
import test from 'node:test';
import type { AccountProfile, TerminalApi } from '../../shared/protocol';

const stored = new Map<string, string>();
const storage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => { stored.set(key, value); },
  removeItem: (key: string) => { stored.delete(key); },
};
const fake = { platform: 'linux', on: () => () => undefined, request: () => Promise.resolve([]), link: async () => ({ url: '', state: 'idle' }) } as unknown as TerminalApi;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
Object.defineProperty(globalThis, 'window', { configurable: true, value: { terminal: fake, automation: fake, journaling: fake, localStorage: storage } });

// The modules read window and localStorage when they load, so they are imported after the fakes.
const loaded = Promise.all([import('./session'), import('./watchlists'), import('./watchlist-model')]);

const profile = (id: string, platform: AccountProfile['platform']): AccountProfile => ({
  id, platform, name: id, label: id, server: '', company: '', webEndpoint: '', tradeMode: 'demo', login: 1, lastUsed: 0, hasPassword: false, isPasswordSaved: false,
});

const names = (list: { entries: readonly { kind: string; name?: string }[] }) => list.entries.filter((entry) => entry.kind === 'symbol').map((entry) => entry.name);

test('forex and crypto accounts keep their own watchlists, and exchanges share the crypto lists', async () => {
  const [{ session }, { watchlists, startWatchlists, addToWatchlist }, { activeWatchlist, defaultFeedSymbols, defaultSymbols }] = await loaded;
  const fx = [...defaultFeedSymbols.fx, ...defaultSymbols.fx];
  const accounts = [profile('mt5|1', 'mt5'), profile('bybit:demo|1', 'bybit'), profile('binance:demo|1', 'binance')];
  startWatchlists();
  assert.deepEqual(names(activeWatchlist(watchlists.get())), fx);
  session.set({ accounts, profileId: 'bybit:demo|1' });
  assert.deepEqual(names(activeWatchlist(watchlists.get())), defaultSymbols.crypto);
  addToWatchlist(['LINKUSDT']);
  session.set({ profileId: 'mt5|1' });
  assert.deepEqual(names(activeWatchlist(watchlists.get())), fx);
  session.set({ profileId: null });
  assert.deepEqual(names(activeWatchlist(watchlists.get())), fx, 'logged out keeps the last lists');
  session.set({ profileId: 'bybit:demo|1' });
  assert.deepEqual(names(activeWatchlist(watchlists.get())), [...defaultSymbols.crypto, 'LINKUSDT']);
  session.set({ profileId: 'binance:demo|1' });
  assert.deepEqual(names(activeWatchlist(watchlists.get())), [...defaultSymbols.crypto, 'LINKUSDT'], 'Binance shows the Bybit lists');
  assert.ok(stored.has('openterm.watchlists.v2') && stored.has('openterm.watchlists.bybit.v1'));
});

test('a Hyperliquid market stays itself next to the broker symbol for the same coin, and is watched without the broker', async () => {
  const [{ session }, { watchlists, addToWatchlist, newWatchlist, resolverFor, rowsOf, watchedSpecs }, { activeWatchlist }] = await loaded;
  const symbols = { BTCUSD: { name: 'BTCUSD' }, ETHUSD: { name: 'ETHUSD' } } as unknown as Parameters<typeof resolverFor>[0];
  session.set({ symbols });
  const resolve = resolverFor(symbols);
  assert.equal(resolve('HYPERLIQUID:BTC'), 'HYPERLIQUID:BTC');
  newWatchlist('Crypto');
  addToWatchlist(['BTCUSD', 'HYPERLIQUID:BTC', 'HYPERLIQUID:BTC', 'HYPERLIQUID:HYPE/USDC']);
  const list = activeWatchlist(watchlists.get());
  assert.deepEqual(rowsOf(list, symbols).map((row) => row.kind === 'symbol' && row.symbol), ['BTCUSD', 'HYPERLIQUID:BTC', 'HYPERLIQUID:HYPE/USDC']);
  assert.deepEqual(watchedSpecs(list, symbols).map((spec) => spec.name), ['BTCUSD']);
  assert.deepEqual(session.get().watchedSymbols, ['BTCUSD', 'HYPERLIQUID:BTC', 'HYPERLIQUID:HYPE/USDC']);
});
