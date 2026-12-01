import { decode, encode, field, type Schema } from './ctrader-proto';

// The cTrader Open API messages OpenTerm5 sends and reads, transcribed from Spotware's
// openapi-proto-messages (OpenApiMessages.proto, OpenApiModelMessages.proto). Field numbers must
// match those files exactly; fields the app never reads are left out and skipped when decoding.

export const payloadTypes = {
  protoMessage: 5,
  errorRes: 50,
  heartbeatEvent: 51,
  applicationAuthReq: 2100,
  applicationAuthRes: 2101,
  accountAuthReq: 2102,
  accountAuthRes: 2103,
  newOrderReq: 2106,
  trailingStopChangedEvent: 2107,
  cancelOrderReq: 2108,
  amendOrderReq: 2109,
  amendPositionStopsReq: 2110,
  closePositionReq: 2111,
  assetListReq: 2112,
  assetListRes: 2113,
  symbolsListReq: 2114,
  symbolsListRes: 2115,
  symbolByIdReq: 2116,
  symbolByIdRes: 2117,
  symbolChangedEvent: 2120,
  traderReq: 2121,
  traderRes: 2122,
  traderUpdateEvent: 2123,
  reconcileReq: 2124,
  reconcileRes: 2125,
  executionEvent: 2126,
  subscribeSpotsReq: 2127,
  subscribeSpotsRes: 2128,
  unsubscribeSpotsReq: 2129,
  unsubscribeSpotsRes: 2130,
  spotEvent: 2131,
  orderErrorEvent: 2132,
  dealListReq: 2133,
  dealListRes: 2134,
  subscribeLiveTrendbarReq: 2135,
  unsubscribeLiveTrendbarReq: 2136,
  getTrendbarsReq: 2137,
  getTrendbarsRes: 2138,
  expectedMarginReq: 2139,
  expectedMarginRes: 2140,
  marginChangedEvent: 2141,
  oaErrorRes: 2142,
  cashFlowHistoryListReq: 2143,
  cashFlowHistoryListRes: 2144,
  accountsTokenInvalidatedEvent: 2147,
  clientDisconnectEvent: 2148,
  accountListReq: 2149,
  accountListRes: 2150,
  symbolCategoryReq: 2160,
  symbolCategoryRes: 2161,
  accountLogoutReq: 2162,
  accountLogoutRes: 2163,
  accountDisconnectEvent: 2164,
  subscribeLiveTrendbarRes: 2165,
  unsubscribeLiveTrendbarRes: 2166,
  refreshTokenReq: 2173,
  refreshTokenRes: 2174,
  orderListReq: 2175,
  orderListRes: 2176,
} as const;

export type PayloadType = (typeof payloadTypes)[keyof typeof payloadTypes];

export const tradeSides = { buy: 1, sell: 2 } as const;
export const orderKinds = { market: 1, limit: 2, stop: 3, protection: 4, marketRange: 5, stopLimit: 6 } as const;
export const timesInForce = { goodTillDate: 1, goodTillCancel: 2, immediateOrCancel: 3, fillOrKill: 4, marketOnOpen: 5 } as const;
export const orderStatuses = { accepted: 1, filled: 2, rejected: 3, expired: 4, cancelled: 5 } as const;
export const positionStatuses = { open: 1, closed: 2, created: 3, error: 4 } as const;
export const dealStatuses = { filled: 2, partiallyFilled: 3, rejected: 4, internallyRejected: 5, error: 6, missed: 7 } as const;
export const accessRights = { full: 0, closeOnly: 1, noTrading: 2, noLogin: 3 } as const;
export const accountTypes = { hedged: 0, netted: 1, spreadBetting: 2 } as const;
export const tradingModes = { enabled: 0, closeOnlyWithoutPendings: 1, disabledWithPendings: 2, closeOnly: 3 } as const;
export const permissionScopes = { view: 0, trade: 1 } as const;
export const executionTypes = {
  orderAccepted: 2, orderFilled: 3, orderReplaced: 4, orderCancelled: 5, orderExpired: 6, orderRejected: 7,
  orderCancelRejected: 8, swap: 9, depositWithdraw: 10, orderPartialFill: 11, bonusDepositWithdraw: 12,
} as const;
export const cashFlowTypes = { deposit: 0, withdraw: 1 } as const;

