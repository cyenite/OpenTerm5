import { EventEmitter } from 'node:events';
import { decodeFrame, encodeFrame, executionTypes, orderKinds, orderStatuses, payloadTypes, positionStatuses, tradeSides, type Frame, type PayloadType, type RawDeal, type RawLightSymbol, type RawOrder, type RawPosition, type RawSymbol, type RawTrader } from './ctrader-messages';
import type { CTraderSocket, OpenCTraderSocket } from './ctrader-transport';

export type Reply = { type: PayloadType; payload: Record<string, unknown>; isAnswer?: boolean };
type Handler = (payload: Record<string, unknown>, frame: Frame) => Reply[] | Reply | undefined;

export const ACCOUNT_ID = 9_001;
export const LOGIN = 5_123_456;

export class FakeSocket extends EventEmitter implements CTraderSocket {
  isClosed = false;

  constructor(private readonly server: FakeCTrader, readonly url: string) { super(); }

  send(data: Uint8Array): void {
    if (this.isClosed) throw new Error('closed');
    this.server.receive(this, decodeFrame(data));
  }

  close(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    setImmediate(() => this.emit('close'));
  }

  push(type: PayloadType, payload: Record<string, unknown>, clientMsgId?: string): void {
    if (!this.isClosed) this.emit('message', encodeFrame(type, payload, clientMsgId));
  }
}

const minutes = (seconds: number) => Math.floor(seconds / 60);
const periodSeconds: Record<number, number> = { 1: 60, 5: 300, 7: 900, 9: 3600, 10: 14_400, 12: 86_400 };

// Bars as cTrader sends them: integer low plus deltas, in 1/100000.
export function rawTrendbar(time: number, open: number, high: number, low: number, close: number, period = 5) {
  const scale = (price: number) => Math.round(price * 100_000);
  return { volume: 10, period, low: scale(low), deltaOpen: scale(open) - scale(low), deltaHigh: scale(high) - scale(low), deltaClose: scale(close) - scale(low), utcTimestampInMinutes: minutes(time) };
}

// A cTrader Open API proxy in memory: the requests the link sends, with configurable replies. The
// M5 series is a bar every five minutes on weekdays from `historyStart` to `historyEnd`.
export class FakeCTrader {
  readonly sockets: FakeSocket[] = [];
  readonly received: Frame[] = [];
  readonly handlers = new Map<number, Handler>();
  maxSpanMs = 40 * 86_400_000;
  historyStart = Date.UTC(2024, 0, 1) / 1000;
  historyEnd = Date.UTC(2026, 10, 27, 20) / 1000;
  accessTokens = new Set(['access-1']);
  permissionScope = 1;
  trader: RawTrader = { ctidTraderAccountId: ACCOUNT_ID, balance: 1_000_000, depositAssetId: 2, moneyDigits: 2, leverageInCents: 50_000, traderLogin: LOGIN, accountType: 0, accessRights: 0, registrationTimestamp: Date.UTC(2025, 0, 1) };
  lights: RawLightSymbol[] = [
    { symbolId: 1, symbolName: 'EURUSD', enabled: true, baseAssetId: 1, quoteAssetId: 2, symbolCategoryId: 10, description: 'Euro vs US Dollar' },
    { symbolId: 2, symbolName: 'USDJPY', enabled: true, baseAssetId: 2, quoteAssetId: 3, symbolCategoryId: 10 },
    { symbolId: 3, symbolName: 'OLD', enabled: false, baseAssetId: 1, quoteAssetId: 3 },
  ];
  details: RawSymbol[] = [
    { symbolId: 1, digits: 5, pipPosition: 4, lotSize: 10_000_000, minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000, schedule: [] },
    { symbolId: 2, digits: 3, pipPosition: 2, lotSize: 10_000_000, minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000, schedule: [] },
  ];
  positions: RawPosition[] = [];
  orders: RawOrder[] = [];
  deals: RawDeal[] = [];
  historyOrders: RawOrder[] = [];
  spotIds = new Set<number>();
  liveBars = new Set<string>();
  private serial = 100;

