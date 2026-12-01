import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bar, CTraderCredentials, Tick, TradeSnapshot } from '../shared/protocol';
import { ACCOUNT_ID, FakeCTrader, LOGIN, rawTrendbar } from './ctrader-fixtures';
import { CTraderLink, grantedAccounts, type CTraderTokenChange } from './ctrader-link';
import { orderKinds, orderStatuses, payloadTypes, positionStatuses, tradeSides } from './ctrader-messages';

const credentials: CTraderCredentials = {
  platform: 'ctrader', environment: 'demo', accountId: ACCOUNT_ID, clientId: 'client', clientSecret: 'secret',
  accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: Date.now() + 20 * 86_400_000,
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

async function connected(prepare?: (server: FakeCTrader) => void, login: Partial<CTraderCredentials> = {}) {
  const server = new FakeCTrader();
  prepare?.(server);
  const link = new CTraderLink({ openSocket: server.openSocket, resultTimeout: 500 });
  const events: [string, unknown][] = [];
  link.on('event', (event: string, data: unknown) => events.push([event, data]));
  const account = await link.signIn({ ...credentials, ...login });
  return { server, link, account, events };
}

test('sign-in reads the account, its enabled symbols and names the server by broker and environment', async () => {
  const { link, account, server } = await connected();
  assert.deepEqual([account.login, account.server, account.company, account.currency, account.balance, account.leverage, account.tradeMode], [LOGIN, 'IC Markets cTrader Demo', 'IC Markets', 'USD', 10_000, 500, 'demo']);
  assert.equal(account.utcOffsetSeconds, 0, 'bars are UTC, so the clock reader sees a UTC+0 broker');
  assert.equal(account.isHedging, true);
  assert.equal(server.socket.url, 'wss://demo.ctraderapi.com:5035');
  const symbols = await link.request('symbols.list', {});
  assert.deepEqual(symbols.map((spec) => spec.name), ['EURUSD', 'USDJPY']);
  const status = await link.request('terminal.status', {});
  assert.deepEqual([status.mode, status.isConnected, status.isTradeAllowed], ['ctrader', true, true]);
  link.disconnect();
});

test('tokens close to expiry are refreshed first and handed out at once', async () => {
  const changes: CTraderTokenChange[] = [];
  const server = new FakeCTrader();
  const link = new CTraderLink({ openSocket: server.openSocket });
  link.on('tokens', (change: CTraderTokenChange) => changes.push(change));
  await link.signIn({ ...credentials, expiresAt: Date.now() + 86_400_000 });
  assert.equal(changes.length, 1);
  assert.deepEqual([changes[0].previous.refreshToken, changes[0].next.refreshToken, changes[0].next.accessToken], ['refresh-1', 'refresh-2', 'access-2']);
  assert.equal(server.requests(payloadTypes.accountAuthReq)[0].accessToken, 'access-2');
  assert.equal(link.session?.refreshToken, 'refresh-2');
  link.disconnect();
});

test('a refused access token is refreshed and the account authorised again', async () => {
  const changes: CTraderTokenChange[] = [];
  const server = new FakeCTrader();
  server.accessTokens = new Set();
  const link = new CTraderLink({ openSocket: server.openSocket });
  link.on('tokens', (change: CTraderTokenChange) => changes.push(change));
  await link.signIn(credentials);
  assert.deepEqual(server.requests(payloadTypes.accountAuthReq).map((payload) => payload.accessToken), ['access-1', 'access-2']);
  assert.equal(changes.length, 1);
  link.disconnect();
});

test('a refused application reads as what to fix', async () => {
  const server = new FakeCTrader();
  server.handlers.set(payloadTypes.applicationAuthReq, () => ({ type: payloadTypes.oaErrorRes, payload: { errorCode: 'CH_CLIENT_AUTH_FAILURE' } }));
  const link = new CTraderLink({ openSocket: server.openSocket });
  await assert.rejects(link.signIn(credentials), /client id and secret/);
  assert.equal(link.loggedIn, false);
});

test('bars before a time are paged back in windows cTrader accepts, oldest first', async () => {
  const { link, server } = await connected((fake) => { fake.maxSpanMs = 9 * 86_400_000; });
  const to = Date.UTC(2026, 10, 25) / 1000;
  const bars = await link.request('rates.get', { symbol: 'EURUSD', timeframe: 'M5', count: 5000, to });
  assert.equal(bars.length, 5000);
  assert.ok(bars.every((bar, index) => bar.time < to && (index === 0 || bar.time > bars[index - 1].time)));
  assert.equal(bars.at(-1)!.time, to - 300);
  assert.deepEqual([bars[0].open, bars[0].high, bars[0].low, bars[0].close], [1.1, 1.1002, 1.0999, 1.1001]);
  const windows = server.requests(payloadTypes.getTrendbarsReq);
  assert.ok(windows.some((payload) => (payload.toTimestamp as number) - (payload.fromTimestamp as number) > 9 * 86_400_000), 'a too-long window was tried and refused');
  const accepted = windows.filter((payload) => (payload.toTimestamp as number) - (payload.fromTimestamp as number) <= 9 * 86_400_000).length;
  const before = windows.length;
  await link.request('rates.get', { symbol: 'EURUSD', timeframe: 'M5', count: 100, to });
  assert.equal(server.requests(payloadTypes.getTrendbarsReq).length - before, 1, 'the accepted window length is remembered');
  assert.ok(accepted >= 2);
  link.disconnect();
});

test('a short answer means the start of the symbol\'s history was reached', async () => {
  const { link, server } = await connected((fake) => { fake.historyStart = Date.UTC(2026, 10, 2) / 1000; });
  const to = Date.UTC(2026, 10, 4) / 1000;
  const bars = await link.request('rates.get', { symbol: 'EURUSD', timeframe: 'M5', count: 5000, to });
  assert.equal(bars.length, 576, 'two weekdays of five-minute bars');
  assert.equal(bars[0].time, Date.UTC(2026, 10, 2) / 1000);
  assert.ok(server.requests(payloadTypes.getTrendbarsReq).length < 10);
  link.disconnect();
});

test('the latest single bar is the newest one, not the window\'s first', async () => {
  const { link, server } = await connected();
  const [bar] = await link.request('rates.get', { symbol: 'EURUSD', timeframe: 'M5', count: 1 });
  assert.equal(bar.time, server.historyEnd);
  assert.equal(server.requests(payloadTypes.getTrendbarsReq)[0].count, 2);
  link.disconnect();
});

test('periods cTrader lacks are built from one it has', async () => {
  const { link, server } = await connected();
  const to = Date.UTC(2026, 10, 25) / 1000;
  const bars = await link.request('rates.get', { symbol: 'EURUSD', timeframe: 'H2', count: 3, to });
  assert.deepEqual(bars.map((bar) => bar.time), [to - 3 * 7200, to - 2 * 7200, to - 7200]);
  assert.equal(server.requests(payloadTypes.getTrendbarsReq)[0].period, 9);
  link.disconnect();
});

test('spots become ticks, and live trendbars close at the latest bid', async () => {
  const { link, server, events } = await connected();
  await link.request('rates.subscribe', { symbol: 'EURUSD', timeframe: 'M5' });
  await settle();
  assert.ok(server.spotIds.has(1) && server.liveBars.has('1:5'), 'spots are subscribed before the live trendbars');
  const time = Date.UTC(2026, 10, 30, 9, 5) / 1000;
  const live = rawTrendbar(time, 1.1, 1.1003, 1.0998, 1.1, 5);
  server.socket.push(payloadTypes.spotEvent, { ctidTraderAccountId: ACCOUNT_ID, symbolId: 1, bid: 110_010, ask: 110_012, timestamp: time * 1000, trendbar: [{ ...live, deltaClose: undefined }] });
  await settle();
  const tick = events.find(([event]) => event === 'tick')![1] as Tick;
  assert.deepEqual([tick.symbol, tick.bid, tick.ask, tick.time], ['EURUSD', 1.1001, 1.10012, time * 1000]);
  const { bar } = events.find(([event]) => event === 'bar')![1] as { bar: Bar };
  assert.deepEqual([bar.time, bar.open, bar.high, bar.low, bar.close], [time, 1.1, 1.1003, 1.0998, 1.1001]);
  server.socket.push(payloadTypes.spotEvent, { ctidTraderAccountId: ACCOUNT_ID, symbolId: 1, ask: 110_015 });
  await settle();
  const latest = events.filter(([event]) => event === 'tick').at(-1)![1] as Tick;
  assert.deepEqual([latest.bid, latest.ask], [1.1001, 1.10015], 'a spot with one side keeps the other');
  await link.request('rates.unsubscribe', { symbol: 'EURUSD', timeframe: 'M5' });
  await settle();
  assert.equal(server.liveBars.size, 0);
  link.disconnect();
});

async function quoted(prepare?: (server: FakeCTrader) => void) {
  const context = await connected(prepare);
  await link(context).request('ticks.subscribe', { symbols: ['EURUSD'] });
  await settle();
  context.server.socket.push(payloadTypes.spotEvent, { ctidTraderAccountId: ACCOUNT_ID, symbolId: 1, bid: 110_010, ask: 110_012 });
  await settle();
  return context;
}

const link = (context: { link: CTraderLink }) => context.link;

test('a market order sends its stops as distances, waits for the fill and sets the stops exactly', async () => {
  const context = await quoted();
  const result = await context.link.request('order.send', { action: 'deal', type: 'buy', symbol: 'EURUSD', volume: 0.1, sl: 1.0951, tp: 1.1101 });
  const [order] = context.server.requests(payloadTypes.newOrderReq);
  assert.deepEqual([order.orderType, order.tradeSide, order.volume, order.relativeStopLoss, order.relativeTakeProfit], [orderKinds.market, tradeSides.buy, 1_000_000, 502, 998]);
  assert.deepEqual([result.retcode, result.isSuccess, result.price, result.volume], [10009, true, 1.10012, 0.1]);
  assert.ok(result.position && result.deal && result.order);
  const snapshot = await context.link.request('trade.snapshot', {});
  assert.equal(snapshot.positions.length, 1);
  assert.deepEqual([snapshot.positions[0].side, snapshot.positions[0].volume, snapshot.positions[0].priceOpen], ['buy', 0.1, 1.10012]);
  assert.equal(context.server.requests(payloadTypes.amendPositionStopsReq).length, 0, 'the distances landed on the asked levels');
  context.link.disconnect();
});

test('stops on the wrong side are refused before anything is sent', async () => {
  const context = await quoted();
  const result = await context.link.request('order.send', { action: 'deal', type: 'sell', symbol: 'EURUSD', volume: 0.1, sl: 1.09 });
  assert.deepEqual([result.isSuccess, result.retcode], [false, 10016]);
  assert.equal(context.server.requests(payloadTypes.newOrderReq).length, 0);
  context.link.disconnect();
});

test('closing a position reports the closing fill and the new balance', async () => {
  const context = await quoted((server) => {
    server.positions = [{ positionId: 55, tradeData: { symbolId: 1, volume: 2_000_000, tradeSide: tradeSides.buy, openTimestamp: 1 }, positionStatus: positionStatuses.open, swap: 0, price: 1.098, moneyDigits: 2, usedMargin: 4_400 }];
  });
  const before = await context.link.request('trade.snapshot', {});
  assert.equal(before.positions[0].ticket, 55);
  assert.equal(before.positions[0].profit, 42, '(1.1001 - 1.098) * 20,000 units in USD');
  assert.equal(before.account!.margin, 44);
  const result = await context.link.request('order.send', { action: 'deal', type: 'sell', symbol: 'EURUSD', position: 55, volume: 0.1 });
  assert.deepEqual([result.retcode, result.price, result.volume], [10009, 1.1005, 0.1]);
  assert.deepEqual(context.server.requests(payloadTypes.closePositionReq)[0], { ctidTraderAccountId: ACCOUNT_ID, positionId: 55, volume: 1_000_000 });
  const after = await context.link.request('trade.snapshot', {});
  assert.deepEqual([after.positions[0].volume, after.account!.balance], [0.1, 10_003.3]);
  context.link.disconnect();
});

test('pending orders are placed with absolute prices and listed', async () => {
  const context = await quoted();
  const result = await context.link.request('order.send', { action: 'pending', type: 'buyLimit', symbol: 'EURUSD', volume: 0.02, price: 1.09001, sl: 1.085, tp: 1.1, expiration: 1_900_000_000 });
  assert.deepEqual([result.retcode, result.isSuccess], [10008, true]);
  const [order] = context.server.requests(payloadTypes.newOrderReq);
  assert.deepEqual([order.orderType, order.limitPrice, order.stopLoss, order.takeProfit, order.timeInForce, order.expirationTimestamp], [orderKinds.limit, 1.09001, 1.085, 1.1, 1, 1_900_000_000_000]);
  await settle();
  const snapshot: TradeSnapshot = await context.link.request('trade.snapshot', {});
  assert.deepEqual(snapshot.orders.map((item) => [item.type, item.priceOpen, item.volume]), [['buyLimit', 1.09001, 0.02]]);
  context.link.disconnect();
});

test('history lists deals and finished orders, without the protection orders that hold a position\'s stops', async () => {
  const tradeData = { symbolId: 1, volume: 100_000, tradeSide: tradeSides.buy, openTimestamp: Date.now() - 60_000 };
  const { link } = await connected((server) => {
    server.deals = [{ dealId: 1, orderId: 10, positionId: 7, volume: 100_000, filledVolume: 100_000, symbolId: 1, createTimestamp: Date.now() - 60_000, executionTimestamp: Date.now() - 60_000, executionPrice: 1.08919, tradeSide: tradeSides.buy, dealStatus: 2, commission: -3, moneyDigits: 2 }];
    server.historyOrders = [
      { orderId: 10, tradeData, orderType: orderKinds.market, orderStatus: orderStatuses.filled, positionId: 7, utcLastUpdateTimestamp: Date.now() - 60_000 },
      { orderId: 11, tradeData: { ...tradeData, tradeSide: tradeSides.sell }, orderType: orderKinds.protection, orderStatus: orderStatuses.cancelled, positionId: 7, stopLoss: 1.089, takeProfit: 1.09 },
    ];
  });
  const now = Math.floor(Date.now() / 1000);
  const history = await link.request('history.get', { from: now - 3600, to: now });
  assert.deepEqual(history.deals.map((deal) => [deal.type, deal.volume, deal.price, deal.commission]), [['buy', 0.01, 1.08919, -0.03]]);
  assert.deepEqual(history.orders.map((order) => order.ticket), [10]);
  link.disconnect();
});

test('a view-only grant reads everything and refuses orders', async () => {
  const context = await quoted((server) => { server.permissionScope = 0; });
  assert.equal(context.account.isTradeAllowed, false);
  const result = await context.link.request('order.send', { action: 'deal', type: 'buy', symbol: 'EURUSD', volume: 0.1 });
  assert.deepEqual([result.isSuccess, result.retcode], [false, 10017]);
  context.link.disconnect();
});

test('a dropped connection is reopened, authorised and resubscribed', async () => {
  const context = await quoted();
  const first = context.server.socket;
  first.close();
  await new Promise((resolve) => setTimeout(resolve, 1_300));
  assert.notEqual(context.server.socket, first);
  assert.equal(context.server.requests(payloadTypes.accountAuthReq).length, 2);
  assert.equal(context.server.requests(payloadTypes.reconcileReq).length, 2);
  assert.equal(context.link.state.state, 'open');
  assert.equal(context.server.requests(payloadTypes.subscribeSpotsReq).length, 2);
  context.link.disconnect();
});

test('the accounts of a grant are listed with their environment', async () => {
  const server = new FakeCTrader();
  const listing = await grantedAccounts({ clientId: 'client', clientSecret: 'secret' }, 'access-1', server.openSocket);
  assert.deepEqual(listing, {
    isTradingAllowed: true,
    accounts: [
      { login: LOGIN, broker: 'IC Markets', accountId: ACCOUNT_ID, environment: 'demo' },
      { login: 777, broker: 'IC Markets', accountId: 9_002, environment: 'live' },
    ],
  });
});