// Every native cTrader trendbar period, keyed by the terminal's timeframe label.
export const trendbarPeriods = { M1: 1, M2: 2, M3: 3, M4: 4, M5: 5, M10: 6, M15: 7, M30: 8, H1: 9, H4: 10, H12: 11, D1: 12, W1: 13, MN1: 14 } as const;

const account = field(2, 'int64');

const protoMessage: Schema = { payloadType: field(1, 'uint32'), payload: field(2, 'bytes'), clientMsgId: field(3, 'string') };
const trendbar: Schema = { volume: field(3, 'int64'), period: field(4, 'enum'), low: field(5, 'int64'), deltaOpen: field(6, 'uint64'), deltaClose: field(7, 'uint64'), deltaHigh: field(8, 'uint64'), utcTimestampInMinutes: field(9, 'uint32') };
const asset: Schema = { assetId: field(1, 'int64'), name: field(2, 'string'), displayName: field(3, 'string'), digits: field(4, 'int32') };
const category: Schema = { id: field(1, 'int64'), assetClassId: field(2, 'int64'), name: field(3, 'string'), sortingNumber: field(4, 'double') };
const lightSymbol: Schema = {
  symbolId: field(1, 'int64'), symbolName: field(2, 'string'), enabled: field(3, 'bool'), baseAssetId: field(4, 'int64'), quoteAssetId: field(5, 'int64'),
  symbolCategoryId: field(6, 'int64'), description: field(7, 'string'), sortingNumber: field(8, 'double'),
};
const interval: Schema = { startSecond: field(3, 'uint32'), endSecond: field(4, 'uint32') };
const symbol: Schema = {
  symbolId: field(1, 'int64'), digits: field(2, 'int32'), pipPosition: field(3, 'int32'), enableShortSelling: field(4, 'bool'), swapLong: field(7, 'double'),
  swapShort: field(8, 'double'), maxVolume: field(9, 'int64'), minVolume: field(10, 'int64'), stepVolume: field(11, 'int64'), schedule: field(13, interval, true),
  slDistance: field(16, 'uint32'), tpDistance: field(17, 'uint32'), distanceSetIn: field(20, 'enum'), scheduleTimeZone: field(26, 'string'), tradingMode: field(27, 'enum'),
  swapCalculationType: field(29, 'enum'), lotSize: field(30, 'int64'), measurementUnits: field(40, 'string'),
};
const trader: Schema = {
  ctidTraderAccountId: field(1, 'int64'), balance: field(2, 'int64'), balanceVersion: field(3, 'int64'), accessRights: field(7, 'enum'), depositAssetId: field(8, 'int64'),
  swapFree: field(9, 'bool'), leverageInCents: field(10, 'uint32'), maxLeverage: field(12, 'uint32'), traderLogin: field(14, 'int64'), accountType: field(15, 'enum'),
  brokerName: field(16, 'string'), registrationTimestamp: field(17, 'int64'), isLimitedRisk: field(18, 'bool'), moneyDigits: field(20, 'uint32'),
};
const tradeData: Schema = {
  symbolId: field(1, 'int64'), volume: field(2, 'int64'), tradeSide: field(3, 'enum'), openTimestamp: field(4, 'int64'), label: field(5, 'string'),
  guaranteedStopLoss: field(6, 'bool'), comment: field(7, 'string'), closeTimestamp: field(9, 'uint64'),
};
const position: Schema = {
  positionId: field(1, 'int64'), tradeData: field(2, tradeData), positionStatus: field(3, 'enum'), swap: field(4, 'int64'), price: field(5, 'double'),
  stopLoss: field(6, 'double'), takeProfit: field(7, 'double'), utcLastUpdateTimestamp: field(8, 'int64'), commission: field(9, 'int64'), marginRate: field(10, 'double'),
  guaranteedStopLoss: field(12, 'bool'), usedMargin: field(13, 'uint64'), moneyDigits: field(15, 'uint32'), trailingStopLoss: field(16, 'bool'),
};
const order: Schema = {
  orderId: field(1, 'int64'), tradeData: field(2, tradeData), orderType: field(3, 'enum'), orderStatus: field(4, 'enum'), expirationTimestamp: field(6, 'int64'),
  executionPrice: field(7, 'double'), executedVolume: field(8, 'int64'), utcLastUpdateTimestamp: field(9, 'int64'), slippageInPoints: field(11, 'int64'),
  closingOrder: field(12, 'bool'), limitPrice: field(13, 'double'), stopPrice: field(14, 'double'), stopLoss: field(15, 'double'), takeProfit: field(16, 'double'),
  clientOrderId: field(17, 'string'), timeInForce: field(18, 'enum'), positionId: field(19, 'int64'), relativeStopLoss: field(20, 'int64'),
  relativeTakeProfit: field(21, 'int64'), isStopOut: field(22, 'bool'), trailingStopLoss: field(23, 'bool'),
};
const closeDetail: Schema = {
  entryPrice: field(1, 'double'), grossProfit: field(2, 'int64'), swap: field(3, 'int64'), commission: field(4, 'int64'), balance: field(5, 'int64'),
  quoteToDepositConversionRate: field(6, 'double'), closedVolume: field(7, 'int64'), moneyDigits: field(9, 'uint32'), pnlConversionFee: field(10, 'int64'),
};
const deal: Schema = {
  dealId: field(1, 'int64'), orderId: field(2, 'int64'), positionId: field(3, 'int64'), volume: field(4, 'int64'), filledVolume: field(5, 'int64'),
  symbolId: field(6, 'int64'), createTimestamp: field(7, 'int64'), executionTimestamp: field(8, 'int64'), executionPrice: field(10, 'double'),
  tradeSide: field(11, 'enum'), dealStatus: field(12, 'enum'), commission: field(14, 'int64'), closePositionDetail: field(16, closeDetail),
  moneyDigits: field(17, 'uint32'), label: field(18, 'string'), comment: field(19, 'string'), rejectReason: field(20, 'string'),
};
const depositWithdraw: Schema = {
  operationType: field(1, 'enum'), balanceHistoryId: field(2, 'int64'), balance: field(3, 'int64'), delta: field(4, 'int64'),
  changeBalanceTimestamp: field(5, 'int64'), externalNote: field(6, 'string'), moneyDigits: field(9, 'uint32'),
};
const traderAccount: Schema = { ctidTraderAccountId: field(1, 'uint64'), isLive: field(2, 'bool'), traderLogin: field(3, 'int64'), brokerTitleShort: field(6, 'string') };
const expectedMargin: Schema = { volume: field(1, 'int64'), buyMargin: field(2, 'int64'), sellMargin: field(3, 'int64') };

