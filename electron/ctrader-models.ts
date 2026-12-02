import type { Account, Bar, Deal, Order, OrderTypeKey, Position, SymbolSpec, Timeframe } from '../shared/protocol';
import { planKlines, type KlinePlan } from './exchange-common';
import {
  cashFlowTypes, orderKinds, orderStatuses, tradeSides, tradingModes, trendbarPeriods,
  type RawAsset, type RawCashFlow, type RawDeal, type RawLightSymbol, type RawOrder, type RawPosition, type RawSymbol, type RawTrader, type RawTrendbar,
} from './ctrader-messages';

// Pure mapping between cTrader Open API entities and the terminal's MT5-shaped models.
// Units: prices in spots and trendbars are integers in 1/100000 of the price; volumes are cents of
// a unit (100000 = 1,000.00 units), so a lot is `lotSize` cents; money is an integer scaled by
// 10^moneyDigits; timestamps are UTC milliseconds, trendbar times UTC minutes.

export const PRICE_SCALE = 100_000;

const periodNames = Object.keys(trendbarPeriods) as (keyof typeof trendbarPeriods)[];

export const trendbarIntervals: Partial<Record<Timeframe, string>> = Object.fromEntries(periodNames.map((name) => [name, name]));

export const trendbarPlan = (timeframe: Timeframe): KlinePlan => planKlines(timeframe, trendbarIntervals, 'cTrader');

export const periodOf = (interval: string): number => {
  const period = trendbarPeriods[interval as keyof typeof trendbarPeriods];
  if (!period) throw new RangeError(`cTrader has no ${interval} trendbars`);
  return period;
};

export const intervalOf = (period: number): string | undefined => periodNames.find((name) => trendbarPeriods[name] === period);

export const priceOf = (relative: number, digits: number) => Number((relative / PRICE_SCALE).toFixed(digits));

export const moneyOf = (value: number | undefined, moneyDigits: number | undefined) => (value ?? 0) / 10 ** (moneyDigits ?? 2);

export function trendbarBar(raw: RawTrendbar, digits: number): Bar {
  const low = raw.low ?? 0;
  return {
    time: (raw.utcTimestampInMinutes ?? 0) * 60,
    open: priceOf(low + (raw.deltaOpen ?? 0), digits),
    high: priceOf(low + (raw.deltaHigh ?? 0), digits),
    low: priceOf(low, digits),
    close: priceOf(low + (raw.deltaClose ?? 0), digits),
    volume: raw.volume,
  };
}

// The figures a symbol's details carry that the terminal needs again later: names and lot size.
export interface SymbolInfo {
  readonly id: number;
  readonly name: string;
  readonly digits: number;
  readonly lotSize: number;
  readonly spec: SymbolSpec;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly minVolume: number;
  readonly stepVolume: number;
}

const tradeModeOf = (detail: RawSymbol) => {
  switch (detail.tradingMode ?? tradingModes.enabled) {
    case tradingModes.enabled: return detail.enableShortSelling === false ? 'Long only' : 'Full access';
    case tradingModes.closeOnlyWithoutPendings: case tradingModes.closeOnly: return 'Close only';
    default: return 'Disabled';
  }
};

// Without a lot size a symbol is traded in units, so a "lot" is one unit.
export function symbolInfo(light: RawLightSymbol, detail: RawSymbol, assets: ReadonlyMap<number, RawAsset>, categoryName: string): SymbolInfo {
  const name = light.symbolName ?? String(light.symbolId);
  const lotSize = detail.lotSize && detail.lotSize > 0 ? detail.lotSize : 100;
  const baseAsset = assets.get(light.baseAssetId ?? -1)?.name ?? '';
  const quoteAsset = assets.get(light.quoteAssetId ?? -1)?.name ?? '';
  const digits = detail.digits;
  const point = 1 / 10 ** digits;
  const minVolume = detail.minVolume ?? lotSize / 100;
  const stepVolume = detail.stepVolume ?? minVolume;
  const isInPoints = detail.distanceSetIn !== 2;
  const spec: SymbolSpec = {
    name,
    path: `cTrader\\${categoryName || 'Other'}\\${name}`,
    tradeMode: tradeModeOf(detail),
    description: light.description ?? name,
    currencyBase: baseAsset,
    currencyProfit: quoteAsset,
    currencyMargin: baseAsset,
    point,
    digits,
    tickSize: point,
    spread: 0,
    swapLong: detail.swapLong ?? 0,
    swapShort: detail.swapShort ?? 0,
    volumeMin: minVolume / lotSize,
    volumeMax: (detail.maxVolume ?? minVolume) / lotSize,
    stopsLevel: isInPoints ? Math.max(detail.slDistance ?? 0, detail.tpDistance ?? 0) : 0,
    volumeStep: stepVolume / lotSize,
    contractSize: lotSize / 100,
    visible: light.enabled !== false,
    isSpreadFloat: true,
  };
  return { id: light.symbolId, name, digits, lotSize, spec, baseAsset, quoteAsset, minVolume, stepVolume };
}

