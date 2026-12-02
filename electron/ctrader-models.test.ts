import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cashFlowTypes, orderKinds, orderStatuses, tradeSides, tradingModes, type RawAsset, type RawOrder } from './ctrader-messages';
import { cashFlowOf, dealOf, orderOf, retcodeOf, symbolInfo, trendbarBar, trendbarPlan, volumeOf } from './ctrader-models';

const assets = new Map<number, RawAsset>([[1, { assetId: 1, name: 'EUR' }], [2, { assetId: 2, name: 'USD' }], [3, { assetId: 3, name: 'JPY' }]]);
const eurusd = symbolInfo(
  { symbolId: 1, symbolName: 'EURUSD', enabled: true, baseAssetId: 1, quoteAssetId: 2, description: 'Euro vs US Dollar' },
  { symbolId: 1, digits: 5, pipPosition: 4, lotSize: 10_000_000, minVolume: 100_000, maxVolume: 1_000_000_000, stepVolume: 100_000, swapLong: -7.1, swapShort: 2.3, slDistance: 3, schedule: [] },
  assets, 'Forex Majors',
);

test('symbols take lots from the lot size and currencies from their assets', () => {
  const { spec } = eurusd;
  assert.deepEqual([spec.name, spec.path, spec.currencyBase, spec.currencyProfit, spec.currencyMargin], ['EURUSD', 'cTrader\\Forex Majors\\EURUSD', 'EUR', 'USD', 'EUR']);
  assert.deepEqual([spec.digits, spec.point, spec.tickSize, spec.contractSize], [5, 1e-5, 1e-5, 100_000]);
  assert.deepEqual([spec.volumeMin, spec.volumeMax, spec.volumeStep, spec.stopsLevel], [0.01, 100, 0.01, 3]);
  assert.equal(spec.tradeMode, 'Full access');
});

test('trading modes read as MT5 trade modes', () => {
  const detail = { symbolId: 2, digits: 3, pipPosition: 2, schedule: [] };
  const light = { symbolId: 2, symbolName: 'USDJPY', baseAssetId: 2, quoteAssetId: 3 };
  assert.equal(symbolInfo(light, { ...detail, tradingMode: tradingModes.closeOnly }, assets, '').spec.tradeMode, 'Close only');
  assert.equal(symbolInfo(light, { ...detail, tradingMode: tradingModes.disabledWithPendings }, assets, '').spec.tradeMode, 'Disabled');
  assert.equal(symbolInfo(light, { ...detail, enableShortSelling: false }, assets, '').spec.path, 'cTrader\\Other\\USDJPY');
});

test('volumes must be whole steps at or above the minimum', () => {
  assert.equal(volumeOf(0.01, eurusd), 100_000);
  assert.equal(volumeOf(1.25, eurusd), 12_500_000);
  assert.throws(() => volumeOf(0.005, eurusd), /at least 0.01 lots/);
  assert.throws(() => volumeOf(0.015, eurusd), /multiple of 0.01/);
});

test('trendbars are low plus deltas in 1/100000, timed in UTC minutes', () => {
  const bar = trendbarBar({ volume: 311, low: 108_123, deltaOpen: 12, deltaHigh: 40, deltaClose: 7, utcTimestampInMinutes: 29_412_345 }, 5);
  assert.deepEqual(bar, { time: 29_412_345 * 60, open: 1.08135, high: 1.08163, low: 1.08123, close: 1.0813, volume: 311 });
  assert.deepEqual(trendbarBar({ volume: 1, low: 15_312_300, deltaHigh: 4_500, utcTimestampInMinutes: 1 }, 3), { time: 60, open: 153.123, high: 153.168, low: 153.123, close: 153.123, volume: 1 });
});

test('native periods are fetched directly and the rest are built from the largest that divides them', () => {
  assert.deepEqual(trendbarPlan('M5'), { interval: 'M5', seconds: 300, sourceSeconds: 300, isAggregated: false });
  assert.deepEqual(trendbarPlan('H2'), { interval: 'H1', seconds: 7200, sourceSeconds: 3600, isAggregated: true });
  assert.deepEqual(trendbarPlan('M12'), { interval: 'M4', seconds: 720, sourceSeconds: 240, isAggregated: true });
  assert.deepEqual(trendbarPlan('H8'), { interval: 'H4', seconds: 28_800, sourceSeconds: 14_400, isAggregated: true });
});

const order = (patch: Partial<RawOrder>): RawOrder => ({
  orderId: 77, orderType: orderKinds.limit, orderStatus: orderStatuses.accepted, limitPrice: 1.08, stopLoss: 1.07, takeProfit: 1.1,
  tradeData: { symbolId: 1, volume: 2_000_000, tradeSide: tradeSides.buy, openTimestamp: 1_700_000_000_000 }, ...patch,
});

test('pending orders map to MT5 order types, with a stop-limit\'s limit from its slippage', () => {
  assert.deepEqual(orderOf(order({}), eurusd, 1.0812), {
    type: 'buyLimit', symbol: 'EURUSD', comment: '', sl: 1.07, tp: 1.1, time: 1_700_000_000_000, state: 1, ticket: 77, volume: 0.2, timeDone: 0,
    priceOpen: 1.08, expiration: 0, positionId: 0, priceCurrent: 1.0812, volumeInitial: 0.2,
  });
  const stopLimit = orderOf(order({ orderType: orderKinds.stopLimit, limitPrice: undefined, stopPrice: 1.09, slippageInPoints: 20, tradeData: { symbolId: 1, volume: 100_000, tradeSide: tradeSides.sell } }), eurusd);
  assert.deepEqual([stopLimit.type, stopLimit.priceOpen, stopLimit.stoplimit], ['sellStopLimit', 1.09, 1.0898]);
  assert.equal(orderOf(order({ orderType: orderKinds.stop, stopPrice: 1.1, expirationTimestamp: 1_800_000_000_500 }), eurusd).expiration, 1_800_000_000);
});

test('closing deals carry the realised profit, swap and commission in money digits', () => {
  const deal = dealOf({
    dealId: 9, orderId: 8, positionId: 7, volume: 100_000, filledVolume: 100_000, symbolId: 1, createTimestamp: 1, executionTimestamp: 2, executionPrice: 1.0815,
    tradeSide: tradeSides.sell, dealStatus: 2, commission: -350, moneyDigits: 2,
    closePositionDetail: { entryPrice: 1.08, grossProfit: 1500, swap: -20, commission: -700, balance: 1_000_000, moneyDigits: 2 },
  }, eurusd);
  assert.deepEqual([deal.entry, deal.type, deal.volume, deal.profit, deal.swap, deal.commission], ['out', 'sell', 0.01, 15, -0.2, -3.5]);
  const withdrawal = cashFlowOf({ operationType: cashFlowTypes.withdraw, balanceHistoryId: 5, balance: 0, delta: 25_000, changeBalanceTimestamp: 3, moneyDigits: 2 });
  assert.deepEqual([withdrawal.type, withdrawal.profit, withdrawal.comment], ['balance', -250, 'Withdrawal']);
});

test('cTrader refusals report the nearest MT5 return code', () => {
  assert.equal(retcodeOf('NOT_ENOUGH_MONEY'), 10019);
  assert.equal(retcodeOf('TRADING_BAD_STOPS'), 10016);
  assert.equal(retcodeOf('MARKET_CLOSED'), 10018);
  assert.equal(retcodeOf('SOMETHING_NEW'), 10006);
  assert.equal(retcodeOf(undefined), 10006);
});