// The body of each payload type, without the payloadType field every message repeats as field 1.
export const schemas: Partial<Record<PayloadType, Schema>> = {
  [payloadTypes.errorRes]: { errorCode: field(2, 'string'), description: field(3, 'string'), maintenanceEndTimestamp: field(4, 'uint64') },
  [payloadTypes.heartbeatEvent]: {},
  [payloadTypes.applicationAuthReq]: { clientId: field(2, 'string'), clientSecret: field(3, 'string') },
  [payloadTypes.applicationAuthRes]: {},
  [payloadTypes.accountAuthReq]: { ctidTraderAccountId: account, accessToken: field(3, 'string') },
  [payloadTypes.accountAuthRes]: { ctidTraderAccountId: account },
  [payloadTypes.newOrderReq]: {
    ctidTraderAccountId: account, symbolId: field(3, 'int64'), orderType: field(4, 'enum'), tradeSide: field(5, 'enum'), volume: field(6, 'int64'),
    limitPrice: field(7, 'double'), stopPrice: field(8, 'double'), timeInForce: field(9, 'enum'), expirationTimestamp: field(10, 'int64'),
    stopLoss: field(11, 'double'), takeProfit: field(12, 'double'), comment: field(13, 'string'), slippageInPoints: field(15, 'int32'), label: field(16, 'string'),
    positionId: field(17, 'int64'), clientOrderId: field(18, 'string'), relativeStopLoss: field(19, 'int64'), relativeTakeProfit: field(20, 'int64'),
  },
  [payloadTypes.trailingStopChangedEvent]: { ctidTraderAccountId: account, positionId: field(3, 'int64'), orderId: field(4, 'int64'), stopPrice: field(5, 'double'), utcLastUpdateTimestamp: field(6, 'int64') },
  [payloadTypes.cancelOrderReq]: { ctidTraderAccountId: account, orderId: field(3, 'int64') },
  [payloadTypes.amendOrderReq]: {
    ctidTraderAccountId: account, orderId: field(3, 'int64'), volume: field(4, 'int64'), limitPrice: field(5, 'double'), stopPrice: field(6, 'double'),
    expirationTimestamp: field(7, 'int64'), stopLoss: field(8, 'double'), takeProfit: field(9, 'double'), slippageInPoints: field(10, 'int32'),
  },
  [payloadTypes.amendPositionStopsReq]: { ctidTraderAccountId: account, positionId: field(3, 'int64'), stopLoss: field(4, 'double'), takeProfit: field(5, 'double') },
  [payloadTypes.closePositionReq]: { ctidTraderAccountId: account, positionId: field(3, 'int64'), volume: field(4, 'int64') },
  [payloadTypes.assetListReq]: { ctidTraderAccountId: account },
  [payloadTypes.assetListRes]: { ctidTraderAccountId: account, asset: field(3, asset, true) },
  [payloadTypes.symbolsListReq]: { ctidTraderAccountId: account, includeArchivedSymbols: field(3, 'bool') },
  [payloadTypes.symbolsListRes]: { ctidTraderAccountId: account, symbol: field(3, lightSymbol, true) },
  [payloadTypes.symbolByIdReq]: { ctidTraderAccountId: account, symbolId: field(3, 'int64', true) },
  [payloadTypes.symbolByIdRes]: { ctidTraderAccountId: account, symbol: field(3, symbol, true) },
  [payloadTypes.symbolChangedEvent]: { ctidTraderAccountId: account, symbolId: field(3, 'int64', true) },
  [payloadTypes.traderReq]: { ctidTraderAccountId: account },
  [payloadTypes.traderRes]: { ctidTraderAccountId: account, trader: field(3, trader) },
  [payloadTypes.traderUpdateEvent]: { ctidTraderAccountId: account, trader: field(3, trader) },
  [payloadTypes.reconcileReq]: { ctidTraderAccountId: account },
  [payloadTypes.reconcileRes]: { ctidTraderAccountId: account, position: field(3, position, true), order: field(4, order, true) },
  [payloadTypes.executionEvent]: {
    ctidTraderAccountId: account, executionType: field(3, 'enum'), position: field(4, position), order: field(5, order), deal: field(6, deal),
    depositWithdraw: field(8, depositWithdraw), errorCode: field(9, 'string'), isServerEvent: field(10, 'bool'),
  },
  [payloadTypes.subscribeSpotsReq]: { ctidTraderAccountId: account, symbolId: field(3, 'int64', true), subscribeToSpotTimestamp: field(4, 'bool') },
  [payloadTypes.subscribeSpotsRes]: { ctidTraderAccountId: account },
  [payloadTypes.unsubscribeSpotsReq]: { ctidTraderAccountId: account, symbolId: field(3, 'int64', true) },
  [payloadTypes.unsubscribeSpotsRes]: { ctidTraderAccountId: account },
  [payloadTypes.spotEvent]: {
    ctidTraderAccountId: account, symbolId: field(3, 'int64'), bid: field(4, 'uint64'), ask: field(5, 'uint64'), trendbar: field(6, trendbar, true),
    sessionClose: field(7, 'uint64'), timestamp: field(8, 'int64'),
  },
  [payloadTypes.orderErrorEvent]: { ctidTraderAccountId: field(5, 'int64'), errorCode: field(2, 'string'), orderId: field(3, 'int64'), positionId: field(6, 'int64'), description: field(7, 'string') },
  [payloadTypes.dealListReq]: { ctidTraderAccountId: account, fromTimestamp: field(3, 'int64'), toTimestamp: field(4, 'int64'), maxRows: field(5, 'int32') },
  [payloadTypes.dealListRes]: { ctidTraderAccountId: account, deal: field(3, deal, true), hasMore: field(4, 'bool') },
  [payloadTypes.subscribeLiveTrendbarReq]: { ctidTraderAccountId: account, period: field(3, 'enum'), symbolId: field(4, 'int64') },
  [payloadTypes.subscribeLiveTrendbarRes]: { ctidTraderAccountId: account },
  [payloadTypes.unsubscribeLiveTrendbarReq]: { ctidTraderAccountId: account, period: field(3, 'enum'), symbolId: field(4, 'int64') },
  [payloadTypes.unsubscribeLiveTrendbarRes]: { ctidTraderAccountId: account },
  [payloadTypes.getTrendbarsReq]: {
    ctidTraderAccountId: account, fromTimestamp: field(3, 'int64'), toTimestamp: field(4, 'int64'), period: field(5, 'enum'), symbolId: field(6, 'int64'), count: field(7, 'uint32'),
  },
  [payloadTypes.getTrendbarsRes]: { ctidTraderAccountId: account, period: field(3, 'enum'), trendbar: field(5, trendbar, true), symbolId: field(6, 'int64'), hasMore: field(7, 'bool') },
  [payloadTypes.expectedMarginReq]: { ctidTraderAccountId: account, symbolId: field(3, 'int64'), volume: field(4, 'int64', true) },
  [payloadTypes.expectedMarginRes]: { ctidTraderAccountId: account, margin: field(3, expectedMargin, true), moneyDigits: field(4, 'uint32') },
  [payloadTypes.marginChangedEvent]: { ctidTraderAccountId: account, positionId: field(3, 'uint64'), usedMargin: field(4, 'uint64'), moneyDigits: field(5, 'uint32') },
  [payloadTypes.oaErrorRes]: {
    ctidTraderAccountId: account, errorCode: field(3, 'string'), description: field(4, 'string'), maintenanceEndTimestamp: field(5, 'int64'), retryAfter: field(6, 'uint64'),
  },
  [payloadTypes.cashFlowHistoryListReq]: { ctidTraderAccountId: account, fromTimestamp: field(3, 'int64'), toTimestamp: field(4, 'int64') },
  [payloadTypes.cashFlowHistoryListRes]: { ctidTraderAccountId: account, depositWithdraw: field(3, depositWithdraw, true) },
  [payloadTypes.accountsTokenInvalidatedEvent]: { ctidTraderAccountIds: field(2, 'int64', true), reason: field(3, 'string') },
  [payloadTypes.clientDisconnectEvent]: { reason: field(2, 'string') },
  [payloadTypes.accountListReq]: { accessToken: field(2, 'string') },
  [payloadTypes.accountListRes]: { accessToken: field(2, 'string'), permissionScope: field(3, 'enum'), ctidTraderAccount: field(4, traderAccount, true) },
  [payloadTypes.symbolCategoryReq]: { ctidTraderAccountId: account },
  [payloadTypes.symbolCategoryRes]: { ctidTraderAccountId: account, symbolCategory: field(3, category, true) },
  [payloadTypes.accountLogoutReq]: { ctidTraderAccountId: account },
  [payloadTypes.accountLogoutRes]: { ctidTraderAccountId: account },
  [payloadTypes.accountDisconnectEvent]: { ctidTraderAccountId: account },
  [payloadTypes.refreshTokenReq]: { refreshToken: field(2, 'string') },
  [payloadTypes.refreshTokenRes]: { accessToken: field(2, 'string'), tokenType: field(3, 'string'), expiresIn: field(4, 'int64'), refreshToken: field(5, 'string') },
  [payloadTypes.orderListReq]: { ctidTraderAccountId: account, fromTimestamp: field(3, 'int64'), toTimestamp: field(4, 'int64') },
  [payloadTypes.orderListRes]: { ctidTraderAccountId: account, order: field(3, order, true), hasMore: field(4, 'bool') },
};