// Lots to protocol volume, refused unless it is a whole number of the symbol's steps at or above
// its minimum: cTrader rejects anything else anyway, and silently rounding would trade another size.
export function volumeOf(lots: number, info: SymbolInfo): number {
  const cents = Math.round(lots * info.lotSize);
  if (!(lots > 0) || cents < info.minVolume) throw new RangeError(`${info.name} needs at least ${info.spec.volumeMin} lots`);
  if (Math.abs(cents / info.stepVolume - Math.round(cents / info.stepVolume)) > 1e-6) throw new RangeError(`${info.name} volume must be a multiple of ${info.spec.volumeStep} lots`);
  return cents;
}

export const lotsOf = (volume: number, info: SymbolInfo | undefined) => volume / (info?.lotSize ?? 100);

const sideOf = (tradeSide: number) => (tradeSide === tradeSides.sell ? 'sell' : 'buy');

export interface AccountIdentity {
  readonly login: number;
  readonly server: string;
  readonly broker: string;
  readonly currency: string;
  readonly tradeMode: Account['tradeMode'];
  readonly isTradeAllowed: boolean;
}

export interface Exposure {
  readonly swap: number;
  readonly profit: number;
  readonly margin: number;
  readonly commission: number;
}

export function accountOf(trader: RawTrader, identity: AccountIdentity, exposure: Exposure): Account {
  const balance = moneyOf(trader.balance, trader.moneyDigits);
  const profit = Math.round(exposure.profit * 100) / 100;
  const equity = Math.round((balance + exposure.profit + exposure.swap + exposure.commission) * 100) / 100;
  const margin = Math.round(exposure.margin * 100) / 100;
  return {
    name: `${identity.broker} ${identity.login}`,
    server: identity.server,
    company: identity.broker,
    currency: identity.currency,
    tradeMode: identity.tradeMode,
    login: identity.login,
    credit: 0,
    margin,
    equity,
    profit,
    balance,
    leverage: (trader.leverageInCents ?? 100) / 100,
    marginFree: Math.round((equity - margin) * 100) / 100,
    marginLevel: margin > 0 ? equity / margin * 100 : 0,
    isHedging: (trader.accountType ?? 0) === 0,
    isEquityLive: true,
    isTradeAllowed: identity.isTradeAllowed,
    utcOffsetSeconds: 0,
  };
}

export function positionOf(raw: RawPosition, info: SymbolInfo | undefined, profit: number, priceCurrent: number): Position {
  const digits = info?.digits ?? 5;
  return {
    side: sideOf(raw.tradeData.tradeSide),
    symbol: info?.name ?? String(raw.tradeData.symbolId),
    comment: raw.tradeData.comment ?? raw.tradeData.label ?? '',
    sl: raw.stopLoss ?? 0,
    tp: raw.takeProfit ?? 0,
    swap: moneyOf(raw.swap, raw.moneyDigits),
    time: raw.tradeData.openTimestamp ?? 0,
    magic: 0,
    ticket: raw.positionId,
    volume: lotsOf(raw.tradeData.volume, info),
    profit: Math.round(profit * 100) / 100,
    priceOpen: Number((raw.price ?? 0).toFixed(digits)),
    priceCurrent,
  };
}

const orderStates: Record<number, number> = { [orderStatuses.accepted]: 1, [orderStatuses.filled]: 4, [orderStatuses.rejected]: 5, [orderStatuses.expired]: 6, [orderStatuses.cancelled]: 2 };

export function orderTypeOf(raw: RawOrder): OrderTypeKey {
  const side = sideOf(raw.tradeData.tradeSide);
  switch (raw.orderType) {
    case orderKinds.limit: return `${side}Limit`;
    case orderKinds.stop: return `${side}Stop`;
    case orderKinds.stopLimit: return `${side}StopLimit`;
    default: return side;
  }
}

// A stop-limit order's limit is its stop price moved by the allowed slippage, against the trader.
export function stopLimitOf(raw: RawOrder, digits: number): number | undefined {
  if (raw.orderType !== orderKinds.stopLimit || raw.stopPrice === undefined) return undefined;
  const distance = (raw.slippageInPoints ?? 0) / 10 ** digits;
  return Number((raw.tradeData.tradeSide === tradeSides.buy ? raw.stopPrice + distance : raw.stopPrice - distance).toFixed(digits));
}