  constructor() {
    const on = (type: number, handler: Handler) => this.handlers.set(type, handler);
    on(payloadTypes.applicationAuthReq, () => ({ type: payloadTypes.applicationAuthRes, payload: {} }));
    on(payloadTypes.accountAuthReq, (payload) => this.accessTokens.has(payload.accessToken as string)
      ? { type: payloadTypes.accountAuthRes, payload: { ctidTraderAccountId: payload.ctidTraderAccountId } }
      : { type: payloadTypes.oaErrorRes, payload: { errorCode: 'CH_ACCESS_TOKEN_INVALID', description: 'Invalid access token' } });
    on(payloadTypes.refreshTokenReq, () => {
      this.accessTokens.add('access-2');
      return { type: payloadTypes.refreshTokenRes, payload: { accessToken: 'access-2', tokenType: 'bearer', expiresIn: 2_628_000, refreshToken: 'refresh-2' } };
    });
    on(payloadTypes.accountListReq, (payload) => ({ type: payloadTypes.accountListRes, payload: {
      accessToken: payload.accessToken, permissionScope: this.permissionScope,
      ctidTraderAccount: [{ ctidTraderAccountId: ACCOUNT_ID, isLive: false, traderLogin: LOGIN, brokerTitleShort: 'IC Markets' }, { ctidTraderAccountId: 9_002, isLive: true, traderLogin: 777, brokerTitleShort: 'IC Markets' }],
    } }));
    on(payloadTypes.traderReq, () => ({ type: payloadTypes.traderRes, payload: { ctidTraderAccountId: ACCOUNT_ID, trader: this.trader } }));
    on(payloadTypes.assetListReq, () => ({ type: payloadTypes.assetListRes, payload: { ctidTraderAccountId: ACCOUNT_ID, asset: [{ assetId: 1, name: 'EUR' }, { assetId: 2, name: 'USD' }, { assetId: 3, name: 'JPY' }] } }));
    on(payloadTypes.symbolCategoryReq, () => ({ type: payloadTypes.symbolCategoryRes, payload: { ctidTraderAccountId: ACCOUNT_ID, symbolCategory: [{ id: 10, assetClassId: 1, name: 'Forex Majors' }] } }));
    on(payloadTypes.symbolsListReq, () => ({ type: payloadTypes.symbolsListRes, payload: { ctidTraderAccountId: ACCOUNT_ID, symbol: this.lights } }));
    on(payloadTypes.symbolByIdReq, (payload) => ({ type: payloadTypes.symbolByIdRes, payload: { ctidTraderAccountId: ACCOUNT_ID, symbol: this.details.filter((detail) => (payload.symbolId as number[]).includes(detail.symbolId)) } }));
    on(payloadTypes.reconcileReq, () => ({ type: payloadTypes.reconcileRes, payload: { ctidTraderAccountId: ACCOUNT_ID, position: this.positions, order: this.orders } }));
    on(payloadTypes.getTrendbarsReq, (payload) => this.trendbars(payload));
    on(payloadTypes.subscribeSpotsReq, (payload) => {
      for (const id of payload.symbolId as number[]) this.spotIds.add(id);
      return { type: payloadTypes.subscribeSpotsRes, payload: { ctidTraderAccountId: ACCOUNT_ID } };
    });
    on(payloadTypes.unsubscribeSpotsReq, (payload) => {
      for (const id of payload.symbolId as number[]) this.spotIds.delete(id);
      return { type: payloadTypes.unsubscribeSpotsRes, payload: { ctidTraderAccountId: ACCOUNT_ID } };
    });
    on(payloadTypes.subscribeLiveTrendbarReq, (payload) => {
      if (!this.spotIds.has(payload.symbolId as number)) return { type: payloadTypes.oaErrorRes, payload: { errorCode: 'NOT_SUBSCRIBED_TO_SPOTS' } };
      this.liveBars.add(`${payload.symbolId}:${payload.period}`);
      return { type: payloadTypes.subscribeLiveTrendbarRes, payload: { ctidTraderAccountId: ACCOUNT_ID } };
    });
    on(payloadTypes.unsubscribeLiveTrendbarReq, (payload) => {
      this.liveBars.delete(`${payload.symbolId}:${payload.period}`);
      return { type: payloadTypes.unsubscribeLiveTrendbarRes, payload: { ctidTraderAccountId: ACCOUNT_ID } };
    });
    on(payloadTypes.expectedMarginReq, (payload) => ({ type: payloadTypes.expectedMarginRes, payload: {
      ctidTraderAccountId: ACCOUNT_ID, moneyDigits: 2, margin: (payload.volume as number[]).map((volume) => ({ volume, buyMargin: volume / 50, sellMargin: volume / 50 })),
    } }));
    on(payloadTypes.dealListReq, () => ({ type: payloadTypes.dealListRes, payload: { ctidTraderAccountId: ACCOUNT_ID, deal: this.deals, hasMore: false } }));
    on(payloadTypes.orderListReq, () => ({ type: payloadTypes.orderListRes, payload: { ctidTraderAccountId: ACCOUNT_ID, order: this.historyOrders, hasMore: false } }));
    on(payloadTypes.cashFlowHistoryListReq, () => ({ type: payloadTypes.cashFlowHistoryListRes, payload: { ctidTraderAccountId: ACCOUNT_ID, depositWithdraw: [] } }));
    on(payloadTypes.newOrderReq, (payload) => this.newOrder(payload));
    on(payloadTypes.closePositionReq, (payload) => this.closePosition(payload));
  }