export interface Frame {
  readonly payloadType: number;
  readonly payload: Record<string, unknown>;
  readonly clientMsgId?: string;
}

const schemaOf = (payloadType: number): Schema | undefined => schemas[payloadType as PayloadType];

export function encodeFrame(payloadType: PayloadType, payload: Readonly<Record<string, unknown>>, clientMsgId?: string): Uint8Array {
  const schema = schemaOf(payloadType);
  if (!schema) throw new Error(`cTrader message ${payloadType} has no schema`);
  return encode(protoMessage, { payloadType, payload: encode(schema, payload), clientMsgId });
}

// A payload type without a schema comes back with an empty payload, so new server events are ignored
// rather than breaking the connection.
export function decodeFrame(bytes: Uint8Array): Frame {
  const envelope = decode(protoMessage, bytes);
  const payloadType = envelope.payloadType as number | undefined;
  if (payloadType === undefined) throw new Error('A cTrader message has no payload type');
  const schema = schemaOf(payloadType);
  const body = envelope.payload as Uint8Array | undefined;
  const payload = schema && body ? decode(schema, body) : {};
  return { payloadType, payload, ...(typeof envelope.clientMsgId === 'string' ? { clientMsgId: envelope.clientMsgId } : {}) };
}

export interface RawTrendbar {
  readonly volume: number;
  readonly period?: number;
  readonly low?: number;
  readonly deltaOpen?: number;
  readonly deltaHigh?: number;
  readonly deltaClose?: number;
  readonly utcTimestampInMinutes?: number;
}