export function orderOf(raw: RawOrder, info: SymbolInfo | undefined, priceCurrent = 0): Order {
  const isOpen = raw.orderStatus === orderStatuses.accepted;
  const volume = lotsOf(raw.tradeData.volume, info);
  const stoplimit = stopLimitOf(raw, info?.digits ?? 5);
  return {
    type: orderTypeOf(raw),
    symbol: info?.name ?? String(raw.tradeData.symbolId),
    comment: raw.tradeData.comment ?? raw.tradeData.label ?? '',
    sl: raw.stopLoss ?? 0,
    tp: raw.takeProfit ?? 0,
    time: raw.tradeData.openTimestamp ?? raw.utcLastUpdateTimestamp ?? 0,
    state: orderStates[raw.orderStatus] ?? 0,
    ticket: raw.orderId,
    volume: isOpen ? volume - lotsOf(raw.executedVolume ?? 0, info) : volume,
    timeDone: isOpen ? 0 : raw.utcLastUpdateTimestamp ?? 0,
    priceOpen: raw.orderType === orderKinds.limit ? raw.limitPrice ?? 0 : raw.stopPrice ?? raw.limitPrice ?? raw.executionPrice ?? 0,
    expiration: raw.expirationTimestamp ? Math.floor(raw.expirationTimestamp / 1000) : 0,
    positionId: raw.positionId ?? 0,
    priceCurrent,
    volumeInitial: volume,
    ...(stoplimit !== undefined ? { stoplimit } : {}),
  };
}

// Only executed deals belong in history; a rejected one moved nothing.
export const isExecuted = (raw: RawDeal) => raw.filledVolume > 0;

export function dealOf(raw: RawDeal, info: SymbolInfo | undefined): Deal {
  const close = raw.closePositionDetail;
  const digits = close?.moneyDigits ?? raw.moneyDigits;
  return {
    type: sideOf(raw.tradeSide),
    entry: close ? 'out' : 'in',
    symbol: info?.name ?? String(raw.symbolId),
    comment: raw.comment ?? raw.label ?? '',
    fee: -moneyOf(close?.pnlConversionFee, digits),
    swap: moneyOf(close?.swap, digits),
    time: raw.executionTimestamp,
    order: raw.orderId,
    price: raw.executionPrice ?? 0,
    ticket: raw.dealId,
    volume: lotsOf(raw.filledVolume, info),
    profit: moneyOf(close?.grossProfit, digits),
    positionId: raw.positionId,
    commission: moneyOf(raw.commission, raw.moneyDigits),
  };
}

// Deposits and withdrawals, as MT5 shows them: balance deals.
export function cashFlowOf(raw: RawCashFlow): Deal {
  const amount = Math.abs(moneyOf(raw.delta, raw.moneyDigits));
  return {
    type: 'balance',
    entry: 'in',
    symbol: '',
    comment: raw.externalNote ?? (raw.operationType === cashFlowTypes.withdraw ? 'Withdrawal' : 'Deposit'),
    fee: 0,
    swap: 0,
    time: raw.changeBalanceTimestamp,
    order: 0,
    price: 0,
    ticket: raw.balanceHistoryId,
    volume: 0,
    profit: raw.operationType === cashFlowTypes.withdraw ? -amount : amount,
    positionId: 0,
    commission: 0,
  };
}

// Callers such as the copier read MT5 trade return codes, so cTrader's are reported as the nearest.
const retcodes: Record<string, number> = {
  NOT_ENOUGH_MONEY: 10019,
  TRADING_BAD_VOLUME: 10014,
  TRADING_BAD_PRICES: 10015,
  TRADING_BAD_STOPS: 10016,
  PROTECTION_IS_TOO_CLOSE_TO_MARKET: 10016,
  TRADING_BAD_EXPIRATION_DATE: 10022,
  MARKET_CLOSED: 10018,
  SYMBOL_HAS_HOLIDAY: 10018,
  NO_QUOTES: 10021,
  TRADING_DISABLED: 10017,
  TRADING_NOT_ALLOWED: 10017,
  SHORT_SELLING_NOT_ALLOWED: 10017,
  TOO_MANY_POSITIONS: 10040,
  REQUEST_FREQUENCY_EXCEEDED: 10024,
  BLOCKED_PAYLOAD_TYPE: 10024,
  POSITION_NOT_FOUND: 10036,
  POSITION_NOT_OPEN: 10036,
  ORDER_NOT_FOUND: 10013,
  POSITION_LOCKED: 10013,
  PENDING_EXECUTION: 10013,
};

export const retcodeOf = (code: string | undefined): number => (code ? retcodes[code] : undefined) ?? 10006;
