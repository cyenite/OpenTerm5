import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import {
  ctraderEnvironment, ctraderEnvironments, orderType, type Account, type CTraderAccountChoice, type CTraderGrant, type Bar, type CheckResult, type CTraderCredentials, type Deal, type History, type LinkState, type Order, type Position,
  type SymbolSpec, type TerminalEvent, type TerminalEvents, type TerminalMethod, type TerminalMethods, type TerminalStatus, type Tick, type Timeframe,
  type TradeRequest, type TradeResult, type TradeSnapshot,
} from '../shared/protocol';
import { conversionCandidates, conversionRate, floatingProfit, type Conversion, type Valuation } from '../shared/valuation';
import { aggregateBars, type KlinePlan } from './exchange-common';
import {
  accessRights, executionTypes, orderKinds, orderStatuses, payloadTypes, permissionScopes, positionStatuses, timesInForce, tradeSides,
  type Frame, type PayloadType, type RawAsset, type RawCashFlow, type RawCategory, type RawDeal, type RawExecution, type RawLightSymbol, type RawOrder,
  type RawPosition, type RawSpot, type RawSymbol, type RawTrader, type RawTraderAccount, type RawTrendbar,
} from './ctrader-messages';
import {
  accountOf, cashFlowOf, dealOf, intervalOf, isExecuted, lotsOf, moneyOf, orderOf, periodOf, positionOf, priceOf, retcodeOf, symbolInfo, trendbarBar, trendbarPlan,
  volumeOf, PRICE_SCALE, type AccountIdentity, type SymbolInfo,
} from './ctrader-models';
import { CTraderConnection, CTraderError, type OpenCTraderSocket } from './ctrader-transport';
import type { CTraderApp } from './ctrader-auth';
import type { SessionCredentials, TradeGate } from './session-pool';

// Several charts can show the same symbol and timeframe; the feed lasts until the last one leaves.
interface ChartFeed {
  viewers: number;
  isSeeded: boolean;
  readonly plan: KlinePlan;
  readonly symbol: string;
  readonly sources: Map<number, Bar>;
  readonly timeframe: Timeframe;
}

interface Waiter {
  readonly timer: NodeJS.Timeout;
  readonly reject: (error: Error) => void;
  readonly resolve: (execution: RawExecution) => void;
}

export interface CTraderTokenChange {
  readonly next: CTraderCredentials;
  readonly previous: CTraderCredentials;
}

export interface CTraderLinkOptions {
  readonly now?: () => number;
  readonly openSocket?: OpenCTraderSocket;
  readonly resultTimeout?: number;
}

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const MIN_SPAN = WEEK;
const MAX_BARS = 5000;
const SYMBOL_CHUNK = 100;
const MAX_OUTCOMES = 200;
const MAX_BACKOFF = 30_000;
const HISTORY_DAYS = 730;
const TICK_WAIT = 5_000;
const RESULT_TIMEOUT = 15_000;
const REFRESH_MARGIN = WEEK;
const TRADER_REFRESH_DELAY = 500;
const TRADE_PUBLISH_DELAY = 250;
const MAX_TRENDBAR_REQUESTS = 400;
// A stretch this long without a single bar is where the symbol's history starts.
const EMPTY_HISTORY_MS = 30 * DAY;
// cTrader refuses longer trendbar windows with INCORRECT_BOUNDARIES; each period starts at this
// and halves on refusal, remembering what worked.
const FIRST_SPAN = 400 * DAY;

const tokenErrors = new Set(['CH_ACCESS_TOKEN_INVALID', 'OA_AUTH_TOKEN_EXPIRED', 'ACCOUNT_NOT_AUTHORIZED']);
const finalExecutions = new Set<number>([executionTypes.orderFilled, executionTypes.orderRejected, executionTypes.orderCancelled, executionTypes.orderExpired]);
const pendingKinds = new Set<number>([orderKinds.limit, orderKinds.stop, orderKinds.stopLimit]);
const filled = [executionTypes.orderFilled];
// Changing stops replaces, creates or (when both are cleared) cancels the protection order.
const amended = [executionTypes.orderReplaced, executionTypes.orderAccepted, executionTypes.orderCancelled];

const failed = (comment: string, retcode = 10006): TradeResult => ({ retcode, isSuccess: false, comment });

const unknownOutcome = () => new Error('Order outcome is unknown. Check cTrader positions and orders before sending it again.');

// What the user can act on, for refusals that otherwise read as protocol codes.
const explanations: Record<string, string> = {
  CH_CLIENT_AUTH_FAILURE: 'cTrader refused the application: check its client id and secret, and that Spotware has activated it on openapi.ctrader.com',
  CH_OA_CLIENT_NOT_FOUND: 'cTrader does not know this client id; copy it again from openapi.ctrader.com',
  CH_ACCESS_TOKEN_INVALID: 'The cTrader sign-in is no longer valid; sign in with cTrader ID again',
  OA_AUTH_TOKEN_EXPIRED: 'The cTrader sign-in expired; sign in with cTrader ID again',
  CH_CTID_TRADER_ACCOUNT_NOT_FOUND: 'cTrader cannot find this trading account; grant OpenTerm5 access to it again in cTrader ID',
  RET_ACCOUNT_DISABLED: 'This cTrader account is disabled',
  CONNECTIONS_LIMIT_EXCEEDED: 'This Open API application has too many connections open; close other apps using it and try again',
  SERVER_IS_UNDER_MAINTENANCE: 'cTrader is under maintenance; try again later',
};

const describe = (error: unknown): Error => error instanceof CTraderError && explanations[error.code] ? new CTraderError(error.code, explanations[error.code]) : error as Error;

const isPermanent = (error: unknown) => error instanceof CTraderError && (tokenErrors.has(error.code) || error.code in explanations && error.code !== 'SERVER_IS_UNDER_MAINTENANCE' && error.code !== 'CONNECTIONS_LIMIT_EXCEEDED');

// One cTrader trading account over the Open API. The connection pushes spots, live trendbars and
// executions; positions, orders and the balance are read once at sign-in and after each reconnect.
// Bar times stay in UTC, as cTrader serves them, and the account reports a UTC offset of 0.
export class CTraderLink extends EventEmitter {
  state: LinkState = { url: '', state: 'idle' };
  private epoch = 0;
  private isLoggedIn = false;
  private trader?: RawTrader;
  private retryTimer?: NodeJS.Timeout;
  private traderTimer?: NodeJS.Timeout;
  private tradeGate?: TradeGate;
  private identity?: AccountIdentity;
  private connection?: CTraderConnection;
  private credentials?: CTraderCredentials;
  private publishTimer?: NodeJS.Timeout;
  private subscriptions = Promise.resolve();
  private readonly ticks = new Map<string, Tick>();
  private readonly infos = new Map<number, SymbolInfo>();
  private readonly names = new Map<string, number>();
  private readonly spans = new Map<number, number>();
  private readonly charts = new Map<string, ChartFeed>();
  private readonly orders = new Map<number, RawOrder>();
  private readonly pinned = new Set<string>();
  private readonly watched = new Set<string>();
  private readonly spotIds = new Set<number>();
  private readonly waiters = new Map<number, Waiter>();
  private readonly outcomes = new Map<number, RawExecution>();
  private readonly liveBars = new Set<string>();
  private readonly positions = new Map<number, RawPosition>();
  private readonly converters = new Set<string>();
  private readonly pairs = new Map<string, string>();
  private readonly tickWaiters = new Map<string, Set<(tick: Tick) => void>>();

