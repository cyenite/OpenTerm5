import type { Bar as ChartBar } from '@meridian/charts';
import { archivePeriod, type ArchiveSeries, type ArchiveTimeframe } from '../../shared/bar-archive';
import { barsBefore, resampleRows, sourceSeries } from './archive-history-model';
import { terminal } from './session';

// Older chart history from the bar archive, which can hold years of a broker's bars where the broker
// serves a chart weeks: a replay a year back pages its history from here. A timeframe the archive does
// not keep is built from the finest kept one that divides it, up to an hour; longer bars start where
// each broker starts its sessions, so they come only as kept.

const KEPT_SERIES = 6;

const rowsCache = new Map<string, Promise<Float64Array>>();

function rowsOf(server: string, item: ArchiveSeries): Promise<Float64Array> {
  const key = `${server}|${item.symbol}|${item.timeframe}|${item.updatedAt}`;
  let rows = rowsCache.get(key);
  if (!rows) {
    rows = terminal.request('archive.rows', { symbol: item.symbol, timeframe: item.timeframe as ArchiveTimeframe }).then((reply) => reply.rows);
    rows.catch(() => rowsCache.delete(key));
    rowsCache.set(key, rows);
    while (rowsCache.size > KEPT_SERIES) rowsCache.delete(rowsCache.keys().next().value!);
  }
  return rows;
}

// Older bars of a chart from the archive, or null when it does not reach back to `before` without
// a hole (it ends earlier than the chart's oldest bar, or starts later), so the broker serves instead.
export async function archivedBars(symbol: string, seconds: number, before: number, limit: number): Promise<ChartBar[] | null> {
  const status = await terminal.request('archive.status', {});
  if (!status.server) return null;
  const source = sourceSeries(status.series, symbol, seconds);
  if (!source || source.firstTime === null || source.lastTime === null) return null;
  const isContiguous = source.lastTime + archivePeriod(source.timeframe) >= before / 1000 - seconds;
  if (!isContiguous || source.firstTime * 1000 >= before) return null;
  const bars = barsBefore(await rowsOf(status.server, source), archivePeriod(source.timeframe), seconds, before, limit);
  return bars.length ? bars : null;
}

// A market's whole kept history at `seconds` (an hour or less, or as kept), built from a finer kept
// series when needed; null when the archive does not hold it.
export async function archiveRows(symbol: string, seconds: number): Promise<Float64Array | null> {
  const status = await terminal.request('archive.status', {});
  if (!status.server) return null;
  const source = sourceSeries(status.series, symbol, seconds);
  if (!source) return null;
  return resampleRows(await rowsOf(status.server, source), archivePeriod(source.timeframe), seconds);
}