  readonly openSocket: OpenCTraderSocket = (url) => {
    const socket = new FakeSocket(this, url);
    this.sockets.push(socket);
    setImmediate(() => socket.emit('open'));
    return socket;
  };

  get socket(): FakeSocket { return this.sockets.at(-1)!; }

  requests(type: PayloadType): Record<string, unknown>[] {
    return this.received.filter((frame) => frame.payloadType === type).map((frame) => frame.payload);
  }

  receive(socket: FakeSocket, frame: Frame): void {
    if (frame.payloadType === payloadTypes.heartbeatEvent) return;
    this.received.push(frame);
    const handler = this.handlers.get(frame.payloadType);
    const result = handler?.(frame.payload, frame);
    const replies = !result ? [] : Array.isArray(result) ? result : [result];
    setImmediate(() => {
      replies.forEach((reply, index) => socket.push(reply.type, reply.payload, index === 0 || reply.isAnswer ? frame.clientMsgId : undefined));
    });
  }

  // Weekday bars of a period between the history bounds.
  barTimes(from: number, to: number, seconds = 300): number[] {
    const times: number[] = [];
    const first = Math.max(Math.ceil(this.historyStart / seconds) * seconds, Math.ceil(from / seconds) * seconds);
    for (let time = first; time <= Math.min(to, this.historyEnd); time += seconds) {
      const day = new Date(time * 1000).getUTCDay();
      if (day !== 0 && day !== 6) times.push(time);
    }
    return times;
  }

  private trendbars(payload: Record<string, unknown>): Reply {
    const from = payload.fromTimestamp as number;
    const to = payload.toTimestamp as number;
    if (to - from > this.maxSpanMs) return { type: payloadTypes.oaErrorRes, payload: { errorCode: 'INCORRECT_BOUNDARIES', description: 'Period is too large' } };
    const count = (payload.count as number | undefined) ?? 5000;
    const all = this.barTimes(Math.ceil(from / 1000), Math.floor(to / 1000), periodSeconds[payload.period as number] ?? 300);
    // cTrader's quirk: one bar over a window reaching the present comes from the window's start.
    const times = count === 1 && to / 1000 >= this.historyEnd ? all.slice(0, 1) : all.slice(-count);
    return { type: payloadTypes.getTrendbarsRes, payload: {
      ctidTraderAccountId: ACCOUNT_ID, period: payload.period, symbolId: payload.symbolId,
      trendbar: times.map((time) => rawTrendbar(time, 1.1, 1.1002, 1.0999, 1.1001, payload.period as number)),
    } };
  }