export interface RawAsset {
  readonly assetId: number;
  readonly name: string;
  readonly digits?: number;
  readonly displayName?: string;
}

export interface RawCategory {
  readonly id: number;
  readonly name: string;
  readonly assetClassId: number;
}

export interface RawLightSymbol {
  readonly symbolId: number;
  readonly enabled?: boolean;
  readonly symbolName?: string;
  readonly description?: string;
  readonly baseAssetId?: number;
  readonly quoteAssetId?: number;
  readonly sortingNumber?: number;
  readonly symbolCategoryId?: number;
}

export interface RawSymbol {
  readonly digits: number;
  readonly symbolId: number;
  readonly lotSize?: number;
  readonly swapLong?: number;
  readonly swapShort?: number;
  readonly maxVolume?: number;
  readonly minVolume?: number;
  readonly stepVolume?: number;
  readonly slDistance?: number;
  readonly tpDistance?: number;
  readonly pipPosition: number;
  readonly tradingMode?: number;
  readonly distanceSetIn?: number;
  readonly measurementUnits?: string;
  readonly scheduleTimeZone?: string;
  readonly enableShortSelling?: boolean;
  readonly schedule: readonly { startSecond: number; endSecond: number }[];
}

export interface RawTrader {
  readonly balance: number;
  readonly swapFree?: boolean;
  readonly brokerName?: string;
  readonly traderLogin?: number;
  readonly accountType?: number;
  readonly moneyDigits?: number;
  readonly accessRights?: number;
  readonly maxLeverage?: number;
  readonly isLimitedRisk?: boolean;
  readonly depositAssetId: number;
  readonly balanceVersion?: number;
  readonly leverageInCents?: number;
  readonly ctidTraderAccountId: number;
  readonly registrationTimestamp?: number;
}

