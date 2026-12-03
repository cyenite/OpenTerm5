import { timeframeMs } from '@meridian/charts';
import { symbolDigits } from '../feed-symbols';
import { toChartTimeframe } from '../mt5-timeframes';
import { readChart } from './chart-read';
import { formatChartTime, parseChartTime } from './chart-tools-model';
import { readingText } from './reading-text';
import { smtDivergences, type SmtDivergence } from './smt';
import { barsOn } from './study-chart';
import { chartFor, chartSummary, fail, integerArg, timeframeArg, type Args } from './tool-support';

// read_chart: the reading in chart-read.ts and structure.ts, written by reading-text.ts with chart times.

const DEFAULT_BARS = 500;
// Below this, two markets do not move together enough for a divergence between them to mean anything.
const MIN_SMT_CORRELATION = 0.4;

const ratio = (value: number) => Number(value.toFixed(2));

export async function readChartTool(args: Args) {
  const chart = chartFor(args);
  const timeframe = timeframeArg(args.timeframe) ?? chart.timeframe;
  const count = integerArg(args.bars, DEFAULT_BARS, 100, 3000);
  const from = args.from === undefined ? null : parseChartTime(args.from) ?? fail('from must be a chart time, such as "2026-09-28 00:00".');
  const other = args.compareWith === undefined ? null : typeof args.compareWith === 'string' && args.compareWith.trim() ? args.compareWith.trim() : fail('compareWith must be a symbol, such as "GBPUSD".');
  if (other === chart.symbol) fail('compareWith must be another symbol than the chart\'s.');
  const bars = await barsOn(chart, timeframe, { count, from });
  const reading = readChart(bars, timeframeMs(toChartTimeframe(timeframe)), from) ?? fail(`Only ${bars.length} ${chart.symbol} ${timeframe} bars are loaded; a reading needs at least 30.`);
  const otherBars = other ? await barsOn(chart, timeframe, { count, from, symbol: other }) : null;
  const smt = otherBars && smtDivergences(bars, otherBars, from);
  const digits = symbolDigits(chart.symbol);
  const price = (value: number) => Number(value.toFixed(digits));
  const otherPrice = (value: number) => Number(value.toFixed(other ? symbolDigits(other) : digits));
  const divergence = (item: SmtDivergence) => `${formatChartTime(item.time)} ${item.kind} SMT: ${chart.symbol} ${item.baseMove} ${price(item.base)} (from ${price(item.basePrevious)} at ${formatChartTime(item.previousTime)}), ${other} ${item.otherMove} ${otherPrice(item.other)} (from ${otherPrice(item.otherPrevious)})`;
  const { volume, ...text } = readingText(reading, { price, time: formatChartTime });
  return {
    chart: { ...chartSummary(chart), timeframe },
    barsRead: bars.length,
    ...(from === null ? {} : { eventsSince: formatChartTime(from) }),
    ...text,
    ...(other ? {
      smt: smt
        ? {
          with: other,
          correlation: ratio(smt.correlation),
          compared: `${smt.bars} bars both markets have${smt.isInverse ? '; they move opposite, so their lows are compared with these highs' : ''}`,
          ...(Math.abs(smt.correlation) < MIN_SMT_CORRELATION
            ? { note: 'These markets do not move together on this timeframe, so SMT does not apply; try a closer pair.' }
            : { divergences: smt.divergences.map(divergence) }),
        }
        : { with: other, note: `Too few ${other} bars share times with ${chart.symbol} to compare.` },
    } : {}),
    volume,
  };
}