  constructor(private readonly options: CTraderLinkOptions = {}) { super(); }

  get loggedIn(): boolean { return this.isLoggedIn; }

  // The tokens in use, which a refresh during sign-in may have replaced. Main process only.
  get session(): CTraderCredentials | undefined { return this.credentials; }

  setTradeGate(gate: TradeGate | undefined): void { this.tradeGate = gate; }

  // Spots and executions are pushed, so there is nothing to poll.
  setPollInterval(): void {}

  async signIn(credentials: SessionCredentials): Promise<Account> {
    if (credentials.platform !== 'ctrader') throw new Error('This session signs in to cTrader accounts only');
    const environment = ctraderEnvironment(credentials.environment);
    if (!environment) throw new Error('Unknown cTrader environment');
    this.disconnect();
    const epoch = ++this.epoch;
    this.credentials = credentials;
    this.publishState({ url: environment.url, state: 'connecting', error: undefined });
    try {
      await this.connect(epoch);
      await this.loadAccount(epoch);
      this.isLoggedIn = true;
      this.publishState({ state: 'open' });
      this.resubscribe();
      this.publish('symbols', this.symbolList());
      this.publish('trade', this.snapshot());
      return this.account()!;
    } catch (error) {
      if (epoch === this.epoch) {
        this.disconnect();
        this.publishState({ state: 'closed', error: (error as Error).message });
      }
      throw error;
    }
  }

  disconnect(): void {
    this.epoch++;
    this.isLoggedIn = false;
    clearTimeout(this.retryTimer);
    clearTimeout(this.traderTimer);
    clearTimeout(this.publishTimer);
    this.publishTimer = undefined;
    const connection = this.connection;
    this.connection = undefined;
    connection?.removeAllListeners();
    connection?.close();
    for (const waiter of this.waiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(unknownOutcome());
    }
    this.waiters.clear();
    this.trader = undefined;
    this.identity = undefined;
    for (const store of [this.ticks, this.infos, this.names, this.pairs, this.charts, this.orders, this.outcomes, this.positions, this.tickWaiters]) store.clear();
    for (const store of [this.pinned, this.watched, this.spotIds, this.liveBars, this.converters]) store.clear();
    if (this.state.state !== 'idle' && this.state.state !== 'closed') this.publishState({ state: 'closed' });
  }

  async request<M extends TerminalMethod>(method: M, params: TerminalMethods[M][0]): Promise<TerminalMethods[M][1]> {
    if (method === 'order.send') {
      const refused = this.tradeGate?.(params as TradeRequest);
      if (refused) throw new Error(refused);
    }
    return await this.route(method, params as Record<string, any>) as TerminalMethods[M][1];
  }

  private async route(method: TerminalMethod, values: Record<string, any>): Promise<unknown> {
    switch (method) {
      case 'terminal.status': return this.status();
      case 'account.info': return this.account();
      case 'account.login': throw new Error('cTrader accounts sign in with cTrader ID.');
      case 'symbols.list': return this.symbolList();
      case 'symbols.info': return this.info(values.symbol).spec;
      case 'symbols.select': return true;
      case 'ticks.subscribe': {
        this.watched.clear();
        for (const symbol of values.symbols as string[]) if (this.names.has(symbol)) this.watched.add(symbol);
        this.resubscribe();
        return (values.symbols as string[]).map((symbol) => this.ticks.get(symbol) ?? null);
      }
      case 'symbols.quote': return this.quote(values.symbol);
      case 'symbols.valuation': return this.valuation(values.symbol);
      case 'rates.get': return this.rates(values.symbol, values.timeframe, values.count, values.to);
      case 'rates.subscribe': return this.watchChart(values.symbol, values.timeframe);
      case 'rates.unsubscribe': {
        const key = `${values.symbol}:${values.timeframe}`;
        const feed = this.charts.get(key);
        if (feed && feed.viewers > 1) feed.viewers--;
        else {
          this.charts.delete(key);
          this.resubscribe();
        }
        return true;
      }
      case 'book.subscribe': return { symbol: values.symbol, levels: [], isAvailable: false };
      case 'book.unsubscribe': return true;
      case 'trade.snapshot': return this.snapshot();
      case 'history.get': return this.history(values.from, values.to);
      case 'order.check': return this.check(values as TradeRequest);
      case 'order.send': return this.send(values as TradeRequest);
      default: throw new Error(`${method} is not available on cTrader accounts`);
    }
  }

  private publish<E extends TerminalEvent>(event: E, data: TerminalEvents[E]): void { this.emit('event', event, data); }

  private publishState(patch: Partial<LinkState>): void {
    this.state = { ...this.state, ...patch };
    this.publish('link', this.state);
    this.publish('status', this.status());
  }

  private journal(message: string): void { this.publish('journal', { source: 'cTrader', time: Date.now(), message }); }

  private now(): number { return this.options.now?.() ?? Date.now(); }

  private guard(epoch: number): void {
    if (epoch !== this.epoch) throw new Error('The cTrader connection changed before sign-in finished');
  }

  private api(): CTraderConnection {
    if (!this.connection || this.connection.closed) throw new Error('cTrader is not connected');
    return this.connection;
  }

  private get accountId(): number { return this.credentials!.accountId; }

  // Every account request names the account; the connection authorises one.
  private call(payloadType: PayloadType, payload: Record<string, unknown> = {}, timeout?: number): Promise<Frame> {
    return this.api().request(payloadType, { ctidTraderAccountId: this.accountId, ...payload }, timeout ? { timeout } : {});
  }

  private info(symbol: string): SymbolInfo {
    const id = this.names.get(symbol);
    const info = id === undefined ? undefined : this.infos.get(id);
    if (!info) throw new Error(`${symbol} is not a symbol of this cTrader account`);
    return info;
  }

  private status(): TerminalStatus {
    const isTradeAllowed = this.isLoggedIn && !!this.identity?.isTradeAllowed;
    return {
      mode: 'ctrader', name: 'OpenTerm5', company: this.identity?.broker ?? 'cTrader', isConnected: this.isLoggedIn, isTradeAllowed,
      connectionState: this.isLoggedIn ? (this.state.state === 'open' ? 'connected' : 'reconnecting') : this.state.state === 'connecting' ? 'authenticating' : 'disconnected',
      capabilities: { history: true, trading: isTradeAllowed, depth: false },
    };
  }

  // Opens the proxy for the account's environment and authorises the app, then the account,
  // refreshing the tokens first when they are about to expire or were refused.
  private async connect(epoch: number): Promise<void> {
    const credentials = this.credentials!;
    const environment = ctraderEnvironment(credentials.environment)!;
    const connection = await CTraderConnection.open(environment.url, this.options.openSocket);
    if (epoch !== this.epoch) {
      connection.close();
      this.guard(epoch);
    }
    this.connection = connection;
    connection.on('journal', (message: string) => { if (this.connection === connection) this.journal(message); });
    connection.on('frame', (frame: Frame) => { if (this.connection === connection) this.onFrame(frame); });
    connection.on('closed', (reason: string) => { if (this.connection === connection) this.onClosed(epoch, reason); });
    try {
      await connection.request(payloadTypes.applicationAuthReq, { clientId: credentials.clientId, clientSecret: credentials.clientSecret });
      if (this.credentials!.expiresAt - this.now() < REFRESH_MARGIN) await this.refresh(connection);
      try {
        await connection.request(payloadTypes.accountAuthReq, { ctidTraderAccountId: credentials.accountId, accessToken: this.credentials!.accessToken });
      } catch (error) {
        if (!(error instanceof CTraderError) || !tokenErrors.has(error.code)) throw error;
        await this.refresh(connection);
        await connection.request(payloadTypes.accountAuthReq, { ctidTraderAccountId: credentials.accountId, accessToken: this.credentials!.accessToken });
      }
      this.guard(epoch);
    } catch (error) {
      if (this.connection === connection) this.connection = undefined;
      connection.removeAllListeners();
      connection.close();
      throw describe(error);
    }
  }