export interface RawTradeData {
  readonly label?: string;
  readonly volume: number;
  readonly comment?: string;
  readonly symbolId: number;
  readonly tradeSide: number;
  readonly openTimestamp?: number;
  readonly closeTimestamp?: number;
  readonly guaranteedStopLoss?: boolean;
}

export interface RawPosition {
  readonly swap: number;
  readonly price?: number;
  readonly stopLoss?: number;
  readonly tradeData: RawTradeData;
  readonly commission?: number;
  readonly marginRate?: number;
  readonly takeProfit?: number;
  readonly positionId: number;
  readonly usedMargin?: number;
  readonly moneyDigits?: number;
  readonly positionStatus: number;
  readonly trailingStopLoss?: boolean;
  readonly guaranteedStopLoss?: boolean;
  readonly utcLastUpdateTimestamp?: number;
}

export interface RawOrder {
  readonly orderId: number;
  readonly stopLoss?: number;
  readonly tradeData: RawTradeData;
  readonly orderType: number;
  readonly stopPrice?: number;
  readonly takeProfit?: number;
  readonly limitPrice?: number;
  readonly positionId?: number;
  readonly isStopOut?: boolean;
  readonly orderStatus: number;
  readonly timeInForce?: number;
  readonly closingOrder?: boolean;
  readonly clientOrderId?: string;
  readonly executionPrice?: number;
  readonly executedVolume?: number;
  readonly relativeStopLoss?: number;
  readonly trailingStopLoss?: boolean;
  readonly slippageInPoints?: number;
  readonly relativeTakeProfit?: number;
  readonly expirationTimestamp?: number;
  readonly utcLastUpdateTimestamp?: number;
}

