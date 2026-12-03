import type { Bar } from '@meridian/charts';
import { isReplayingChart, replay } from '../replay-session';
import { session, terminal } from '../session';
import { updateChart, type ChartConfig } from '../workspace';
import { barInterval, formatChartTime } from './chart-tools-model';
import { atrSeries } from './structure';
import { chartFor, chartSummary, fail, integerArg, loadedEngine, type Args } from './tool-support';
import { distanceTo, zoneLine, zoneName, zonesOf, zoneTimeframes, type TradeZone, type ZoneTimeframe } from './zones';

// find_zones and the replay's zone stop: the order blocks on 15m to 4h, from weeks of archived M5 bars
// up to the chart's last bar (in a replay, its clock), or from the chart's own bars where the archive
// does not hold the market.

const FIELDS = 6;
const M5_SECONDS = 300;
const MINUTE_MS = 60_000;
const DAY_SECONDS = 86_400;
const ZONE_COLORS = { demand: '#26a69a', supply: '#ef5350' } as const;

type Drawer = (args: Args) => Promise<unknown>;

export interface ChartZones {
  readonly zones: readonly TradeZone[];
  readonly source: string;
}

const marked = new Map<string, readonly string[]>();

const toChartTime = (zone: TradeZone): TradeZone => ({ ...zone, time: zone.time * 1000, formedAt: zone.formedAt * 1000, lastTouchAt: zone.lastTouchAt === null ? null : zone.lastTouchAt * 1000, endedAt: zone.endedAt === null ? null : zone.endedAt * 1000 });

// The archived M5 bars of a market that ended by `until` (seconds), the last `days` trading days of
// them (a day turns at 17:00 New York), or null when the archive does not hold the market. Outside a
// replay the broker's newest closed bars are added to the archive's.
async function archivedBars(symbol: string, until: number, days: number, isReplay: boolean): Promise<Bar[] | null> {
  const status = await terminal.request('archive.status', {});
  if (!status.series?.some((item) => item.symbol === symbol && item.timeframe === 'M5' && item.bars > 0)) return null;
  const { rows } = isReplay ? await terminal.request('archive.rows', { symbol, timeframe: 'M5' }) : await terminal.request('archive.live', { symbol, timeframe: 'M5' });
  const bars: Bar[] = [];
  let day = Number.NaN;
  let seen = 0;
  for (let at = rows.length - FIELDS; at >= 0; at -= FIELDS) {
    const time = rows[at];
    if (time + M5_SECONDS > until) continue;
    const today = Math.floor((time + 7 * 3600) / DAY_SECONDS);
    if (today !== day && ++seen > days) break;
    day = today;
    bars.push({ time, open: rows[at + 1], high: rows[at + 2], low: rows[at + 3], close: rows[at + 4], volume: rows[at + 5] });
  }
  return bars.reverse();
}

// Zones as they stood at the close of the chart's last bar, held only while no close went through them.
export async function chartZones(chart: ChartConfig, bars: readonly Bar[], days: number): Promise<ChartZones> {
  const interval = barInterval(bars, MINUTE_MS);
  if (interval >= 5 * MINUTE_MS) {
    const isReplay = isReplayingChart(replay.get().session, chart.id);
    // An archive that cannot be read is no reason to stop: the chart's bars serve instead.
    const archived = await archivedBars(chart.symbol, (bars[bars.length - 1].time + interval) / 1000, days, isReplay).catch(() => null);
    if (archived?.length) {
      const zones = zonesOf(archived, { period: M5_SECONDS, unit: 1 }).map(toChartTime).filter((zone) => zone.endedAt === null);
      return { zones, source: `${days} trading days of archived M5 bars` };
    }
  }
  return { zones: zonesOf(bars, { period: interval, unit: 1000 }).filter((zone) => zone.endedAt === null), source: `the chart's ${bars.length} bars` };
}

export function timeframesArg(value: unknown): readonly ZoneTimeframe[] {
  if (value === undefined) return zoneTimeframes.map((timeframe) => timeframe.key);
  const keys = Array.isArray(value) ? value.filter((key): key is ZoneTimeframe => zoneTimeframes.some((timeframe) => timeframe.key === key)) : [];
  return keys.length ? keys : fail(`timeframes are a list of ${zoneTimeframes.map((timeframe) => timeframe.key).join(', ')}.`);
}

// The chart's earlier zone marks go, then each zone is drawn from its order block to the last bar.
async function markZones(chart: ChartConfig, zones: readonly TradeZone[], until: number, draw: Drawer): Promise<number> {
  const previous = new Set(marked.get(chart.id) ?? []);
  if (previous.size) updateChart(chart.id, (current) => ({ drawings: current.drawings.filter((drawing) => !previous.has(drawing.id)) }));
  if (!zones.length) {
    marked.delete(chart.id);
    return 0;
  }
  const drawn = await draw({
    chartId: chart.id,
    drawings: zones.map((zone) => ({
      type: 'rectangle',
      points: [{ time: formatChartTime(zone.time), price: zone.top }, { time: formatChartTime(until), price: zone.bottom }],
      text: `${zoneName(zone)}${zone.touches ? ` x${zone.touches}` : ', fresh'}`,
      color: ZONE_COLORS[zone.kind],
    })),
  }) as { drawn: { id: string }[] };
  marked.set(chart.id, drawn.drawn.map((drawing) => drawing.id));
  return drawn.drawn.length;
}

// find_zones: the zones that hold now, nearest to price first, with how each was made and tested.
export async function findZonesTool(args: Args, draw: Drawer) {
  const chart = chartFor(args);
  const engine = await loadedEngine(chart);
  const bars = engine.bars();
  if (bars.length < 30) fail('The chart has too few bars to find zones.');
  const days = integerArg(args.lookbackDays, 30, 2, 180);
  const timeframes = timeframesArg(args.timeframes);
  const max = integerArg(args.max, 16, 1, 40);
  const { zones, source } = await chartZones(chart, bars, days);
  const last = bars[bars.length - 1];
  const atr = atrSeries(bars)[bars.length - 1];
  const digits = session.get().symbols[chart.symbol]?.digits ?? 5;
  const price = (value: number) => value.toFixed(digits);
  const held = zones.filter((zone) => timeframes.includes(zone.timeframe));
  const nearest = held.map((zone) => ({ zone, distance: distanceTo(zone, last) / atr })).sort((left, right) => left.distance - right.distance).slice(0, max);
  const lines = (where: (zone: TradeZone) => boolean) => nearest.filter(({ zone }) => where(zone)).map(({ zone, distance }) => zoneLine(zone, price, formatChartTime, distance));
  const count = args.mark === true ? await markZones(chart, nearest.map(({ zone }) => zone), last.time, draw) : 0;
  return {
    chart: chartSummary(chart),
    at: formatChartTime(last.time),
    price: price(last.close),
    atr: `${price(atr)} (14 bars of the chart's timeframe)`,
    from: source,
    above: lines((zone) => zone.bottom > last.close),
    inside: lines((zone) => zone.bottom <= last.close && zone.top >= last.close),
    below: lines((zone) => zone.top < last.close),
    ...(count ? { marked: `${count} zones drawn as rectangles; marking again replaces them.` } : {}),
    held: `${held.length} zones hold on ${timeframes.join(', ')}; the ${nearest.length} nearest are listed.`,
  };
}