  // A refresh invalidates the previous tokens, so the new ones go to whoever stores them at once.
  private async refresh(connection: CTraderConnection): Promise<void> {
    const previous = this.credentials!;
    const reply = await connection.request(payloadTypes.refreshTokenReq, { refreshToken: previous.refreshToken });
    const { accessToken, refreshToken, expiresIn } = reply.payload as { accessToken: string; refreshToken: string; expiresIn: number };
    const next: CTraderCredentials = { ...previous, accessToken, refreshToken, expiresAt: this.now() + expiresIn * 1000 };
    this.credentials = next;
    this.emit('tokens', { previous, next } satisfies CTraderTokenChange);
  }

  private async loadAccount(epoch: number): Promise<void> {
    const credentials = this.credentials!;
    const [trader, assets, categories, symbols, reconcile, grant] = await Promise.all([
      this.call(payloadTypes.traderReq),
      this.call(payloadTypes.assetListReq),
      this.call(payloadTypes.symbolCategoryReq),
      this.call(payloadTypes.symbolsListReq),
      this.call(payloadTypes.reconcileReq),
      this.api().request(payloadTypes.accountListReq, { accessToken: credentials.accessToken }),
    ]);
    this.guard(epoch);
    this.trader = trader.payload.trader as RawTrader;
    const assetMap = new Map((assets.payload.asset as RawAsset[]).map((asset) => [asset.assetId, asset]));
    const categoryNames = new Map((categories.payload.symbolCategory as RawCategory[]).map((category) => [category.id, category.name]));
    const lights = (symbols.payload.symbol as RawLightSymbol[]).filter((light) => light.enabled !== false && light.symbolName);
    const details = new Map<number, RawSymbol>();
    for (let index = 0; index < lights.length; index += SYMBOL_CHUNK) {
      const ids = lights.slice(index, index + SYMBOL_CHUNK).map((light) => light.symbolId);
      const reply = await this.call(payloadTypes.symbolByIdReq, { symbolId: ids });
      for (const detail of reply.payload.symbol as RawSymbol[]) details.set(detail.symbolId, detail);
      this.guard(epoch);
    }
    for (const light of lights) {
      const detail = details.get(light.symbolId);
      if (!detail) continue;
      const info = symbolInfo(light, detail, assetMap, categoryNames.get(light.symbolCategoryId ?? -1) ?? '');
      if (this.names.has(info.name)) continue;
      this.infos.set(info.id, info);
      this.names.set(info.name, info.id);
    }
    this.indexPairs();
    const environment = ctraderEnvironment(credentials.environment)!;
    const entry = (grant.payload.ctidTraderAccount as RawTraderAccount[]).find((item) => item.ctidTraderAccountId === credentials.accountId);
    const broker = entry?.brokerTitleShort || this.trader.brokerName || 'cTrader';
    const isTradeScope = grant.payload.permissionScope === permissionScopes.trade;
    const isTradeAllowed = isTradeScope && (this.trader.accessRights ?? accessRights.full) === accessRights.full;
    this.identity = {
      login: this.trader.traderLogin ?? entry?.traderLogin ?? credentials.accountId,
      server: `${broker} cTrader ${environment.label}`,
      broker,
      currency: assetMap.get(this.trader.depositAssetId)?.name ?? 'USD',
      tradeMode: environment.tradeMode,
      isTradeAllowed,
    };
    if (!isTradeScope) this.journal('OpenTerm5 was granted view-only access to this account. Sign in with cTrader ID again and allow trading to place orders.');
    this.storeReconcile(reconcile.payload.position as RawPosition[], reconcile.payload.order as RawOrder[]);
  }

  private storeReconcile(positions: readonly RawPosition[], orders: readonly RawOrder[]): void {
    this.positions.clear();
    this.orders.clear();
    for (const raw of positions) this.storePosition(raw);
    for (const raw of orders) this.storeOrder(raw);
  }

  private storePosition(raw: RawPosition): void {
    if (raw.positionStatus === positionStatuses.open) this.positions.set(raw.positionId, raw);
    else this.positions.delete(raw.positionId);
  }

  private storeOrder(raw: RawOrder): void {
    const isPending = raw.orderStatus === orderStatuses.accepted && pendingKinds.has(raw.orderType) && !raw.closingOrder;
    if (isPending) this.orders.set(raw.orderId, raw);
    else this.orders.delete(raw.orderId);
  }

  private onClosed(epoch: number, reason: string): void {
    this.connection = undefined;
    this.spotIds.clear();
    this.liveBars.clear();
    for (const waiter of this.waiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(unknownOutcome());
    }
    this.waiters.clear();
    if (!this.isLoggedIn || epoch !== this.epoch) return;
    this.journal(`${reason}; reconnecting`);
    this.publishState({ state: 'connecting', error: reason });
    this.scheduleReconnect(epoch, 1_000);
  }