export interface RawCloseDetail {
  readonly swap: number;
  readonly balance: number;
  readonly entryPrice: number;
  readonly commission: number;
  readonly grossProfit: number;
  readonly moneyDigits?: number;
  readonly closedVolume?: number;
  readonly pnlConversionFee?: number;
  readonly quoteToDepositConversionRate?: number;
}

export interface RawDeal {
  readonly label?: string;
  readonly dealId: number;
  readonly volume: number;
  readonly comment?: string;
  readonly orderId: number;
  readonly symbolId: number;
  readonly tradeSide: number;
  readonly commission?: number;
  readonly positionId: number;
  readonly dealStatus: number;
  readonly moneyDigits?: number;
  readonly rejectReason?: string;
  readonly filledVolume: number;
  readonly executionPrice?: number;
  readonly createTimestamp: number;
  readonly executionTimestamp: number;
  readonly closePositionDetail?: RawCloseDetail;
}

export interface RawCashFlow {
  readonly delta: number;
  readonly balance: number;
  readonly moneyDigits?: number;
  readonly externalNote?: string;
  readonly operationType: number;
  readonly balanceHistoryId: number;
  readonly changeBalanceTimestamp: number;
}

export interface RawExecution {
  readonly deal?: RawDeal;
  readonly order?: RawOrder;
  readonly position?: RawPosition;
  readonly errorCode?: string;
  readonly executionType: number;
  readonly isServerEvent?: boolean;
  readonly depositWithdraw?: RawCashFlow;
}

export interface RawSpot {
  readonly bid?: number;
  readonly ask?: number;
  readonly symbolId: number;
  readonly trendbar: readonly RawTrendbar[];
  readonly timestamp?: number;
}

export interface RawTraderAccount {
  readonly isLive?: boolean;
  readonly traderLogin?: number;
  readonly brokerTitleShort?: string;
  readonly ctidTraderAccountId: number;
}

export interface RawError {
  readonly errorCode: string;
  readonly retryAfter?: number;
  readonly description?: string;
  readonly maintenanceEndTimestamp?: number;
}