  // Accepted at once, filled on the next turn, as cTrader does for market orders.
  private newOrder(payload: Record<string, unknown>): Reply[] {
    const orderId = ++this.serial;
    const tradeData = { symbolId: payload.symbolId as number, volume: payload.volume as number, tradeSide: payload.tradeSide as number, openTimestamp: Date.now() };
    const isMarket = payload.orderType === orderKinds.market;
    const order: RawOrder = {
      orderId, tradeData, orderType: payload.orderType as number, orderStatus: orderStatuses.accepted, clientOrderId: payload.clientOrderId as string | undefined,
      ...(payload.limitPrice !== undefined ? { limitPrice: payload.limitPrice as number } : {}), ...(payload.stopPrice !== undefined ? { stopPrice: payload.stopPrice as number } : {}),
      ...(payload.stopLoss !== undefined ? { stopLoss: payload.stopLoss as number } : {}), ...(payload.takeProfit !== undefined ? { takeProfit: payload.takeProfit as number } : {}),
    };
    if (!isMarket) {
      this.orders.push(order);
      return [{ type: payloadTypes.executionEvent, payload: { ctidTraderAccountId: ACCOUNT_ID, executionType: executionTypes.orderAccepted, order } }];
    }
    const positionId = ++this.serial;
    const price = tradeData.tradeSide === tradeSides.buy ? 1.10012 : 1.1001;
    const offset = (relative: unknown, sign: number) => relative === undefined ? undefined : Number((price + sign * (relative as number) / 100_000).toFixed(5));
    const isBuy = tradeData.tradeSide === tradeSides.buy;
    const position: RawPosition = {
      positionId, tradeData, positionStatus: positionStatuses.open, swap: 0, price, moneyDigits: 2, usedMargin: 2_200,
      ...(payload.relativeStopLoss !== undefined ? { stopLoss: offset(payload.relativeStopLoss, isBuy ? -1 : 1) } : {}),
      ...(payload.relativeTakeProfit !== undefined ? { takeProfit: offset(payload.relativeTakeProfit, isBuy ? 1 : -1) } : {}),
    };
    this.positions.push(position);
    const deal = { dealId: ++this.serial, orderId, positionId, volume: tradeData.volume, filledVolume: tradeData.volume, symbolId: tradeData.symbolId, createTimestamp: 1, executionTimestamp: 2, executionPrice: price, tradeSide: tradeData.tradeSide, dealStatus: 2 };
    return [
      { type: payloadTypes.executionEvent, payload: { ctidTraderAccountId: ACCOUNT_ID, executionType: executionTypes.orderAccepted, order, position: { ...position, positionStatus: positionStatuses.created } } },
      { type: payloadTypes.executionEvent, payload: { ctidTraderAccountId: ACCOUNT_ID, executionType: executionTypes.orderFilled, order: { ...order, orderStatus: orderStatuses.filled, executionPrice: price }, position, deal } },
    ];
  }

  private closePosition(payload: Record<string, unknown>): Reply[] {
    const position = this.positions.find((item) => item.positionId === payload.positionId);
    if (!position) return [{ type: payloadTypes.oaErrorRes, payload: { errorCode: 'POSITION_NOT_FOUND', description: 'Position not found' } }];
    const orderId = ++this.serial;
    const isBuy = position.tradeData.tradeSide === tradeSides.buy;
    const tradeData = { ...position.tradeData, tradeSide: isBuy ? tradeSides.sell : tradeSides.buy, volume: payload.volume as number };
    const order: RawOrder = { orderId, tradeData, orderType: orderKinds.market, orderStatus: orderStatuses.accepted, closingOrder: true, positionId: position.positionId };
    const remaining = position.tradeData.volume - (payload.volume as number);
    const after: RawPosition = { ...position, tradeData: { ...position.tradeData, volume: remaining }, positionStatus: remaining > 0 ? positionStatuses.open : positionStatuses.closed };
    this.positions = this.positions.filter((item) => item.positionId !== position.positionId).concat(remaining > 0 ? [after] : []);
    const deal = {
      dealId: ++this.serial, orderId, positionId: position.positionId, volume: payload.volume, filledVolume: payload.volume, symbolId: tradeData.symbolId, createTimestamp: 3, executionTimestamp: 4,
      executionPrice: 1.1005, tradeSide: tradeData.tradeSide, dealStatus: 2, closePositionDetail: { entryPrice: position.price, grossProfit: 380, swap: 0, commission: -50, balance: 1_000_330, moneyDigits: 2 },
    };
    return [
      { type: payloadTypes.executionEvent, payload: { ctidTraderAccountId: ACCOUNT_ID, executionType: executionTypes.orderAccepted, order, position } },
      { type: payloadTypes.executionEvent, payload: { ctidTraderAccountId: ACCOUNT_ID, executionType: executionTypes.orderFilled, order: { ...order, orderStatus: orderStatuses.filled }, position: after, deal } },
    ];
  }
}