  private scheduleReconnect(epoch: number, delay: number): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => void this.reconnect(epoch, delay), delay);
  }

  private async reconnect(epoch: number, delay: number): Promise<void> {
    if (epoch !== this.epoch || !this.isLoggedIn) return;
    try {
      await this.connect(epoch);
      const [trader, reconcile] = await Promise.all([this.call(payloadTypes.traderReq), this.call(payloadTypes.reconcileReq)]);
      this.guard(epoch);
      this.trader = trader.payload.trader as RawTrader;
      this.storeReconcile(reconcile.payload.position as RawPosition[], reconcile.payload.order as RawOrder[]);
      this.publishState({ state: 'open', error: undefined });
      this.resubscribe();
      this.publish('trade', this.snapshot());
      this.journal('Reconnected to cTrader');
    } catch (error) {
      if (epoch !== this.epoch) return;
      if (isPermanent(error)) {
        this.journal((error as Error).message);
        this.isLoggedIn = false;
        this.publishState({ state: 'closed', error: (error as Error).message });
        return;
      }
      this.scheduleReconnect(epoch, Math.min(delay * 2, MAX_BACKOFF));
    }
  }

  private onFrame(frame: Frame): void {
    const payload = frame.payload;
    switch (frame.payloadType) {
      case payloadTypes.spotEvent: this.onSpot(payload as unknown as RawSpot); return;
      case payloadTypes.executionEvent: this.onExecution(payload as unknown as RawExecution); return;
      case payloadTypes.traderUpdateEvent:
        this.trader = payload.trader as RawTrader;
        this.publishTrade(true);
        return;
      case payloadTypes.marginChangedEvent: {
        const raw = this.positions.get(payload.positionId as number);
        if (raw) this.positions.set(raw.positionId, { ...raw, usedMargin: payload.usedMargin as number, moneyDigits: (payload.moneyDigits as number | undefined) ?? raw.moneyDigits });
        this.publishTrade(false);
        return;
      }
      case payloadTypes.trailingStopChangedEvent: {
        const raw = this.positions.get(payload.positionId as number);
        if (raw) this.positions.set(raw.positionId, { ...raw, stopLoss: payload.stopPrice as number });
        this.publishTrade(true);
        return;
      }
      case payloadTypes.orderErrorEvent: {
        const orderId = payload.orderId as number | undefined;
        const message = `${payload.description ?? 'cTrader refused an order'} (${payload.errorCode})`;
        this.journal(message);
        if (orderId !== undefined) this.settle(orderId, { executionType: executionTypes.orderRejected, errorCode: payload.errorCode as string });
        return;
      }
      case payloadTypes.symbolChangedEvent:
        void this.reloadSymbols(payload.symbolId as number[]).catch((error: Error) => this.journal(`Changed cTrader symbols could not be read: ${error.message}`));
        return;
      case payloadTypes.accountsTokenInvalidatedEvent: {
        const reason = (payload.reason as string | undefined) ?? 'the access token was revoked or expired';
        this.journal(`cTrader ended the session: ${reason}. Sign in with cTrader ID again.`);
        this.isLoggedIn = false;
        this.publishState({ state: 'closed', error: `cTrader sign-in ended: ${reason}` });
        this.connection?.close();
        return;
      }
      case payloadTypes.clientDisconnectEvent:
        this.journal(`cTrader is closing the connection: ${(payload.reason as string | undefined) ?? 'no reason given'}`);
        return;
      case payloadTypes.accountDisconnectEvent:
        this.journal('cTrader signed this account out; reconnecting');
        this.connection?.close();
        return;
      default:
    }
  }

  private async reloadSymbols(ids: readonly number[]): Promise<void> {
    const known = ids.filter((id) => this.infos.has(id));
    if (!known.length) return;
    const reply = await this.call(payloadTypes.symbolByIdReq, { symbolId: known });
    const [assets, symbols, categories] = await Promise.all([this.call(payloadTypes.assetListReq), this.call(payloadTypes.symbolsListReq), this.call(payloadTypes.symbolCategoryReq)]);
    const assetMap = new Map((assets.payload.asset as RawAsset[]).map((asset) => [asset.assetId, asset]));
    const lights = new Map((symbols.payload.symbol as RawLightSymbol[]).map((light) => [light.symbolId, light]));
    const categoryNames = new Map((categories.payload.symbolCategory as RawCategory[]).map((category) => [category.id, category.name]));
    for (const detail of reply.payload.symbol as RawSymbol[]) {
      const light = lights.get(detail.symbolId);
      const previous = this.infos.get(detail.symbolId);
      if (!light || !previous) continue;
      this.infos.set(detail.symbolId, { ...symbolInfo(light, detail, assetMap, categoryNames.get(light.symbolCategoryId ?? -1) ?? ''), name: previous.name });
    }
    this.indexPairs();
    this.publish('symbols', this.symbolList());
  }

  private onSpot(raw: RawSpot): void {
    const info = this.infos.get(raw.symbolId);
    if (!info) return;
    const previous = this.ticks.get(info.name);
    const bid = raw.bid ? priceOf(raw.bid, info.digits) : previous?.bid ?? 0;
    const ask = raw.ask ? priceOf(raw.ask, info.digits) : previous?.ask ?? 0;
    if (bid && ask && (bid !== previous?.bid || ask !== previous?.ask)) {
      const tick: Tick = { symbol: info.name, bid, ask, last: 0, time: raw.timestamp ?? Date.now(), volume: 0 };
      this.ticks.set(info.name, tick);
      this.publish('tick', tick);
      for (const resolve of this.tickWaiters.get(info.name) ?? []) resolve(tick);
      this.tickWaiters.delete(info.name);
    }
    for (const trendbar of raw.trendbar) this.onLiveBar(info, trendbar, bid);
    if (this.positions.size) this.publishTrade(false);
  }

  // A live trendbar carries no close: the bar closes at the latest bid.
  private onLiveBar(info: SymbolInfo, raw: RawTrendbar, bid: number): void {
    const interval = intervalOf(raw.period ?? 1);
    if (!interval) return;
    const shaped = trendbarBar(raw, info.digits);
    const close = raw.deltaClose === undefined && bid ? bid : shaped.close;
    const bar: Bar = { ...shaped, close, high: Math.max(shaped.high, close), low: Math.min(shaped.low, close) };
    for (const feed of this.charts.values()) {
      if (feed.symbol !== info.name || feed.plan.interval !== interval) continue;
      if (!feed.plan.isAggregated) this.publish('bar', { symbol: feed.symbol, timeframe: feed.timeframe, bar });
      else this.addSource(feed, bar);
    }
  }

  private addSource(feed: ChartFeed, bar: Bar): void {
    const bucket = Math.floor(bar.time / feed.plan.seconds) * feed.plan.seconds;
    for (const time of feed.sources.keys()) if (time < bucket) feed.sources.delete(time);
    feed.sources.set(bar.time, bar);
    if (!feed.isSeeded) return;
    const [current] = aggregateBars([...feed.sources.values()], feed.plan.seconds).slice(-1);
    if (current) this.publish('bar', { symbol: feed.symbol, timeframe: feed.timeframe, bar: current });
  }

  private watchChart(symbol: string, timeframe: Timeframe): boolean {
    this.info(symbol);
    const key = `${symbol}:${timeframe}`;
    const existing = this.charts.get(key);
    if (existing) {
      existing.viewers++;
      return true;
    }
    const plan = trendbarPlan(timeframe);
    const feed: ChartFeed = { viewers: 1, symbol, timeframe, plan, isSeeded: !plan.isAggregated, sources: new Map() };
    this.charts.set(key, feed);
    if (plan.isAggregated) void this.seed(feed).catch((error: Error) => this.journal(`Chart ${key} could not load its current bar: ${error.message}`));
    this.resubscribe();
    return true;
  }

  private async seed(feed: ChartFeed): Promise<void> {
    const ratio = Math.round(feed.plan.seconds / feed.plan.sourceSeconds);
    const bars = await this.trendbars(this.info(feed.symbol), feed.plan, ratio);
    const bucket = Math.floor(this.now() / 1000 / feed.plan.seconds) * feed.plan.seconds;
    for (const bar of bars) if (bar.time >= bucket && !feed.sources.has(bar.time)) feed.sources.set(bar.time, bar);
    feed.isSeeded = true;
  }

  // Quotes come from spot subscriptions: whatever is watched, pinned, charted, held or needed to
  // convert profit into the deposit currency. Live trendbars need their symbol's spots first.
  private resubscribe(): void {
    this.subscriptions = this.subscriptions.then(() => this.applySubscriptions()).catch((error: Error) => this.journal(`cTrader subscriptions could not be updated: ${error.message}`));
  }

  private async applySubscriptions(): Promise<void> {
    const connection = this.connection;
    if (!connection || connection.closed || !this.isLoggedIn) return;
    this.pinConverters();
    const held = [...this.positions.values(), ...this.orders.values()].map((raw) => this.infos.get(raw.tradeData.symbolId)?.name);
    const names = new Set([...this.watched, ...this.pinned, ...this.converters, ...[...this.charts.values()].map((feed) => feed.symbol), ...held]);
    const wantedSpots = new Set([...names].map((name) => name && this.names.get(name)).filter((id): id is number => id !== undefined));
    const wantedBars = new Set([...this.charts.values()].map((feed) => `${this.names.get(feed.symbol)}:${periodOf(feed.plan.interval)}`));
    for (const key of [...this.liveBars].filter((item) => !wantedBars.has(item))) {
      const [symbolId, period] = key.split(':').map(Number);
      this.liveBars.delete(key);
      if (this.spotIds.has(symbolId)) await this.call(payloadTypes.unsubscribeLiveTrendbarReq, { symbolId, period }).catch(() => undefined);
    }
    const removed = [...this.spotIds].filter((id) => !wantedSpots.has(id));
    const added = [...wantedSpots].filter((id) => !this.spotIds.has(id));
    if (removed.length) {
      for (const id of removed) this.spotIds.delete(id);
      await this.call(payloadTypes.unsubscribeSpotsReq, { symbolId: removed }).catch(() => undefined);
    }
    if (added.length) {
      try {
        await this.call(payloadTypes.subscribeSpotsReq, { symbolId: added, subscribeToSpotTimestamp: true });
      } catch (error) {
        if (!(error instanceof CTraderError && error.code === 'ALREADY_SUBSCRIBED')) throw error;
      }
      for (const id of added) this.spotIds.add(id);
    }
    for (const key of [...wantedBars].filter((item) => !this.liveBars.has(item))) {
      const [symbolId, period] = key.split(':').map(Number);
      try {
        await this.call(payloadTypes.subscribeLiveTrendbarReq, { symbolId, period });
      } catch (error) {
        if (!(error instanceof CTraderError && error.code === 'ALREADY_SUBSCRIBED')) throw error;
      }
      this.liveBars.add(key);
    }
  }

  // Ticks move live P/L; account changes publish at once, price moves at most four times a second.
  private publishTrade(isImmediate: boolean): void {
    if (!this.isLoggedIn) return;
    if (isImmediate) {
      clearTimeout(this.publishTimer);
      this.publishTimer = undefined;
      this.publish('trade', this.snapshot());
      return;
    }
    this.publishTimer ??= setTimeout(() => {
      this.publishTimer = undefined;
      if (this.isLoggedIn) this.publish('trade', this.snapshot());
    }, TRADE_PUBLISH_DELAY);
  }

  private symbolList(): SymbolSpec[] {
    return [...this.infos.values()].map((info) => info.spec).sort((left, right) => left.name.localeCompare(right.name));
  }

  // Symbols named by their assets (EURUSD for EUR/USD), so the shared conversion rules find a
  // broker's pairs whatever it calls them.
  private indexPairs(): void {
    this.pairs.clear();
    for (const info of this.infos.values()) {
      const pair = `${info.baseAsset}${info.quoteAsset}`;
      if (info.baseAsset && info.quoteAsset && !this.pairs.has(pair)) this.pairs.set(pair, info.name);
    }
  }

  private conversion(from: string): Conversion | null {
    return conversionRate(from, this.identity?.currency ?? '', [...this.pairs.keys()], (pair) => this.ticks.get(this.pairs.get(pair) ?? ''));
  }

  private pinConverters(): void {
    const currency = this.identity?.currency ?? '';
    const assets = new Set([...this.positions.values()].map((raw) => this.infos.get(raw.tradeData.symbolId)?.quoteAsset ?? ''));
    for (const symbol of this.pinned) assets.add(this.infos.get(this.names.get(symbol) ?? -1)?.quoteAsset ?? '');
    this.converters.clear();
    for (const asset of assets) for (const pair of conversionCandidates(asset, currency, [...this.pairs.keys()])) this.converters.add(this.pairs.get(pair)!);
  }

  private livePositions(): Position[] {
    return [...this.positions.values()].map((raw) => {
      const info = this.infos.get(raw.tradeData.symbolId);
      const tick = info && this.ticks.get(info.name);
      const isBuy = raw.tradeData.tradeSide === tradeSides.buy;
      const rate = info ? this.conversion(info.quoteAsset)?.rate : undefined;
      const lots = lotsOf(raw.tradeData.volume, info);
      const profit = tick && rate && info ? floatingProfit(isBuy ? 'buy' : 'sell', lots, raw.price ?? 0, tick, info.spec.contractSize * rate) : 0;
      return positionOf(raw, info, profit, tick ? (isBuy ? tick.bid : tick.ask) : raw.price ?? 0);
    }).sort((left, right) => left.time - right.time);
  }

  private openOrders(): Order[] {
    return [...this.orders.values()].map((raw) => {
      const info = this.infos.get(raw.tradeData.symbolId);
      const tick = info && this.ticks.get(info.name);
      return orderOf(raw, info, tick ? (raw.tradeData.tradeSide === tradeSides.buy ? tick.ask : tick.bid) : 0);
    }).sort((left, right) => left.time - right.time);
  }

  private account(positions = this.livePositions()): Account | null {
    if (!this.trader || !this.identity) return null;
    const raws = [...this.positions.values()];
    return accountOf(this.trader, this.identity, {
      profit: positions.reduce((sum, position) => sum + position.profit, 0),
      swap: positions.reduce((sum, position) => sum + position.swap, 0),
      commission: raws.reduce((sum, raw) => sum + moneyOf(raw.commission, raw.moneyDigits), 0),
      margin: raws.reduce((sum, raw) => sum + moneyOf(raw.usedMargin, raw.moneyDigits), 0),
    });
  }

  private snapshot(): TradeSnapshot {
    if (!this.trader) return { account: null, orders: [], positions: [] };
    const positions = this.livePositions();
    return { account: this.account(positions), orders: this.openOrders(), positions };
  }

  private nextTick(symbol: string, timeout: number): Promise<Tick | undefined> {
    return new Promise((resolve) => {
      const waiters = this.tickWaiters.get(symbol) ?? new Set();
      const done = (tick?: Tick) => {
        clearTimeout(timer);
        waiters.delete(done);
        resolve(tick);
      };
      const timer = setTimeout(() => done(), timeout);
      waiters.add(done);
      this.tickWaiters.set(symbol, waiters);
    });
  }

  private async quote(symbol: string): Promise<TerminalMethods['symbols.quote'][1]> {
    this.info(symbol);
    if (!this.pinned.has(symbol)) {
      this.pinned.add(symbol);
      this.resubscribe();
    }
    const tick = this.ticks.get(symbol) ?? await this.nextTick(symbol, TICK_WAIT);
    if (!tick) throw new Error(`No cTrader quote for ${symbol}; its market may be closed`);
    return { symbol, bid: tick.bid, ask: tick.ask, time: tick.time };
  }

  private async valuation(symbol: string): Promise<Valuation> {
    const info = this.info(symbol);
    const currency = this.identity?.currency ?? 'USD';
    await this.quote(symbol);
    let conversion = this.conversion(info.quoteAsset);
    if (!conversion) {
      this.resubscribe();
      await this.subscriptions;
      for (const name of this.converters) if (!this.ticks.has(name)) await this.nextTick(name, TICK_WAIT);
      conversion = this.conversion(info.quoteAsset);
    }
    if (!conversion) throw new Error(`No cTrader quote converts ${info.quoteAsset} into ${currency}`);
    return { via: conversion.via, rate: conversion.rate, calcMode: 0, moneyPerUnit: info.spec.contractSize * conversion.rate, profitCurrency: info.quoteAsset, accountCurrency: currency };
  }

  private async rates(symbol: string, timeframe: Timeframe, count: number, to?: number): Promise<Bar[]> {
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_BARS) throw new Error(`Chart bar count must be between 1 and ${MAX_BARS}`);
    if (to !== undefined && (!Number.isSafeInteger(to) || to <= 0)) throw new Error('Chart history end must be a positive whole number of seconds');
    const info = this.info(symbol);
    const plan = trendbarPlan(timeframe);
    const ratio = Math.round(plan.seconds / plan.sourceSeconds);
    // An aggregated bucket that straddles `to` would be partial, so it is left out.
    const before = to === undefined ? undefined : plan.isAggregated ? Math.floor(to / plan.seconds) * plan.seconds : to;
    const sources = await this.trendbars(info, plan, plan.isAggregated ? Math.min(20_000, (count + 1) * ratio) : count, before);
    const bars = (plan.isAggregated ? aggregateBars(sources, plan.seconds) : sources).filter((bar) => before === undefined || bar.time < before);
    const feed = to === undefined ? this.charts.get(`${symbol}:${timeframe}`) : undefined;
    if (feed && plan.isAggregated) {
      const last = bars.at(-1);
      for (const source of sources) if (last && source.time >= last.time && !feed.sources.has(source.time)) feed.sources.set(source.time, source);
      feed.isSeeded = true;
    }
    return bars.slice(-count);
  }

  // The `needed` latest source bars opening before `before` (epoch seconds), oldest first. Walks
  // back in windows cTrader accepts; a long enough stretch with nothing in it is where the symbol's
  // history starts, so fewer bars than asked means there are no older ones.
  private async trendbars(info: SymbolInfo, plan: KlinePlan, needed: number, before?: number): Promise<Bar[]> {
    const period = periodOf(plan.interval);
    const periodMs = plan.sourceSeconds * 1000;
    const giveUpMs = Math.max(EMPTY_HISTORY_MS, 3 * periodMs);
    const collected = new Map<number, Bar>();
    let end = before === undefined ? this.now() : before * 1000 - 1;
    let emptyMs = 0;
    for (let requests = 0; collected.size < needed && requests < MAX_TRENDBAR_REQUESTS && end > 0; requests++) {
      const wanted = needed - collected.size;
      const span = Math.min(this.spans.get(period) ?? FIRST_SPAN, Math.max(MIN_SPAN, wanted * periodMs * 1.6));
      const from = Math.max(0, end - span);
      let reply: Frame;
      try {
        // Asked for one bar over a window that reaches the forming bar, cTrader answers with the bar at
        // the window's start (seen live 2026-12-01); two or more come back newest first as documented.
        reply = await this.call(payloadTypes.getTrendbarsReq, { fromTimestamp: from, toTimestamp: end, period, symbolId: info.id, count: Math.min(Math.max(wanted, 2), MAX_BARS) }, 60_000);
      } catch (error) {
        if (error instanceof CTraderError && error.code === 'INCORRECT_BOUNDARIES' && span > 2 * DAY) {
          this.spans.set(period, Math.floor(span / 2));
          continue;
        }
        throw error;
      }
      const page = (reply.payload.trendbar as RawTrendbar[]).map((raw) => trendbarBar(raw, info.digits)).filter((bar) => bar.time * 1000 <= end && bar.time * 1000 > from - periodMs);
      for (const bar of page) collected.set(bar.time, bar);
      if (!page.length) {
        emptyMs += end - from;
        if (emptyMs >= giveUpMs) break;
        end = from - 1;
        continue;
      }
      emptyMs = 0;
      const oldest = Math.min(...page.map((bar) => bar.time)) * 1000;
      end = reply.payload.hasMore || page.length >= Math.min(Math.max(wanted, 2), MAX_BARS) ? oldest - 1 : Math.min(oldest, from) - 1;
    }
    return [...collected.values()].sort((left, right) => left.time - right.time).slice(-needed);
  }

  // Walks a time range in windows, halving them while cTrader calls the range too large.
  private async windowed<T>(start: number, end: number, initial: number, read: (from: number, to: number) => Promise<T[]>): Promise<T[]> {
    const rows: T[] = [];
    let span = initial;
    for (let to = end; to > start;) {
      const from = Math.max(start, to - span);
      try {
        rows.push(...await read(from, to));
      } catch (error) {
        if (error instanceof CTraderError && error.code === 'INCORRECT_BOUNDARIES' && span > WEEK) {
          span = Math.max(WEEK, Math.floor(span / 2));
          continue;
        }
        throw error;
      }
      to = from - 1;
    }
    return rows;
  }

  private async history(from: number, to: number): Promise<History> {
    const end = Math.min(to * 1000, this.now());
    const start = Math.max(from * 1000, this.now() - HISTORY_DAYS * DAY, this.trader?.registrationTimestamp ?? 0);
    if (end <= start) return { deals: [], orders: [] };
    const deals = await this.windowed(start, end, end - start, (windowFrom, windowTo) => this.pagedByTime<RawDeal>(payloadTypes.dealListReq, 'deal', windowFrom, windowTo));
    const orders = await this.windowed(start, end, end - start, (windowFrom, windowTo) => this.pagedByTime<RawOrder>(payloadTypes.orderListReq, 'order', windowFrom, windowTo));
    const flows = await this.windowed(start, end, WEEK, async (windowFrom, windowTo) => (await this.call(payloadTypes.cashFlowHistoryListReq, { fromTimestamp: windowFrom, toTimestamp: windowTo })).payload.depositWithdraw as RawCashFlow[]);
    const unique = <T>(rows: T[], key: (row: T) => number) => [...new Map(rows.map((row) => [key(row), row])).values()];
    const dealRows: Deal[] = [
      ...unique(deals, (raw) => raw.dealId).filter(isExecuted).map((raw) => dealOf(raw, this.infos.get(raw.symbolId))),
      ...unique(flows, (raw) => raw.balanceHistoryId).map(cashFlowOf),
    ].sort((left, right) => left.time - right.time);
    // A position's SL/TP lives in a protection order of its own; MT5 history has no such orders.
    const orderRows = unique(orders, (raw) => raw.orderId).filter((raw) => raw.orderStatus !== orderStatuses.accepted && raw.orderType !== orderKinds.protection).map((raw) => orderOf(raw, this.infos.get(raw.tradeData.symbolId)));
    return { deals: dealRows, orders: orderRows.sort((left, right) => left.time - right.time) };
  }

  // A reply holds at most one chunk of rows and says `hasMore` when the range had more, without
  // saying which end it kept, so a full range is split in two and each half read again.
  private async pagedByTime<T>(payloadType: PayloadType, key: string, from: number, to: number, depth = 0): Promise<T[]> {
    const reply = await this.call(payloadType, { fromTimestamp: from, toTimestamp: to });
    const rows = reply.payload[key] as T[];
    if (!reply.payload.hasMore || to - from < 2 || depth >= 12) return rows;
    const middle = Math.floor((from + to) / 2);
    return [...await this.pagedByTime<T>(payloadType, key, from, middle, depth + 1), ...await this.pagedByTime<T>(payloadType, key, middle + 1, to, depth + 1)];
  }

  private settle(orderId: number, execution: RawExecution): void {
    this.outcomes.set(orderId, execution);
    if (this.outcomes.size > MAX_OUTCOMES) this.outcomes.delete(this.outcomes.keys().next().value!);
    const waiter = this.waiters.get(orderId);
    if (!waiter) return;
    clearTimeout(waiter.timer);
    this.waiters.delete(orderId);
    waiter.resolve(execution);
  }

  private onExecution(raw: RawExecution): void {
    if (raw.position) this.storePosition(raw.position);
    if (raw.order) {
      this.storeOrder(raw.order);
      if (finalExecutions.has(raw.executionType)) this.settle(raw.order.orderId, raw);
    }
    const close = raw.deal?.closePositionDetail;
    if (this.trader && close) this.trader = { ...this.trader, balance: close.balance, moneyDigits: close.moneyDigits ?? this.trader.moneyDigits };
    if (this.trader && raw.depositWithdraw) this.trader = { ...this.trader, balance: raw.depositWithdraw.balance, moneyDigits: raw.depositWithdraw.moneyDigits ?? this.trader.moneyDigits };
    if (raw.executionType === executionTypes.orderFilled || raw.executionType === executionTypes.orderPartialFill || raw.executionType === executionTypes.swap) this.refreshTrader();
    if (raw.isServerEvent && raw.order?.isStopOut) this.journal(`cTrader stopped out position ${raw.order.positionId ?? ''}`);
    this.resubscribe();
    this.publishTrade(true);
  }

  // Fills change the balance in ways an execution does not always carry, so it is read again soon after.
  private refreshTrader(): void {
    clearTimeout(this.traderTimer);
    this.traderTimer = setTimeout(() => {
      if (!this.isLoggedIn) return;
      void this.call(payloadTypes.traderReq).then((reply) => {
        this.trader = reply.payload.trader as RawTrader;
        this.publishTrade(true);
      }, () => undefined);
    }, TRADER_REFRESH_DELAY);
  }

  private finalOutcome(orderId: number): Promise<RawExecution> {
    const known = this.outcomes.get(orderId);
    if (known) return Promise.resolve(known);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(orderId);
        reject(unknownOutcome());
      }, this.options.resultTimeout ?? RESULT_TIMEOUT);
      this.waiters.set(orderId, { timer, resolve, reject });
    });
  }

  // A refusal cTrader sent back is a result; anything else after sending leaves the outcome unknown.
  private async submit(payloadType: PayloadType, payload: Record<string, unknown>): Promise<RawExecution | TradeResult> {
    if (!this.connection || this.connection.closed) return failed('cTrader is not connected', 10031);
    try {
      return (await this.call(payloadType, payload)).payload as unknown as RawExecution;
    } catch (error) {
      if (error instanceof CTraderError) return failed(error.message, retcodeOf(error.code));
      throw unknownOutcome();
    }
  }

  private async check(request: TradeRequest): Promise<CheckResult> {
    const account = this.account();
    const definition = orderType(request.type ?? '');
    if (!account || !definition || !request.symbol) throw new Error('Choose a symbol and order type to check');
    const info = this.info(request.symbol);
    let volume: number;
    try { volume = volumeOf(request.volume ?? 0, info); } catch (error) {
      return { retcode: 10014, isSuccess: false, comment: (error as Error).message, margin: 0, equity: account.equity, balance: account.balance, marginFree: account.marginFree, marginLevel: account.marginLevel };
    }
    const reply = await this.call(payloadTypes.expectedMarginReq, { symbolId: info.id, volume: [volume] });
    const estimate = (reply.payload.margin as { buyMargin: number; sellMargin: number }[])[0];
    const margin = Math.round(moneyOf(definition.isBuy ? estimate?.buyMargin : estimate?.sellMargin, reply.payload.moneyDigits as number | undefined) * 100) / 100;
    const isSuccess = margin <= account.marginFree;
    return {
      retcode: isSuccess ? 0 : 10019, isSuccess, margin, equity: account.equity, balance: account.balance,
      comment: isSuccess ? `Margin ${margin.toFixed(2)} ${account.currency}` : `Not enough free margin: the order needs ${margin.toFixed(2)} ${account.currency} and ${account.marginFree.toFixed(2)} is free.`,
      marginFree: Math.round((account.marginFree - margin) * 100) / 100,
      marginLevel: account.margin + margin > 0 ? account.equity / (account.margin + margin) * 100 : 0,
      hasMarginEstimate: true,
      leverage: account.leverage,
    };
  }

  private async send(request: TradeRequest): Promise<TradeResult> {
    if (!this.isLoggedIn) throw new Error('cTrader is not connected');
    if (!this.identity?.isTradeAllowed) return failed('This cTrader account is view-only here. Sign in with cTrader ID again and allow trading.', 10017);
    switch (request.action) {
      case 'deal': return request.position ? this.close(request) : this.open(request);
      case 'pending': return this.place(request);
      case 'sltp': return this.protect(request);
      case 'modify': return this.modify(request);
      case 'remove': return this.cancel(request);
      default: return failed('cTrader has no close-by; close each position on its own', 10013);
    }
  }

  // `wanted` are the execution types that mean the request did what it asked.
  private result(execution: RawExecution, info: SymbolInfo, wanted: readonly number[]): TradeResult {
    const { order, deal, position } = execution;
    if (!wanted.includes(execution.executionType) || execution.errorCode) {
      return failed(`cTrader did not execute the request${execution.errorCode ? ` (${execution.errorCode})` : ''}`, retcodeOf(execution.errorCode));
    }
    return {
      retcode: execution.executionType === executionTypes.orderAccepted && order && pendingKinds.has(order.orderType) ? 10008 : 10009,
      isSuccess: true,
      comment: '',
      ...(order ? { order: order.orderId } : {}),
      ...(deal ? { deal: deal.dealId, price: deal.executionPrice, volume: lotsOf(deal.filledVolume, info) } : {}),
      ...(position ? { position: position.positionId } : {}),
    };
  }

  // Market orders take no absolute stops, only distances from the fill, so the levels asked for go
  // on as distances from the current price and are set exactly once the fill is known.
  private async open(request: TradeRequest): Promise<TradeResult> {
    const definition = orderType(request.type ?? '');
    if (!definition || definition.isPending || !request.symbol) return failed('Choose buy or sell and a symbol', 10013);
    const info = this.info(request.symbol);
    let volume: number;
    try { volume = volumeOf(request.volume ?? 0, info); } catch (error) { return failed((error as Error).message, 10014); }
    const quote = await this.quote(request.symbol);
    const price = definition.isBuy ? quote.ask : quote.bid;
    const step = info.digits <= 5 ? 10 ** (5 - info.digits) : 1;
    const distance = (level: number | undefined, isBelow: boolean) => {
      if (!level) return undefined;
      const value = Math.round(Math.round((isBelow ? price - level : level - price) * PRICE_SCALE) / step) * step;
      return value > 0 ? value : null;
    };
    const relativeStopLoss = distance(request.sl, definition.isBuy);
    const relativeTakeProfit = distance(request.tp, !definition.isBuy);
    if (relativeStopLoss === null) return failed(`The stop loss must be ${definition.isBuy ? 'below' : 'above'} the current price`, 10016);
    if (relativeTakeProfit === null) return failed(`The take profit must be ${definition.isBuy ? 'above' : 'below'} the current price`, 10016);
    const reply = await this.submit(payloadTypes.newOrderReq, {
      symbolId: info.id, orderType: orderKinds.market, tradeSide: definition.isBuy ? tradeSides.buy : tradeSides.sell, volume,
      relativeStopLoss, relativeTakeProfit, comment: request.comment || undefined, clientOrderId: `ot5-${randomUUID().slice(0, 20)}`,
    });
    if (!('executionType' in reply)) return reply;
    const execution = finalExecutions.has(reply.executionType) || !reply.order ? reply : await this.finalOutcome(reply.order.orderId);
    const result = this.result(execution, info, filled);
    const positionId = execution.position?.positionId;
    if (result.isSuccess && positionId !== undefined && (request.sl || request.tp)) await this.exactStops(positionId, request, info);
    return result;
  }

  private async exactStops(positionId: number, request: TradeRequest, info: SymbolInfo): Promise<void> {
    const raw = this.positions.get(positionId);
    const point = 1 / 10 ** info.digits;
    const differs = (actual: number | undefined, wanted: number | undefined) => !!wanted && Math.abs((actual ?? 0) - wanted) > point / 2;
    if (!raw || !(differs(raw.stopLoss, request.sl) || differs(raw.takeProfit, request.tp))) return;
    const reply = await this.submit(payloadTypes.amendPositionStopsReq, { positionId, stopLoss: request.sl || raw.stopLoss, takeProfit: request.tp || raw.takeProfit }).catch((error: Error) => failed(error.message));
    if (!('executionType' in reply)) this.journal(`Position ${positionId} opened, but its stops could not be set to exactly the levels asked: ${reply.comment}`);
  }

  private async close(request: TradeRequest): Promise<TradeResult> {
    const raw = this.positions.get(request.position!);
    if (!raw) return failed(`Position ${request.position} is not open`, 10036);
    const info = this.infos.get(raw.tradeData.symbolId);
    if (!info) return failed('The position\'s symbol is unknown', 10013);
    const lots = request.volume ?? lotsOf(raw.tradeData.volume, info);
    const volume = Math.min(raw.tradeData.volume, Math.round(lots * info.lotSize));
    if (!(volume > 0)) return failed('Choose a volume to close', 10014);
    const reply = await this.submit(payloadTypes.closePositionReq, { positionId: raw.positionId, volume });
    if (!('executionType' in reply)) return reply;
    const execution = finalExecutions.has(reply.executionType) || !reply.order ? reply : await this.finalOutcome(reply.order.orderId);
    return this.result(execution, info, filled);
  }

  private pendingPrices(request: TradeRequest, info: SymbolInfo): Record<string, number | undefined> | string {
    const definition = orderType(request.type ?? '');
    const round = (price: number) => Number(price.toFixed(info.digits));
    if (!definition?.isPending || !request.price) return 'Choose a pending order type and price';
    if (request.type?.endsWith('StopLimit')) {
      if (!request.stoplimit) return 'A stop-limit order needs its limit price';
      return { stopPrice: round(request.price), slippageInPoints: Math.round(Math.abs(request.stoplimit - request.price) * 10 ** info.digits) };
    }
    return request.type?.endsWith('Limit') ? { limitPrice: round(request.price) } : { stopPrice: round(request.price) };
  }

  private expiryOf(request: TradeRequest): Record<string, number | undefined> {
    return request.expiration ? { timeInForce: timesInForce.goodTillDate, expirationTimestamp: request.expiration * 1000 } : { timeInForce: timesInForce.goodTillCancel };
  }

  private async place(request: TradeRequest): Promise<TradeResult> {
    const definition = orderType(request.type ?? '');
    if (!definition || !request.symbol) return failed('Choose a pending order type and symbol', 10013);
    const info = this.info(request.symbol);
    let volume: number;
    try { volume = volumeOf(request.volume ?? 0, info); } catch (error) { return failed((error as Error).message, 10014); }
    const prices = this.pendingPrices(request, info);
    if (typeof prices === 'string') return failed(prices, 10015);
    const kind = request.type!.endsWith('StopLimit') ? orderKinds.stopLimit : request.type!.endsWith('Limit') ? orderKinds.limit : orderKinds.stop;
    const { timeInForce, expirationTimestamp } = this.expiryOf(request);
    const reply = await this.submit(payloadTypes.newOrderReq, {
      symbolId: info.id, orderType: kind, tradeSide: definition.isBuy ? tradeSides.buy : tradeSides.sell, volume, ...prices,
      timeInForce, expirationTimestamp, stopLoss: request.sl || undefined, takeProfit: request.tp || undefined,
      comment: request.comment || undefined, clientOrderId: `ot5-${randomUUID().slice(0, 20)}`,
    });
    if (!('executionType' in reply)) return reply;
    return this.result(reply, info, [executionTypes.orderAccepted]);
  }

  private async protect(request: TradeRequest): Promise<TradeResult> {
    const raw = this.positions.get(request.position ?? 0);
    if (!raw) return failed(`Position ${request.position} is not open`, 10036);
    const info = this.infos.get(raw.tradeData.symbolId)!;
    const reply = await this.submit(payloadTypes.amendPositionStopsReq, { positionId: raw.positionId, stopLoss: request.sl || undefined, takeProfit: request.tp || undefined });
    if (!('executionType' in reply)) return reply;
    return this.result(reply, info, amended);
  }

  private async modify(request: TradeRequest): Promise<TradeResult> {
    const raw = this.orders.get(request.order ?? 0);
    if (!raw) return failed(`Order ${request.order} is not pending`, 10013);
    const info = this.infos.get(raw.tradeData.symbolId)!;
    const current = orderOf(raw, info);
    const prices = this.pendingPrices({ ...request, type: current.type, stoplimit: request.stoplimit ?? current.stoplimit }, info);
    if (typeof prices === 'string') return failed(prices, 10015);
    const { expirationTimestamp } = this.expiryOf(request);
    const reply = await this.submit(payloadTypes.amendOrderReq, {
      orderId: raw.orderId, volume: raw.tradeData.volume, ...prices, expirationTimestamp, stopLoss: request.sl || undefined, takeProfit: request.tp || undefined,
    });
    if (!('executionType' in reply)) return reply;
    return this.result(reply, info, amended);
  }

  private async cancel(request: TradeRequest): Promise<TradeResult> {
    const raw = this.orders.get(request.order ?? 0);
    if (!raw) return failed(`Order ${request.order} is not pending`, 10013);
    const info = this.infos.get(raw.tradeData.symbolId)!;
    const reply = await this.submit(payloadTypes.cancelOrderReq, { orderId: raw.orderId });
    if (!('executionType' in reply)) return reply;
    const execution = finalExecutions.has(reply.executionType) ? reply : await this.finalOutcome(raw.orderId);
    return this.result(execution, info, [executionTypes.orderCancelled]);
  }
}

