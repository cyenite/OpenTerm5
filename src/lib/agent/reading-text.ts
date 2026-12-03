import type { ChartReading } from './chart-read';
import type { DegreeReading, Leg, StructureEvent } from './structure';

// A chart reading written compactly for a model, as read_chart gives it. Prices and times go through the
// caller's formatters, so the same reading can be written with chart times or blind (rebased prices,
// times relative to a study day). Sizes are in ATRs of the timeframe read, rounded as a trader would say.
export interface ReadingFormat {
  readonly price: (value: number) => number;
  readonly time: (time: number) => string;
}

const ratio = (value: number) => Number(value.toFixed(2));
const percent = (value: number) => Math.round(value * 100);
const signed = (value: number) => `${value >= 0 ? '+' : ''}${ratio(value)}`;

export function eventLabel(event: StructureEvent): string {
  if (event.kind === 'sweep') return event.direction === 'up' ? 'sweep of highs' : 'sweep of lows';
  return `${event.kind === 'bos' ? 'BOS' : 'CHoCH'} ${event.direction}`;
}

export function readingText(reading: ChartReading, { price, time }: ReadingFormat) {
  const at = (when: number, value: number) => `${time(when)} @ ${price(value)}`;
  const { structure } = reading;
  const leg = (item: Leg) => [
    `${item.direction} ${at(item.startTime, item.start)} to ${at(item.endTime, item.end)}${item.endLabel ? ` ${item.endLabel}` : ''}${item.isOpen ? ' (still running)' : ''}:`,
    `${item.bars} ${item.bars === 1 ? 'bar' : 'bars'}, ${ratio(item.sizeAtr)} ATR (${ratio(item.speedAtr)}/bar), ${item.character},`,
    `${percent(item.withShare)}% of bars with it, body ${percent(item.bodyShare)}%, overlap ${percent(item.overlap)}%, largest bar ${ratio(item.largestBarAtr)} ATR`,
    item.retrace === null ? '' : `, ${percent(item.retrace)}% of the leg before`,
  ].join(' ').replace(' ,', ',');
  const event = (item: StructureEvent) => item.kind === 'sweep'
    ? `${time(item.time)} ${eventLabel(item)}: traded through ${at(item.swingTime, item.level)} and closed back`
    : `${time(item.time)} ${eventLabel(item)}: closed through ${at(item.swingTime, item.level)}, break bar ${ratio(item.displacementAtr)} ATR${item.hasGap ? ', left a gap' : ''}${item.orderBlock ? `; order block ${time(item.orderBlock.time)} ${price(item.orderBlock.low)} to ${price(item.orderBlock.high)}` : ''}`;
  const degree = (item: DegreeReading) => ({
    swingsTurnAtr: item.reversalAtr,
    trend: item.trend ?? 'none yet',
    invalidation: item.invalidation && at(item.invalidation.time, item.invalidation.price),
    continuation: item.continuation && at(item.continuation.time, item.continuation.price),
    momentum: item.momentum,
    legs: item.legs.map(leg),
    events: item.events.map(event),
    ...(item.eventsLeftOut ? { earlierEventsLeftOut: item.eventsLeftOut } : {}),
  });
  return {
    lastBar: at(structure.time, structure.close),
    atr: price(structure.atr),
    structure: Object.fromEntries(structure.degrees.map((item) => [item.degree, degree(item)])),
    range: structure.range && `${at(structure.range.lowTime, structure.range.low)} to ${at(structure.range.highTime, structure.range.high)}; price at ${percent(structure.range.position)}%, ${structure.range.zone}`,
    candles: reading.candles.map((candle) => `${time(candle.time)} ${candle.shape} ${ratio(candle.sizeAtr)} ATR, body ${percent(candle.bodyShare)}%, wicks ${percent(candle.upperWick)}% up ${percent(candle.lowerWick)}% down${candle.patterns.length ? `: ${candle.patterns.join(', ')}` : ''}`),
    volatility: `${reading.volatility.state}: ATR above ${percent(reading.volatility.atrRank)}% of the bars read; last 20 bars span ${ratio(reading.volatility.recentRangeAtr)} ATR`,
    consolidation: reading.consolidation && `last ${reading.consolidation.bars} bars between ${price(reading.consolidation.low)} and ${price(reading.consolidation.high)} (${ratio(reading.consolidation.heightAtr)} ATR)`,
    levels: reading.levels.map((level) => `${price(level.price)} ${level.kind}${level.touches === undefined ? '' : ` (${level.touches} touches)`}, ${signed(level.distanceAtr)} ATR`),
    liquidity: structure.liquidity.map((pool) => `${price(pool.price)} ${pool.side === 'buy' ? 'buy-side: equal highs' : 'sell-side: equal lows'} x${pool.touches}, last ${time(pool.lastTime)}, ${pool.side === 'buy' ? '+' : '-'}${ratio(pool.distanceAtr)} ATR`),
    fairValueGaps: structure.gaps.map((gap) => `${gap.direction} ${price(gap.bottom)} to ${price(gap.top)} at ${time(gap.time)}, ${ratio(gap.sizeAtr)} ATR, ${percent(gap.filled)}% filled`),
    volume: reading.volume && `last 5 bars ${ratio(reading.volume.relative)}x the 50-bar mean; up bars carried ${ratio(reading.volume.upDownRatio)}x the volume of down bars over the last 20`,
  };
}