// The trading accounts a fresh grant covers, read from whichever proxy answers: the list is the same
// on both and says which environment each account lives in.
export async function grantedAccounts(app: CTraderApp, accessToken: string, openSocket?: OpenCTraderSocket): Promise<Omit<CTraderGrant, 'grant'>> {
  let lastError: unknown;
  for (const environment of ctraderEnvironments) {
    let connection: CTraderConnection | undefined;
    try {
      connection = await CTraderConnection.open(environment.url, openSocket);
      await connection.request(payloadTypes.applicationAuthReq, { clientId: app.clientId, clientSecret: app.clientSecret });
      const reply = await connection.request(payloadTypes.accountListReq, { accessToken });
      const accounts = (reply.payload.ctidTraderAccount as RawTraderAccount[]).map((raw): CTraderAccountChoice => ({
        login: raw.traderLogin ?? raw.ctidTraderAccountId,
        broker: raw.brokerTitleShort || 'cTrader',
        accountId: raw.ctidTraderAccountId,
        environment: raw.isLive ? 'live' : 'demo',
      }));
      return { accounts, isTradingAllowed: reply.payload.permissionScope === permissionScopes.trade };
    } catch (error) {
      lastError = describe(error);
      if (error instanceof CTraderError) throw lastError;
    } finally {
      connection?.close();
    }
  }
  throw lastError;
}
