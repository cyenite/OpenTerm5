import type { Bar as ChartBar } from '@meridian/charts';
import { archivePeriod, type ArchiveSeries } from '../../shared/bar-archive';

const FIELDS = 6;
const HOUR = 3600;

// The kept series a chart timeframe is read from: the same timeframe, or the coarsest finer one that
// divides it when it is an hour or less. Null when the archive cannot serve it.
export function sourceSeries(series: readonly ArchiveSeries[], symbol: string, seconds: number): ArchiveSeries | null {
  const kept = series.filter((item) => item.symbol === symbol && item.bars > 0 && item.firstTime !== null && item.lastTime !== null);
  const exact = kept.find((item) => archivePeriod(item.timeframe) === seconds);
  if (exact) return exact;
  if (seconds > HOUR) return null;
  return kept.filter((item) => archivePeriod(item.timeframe) < seconds && seconds % archivePeriod(item.timeframe) === 0).sort((left, right) => archivePeriod(right.timeframe) - archivePeriod(left.timeframe))[0] ?? null;
}

// The last `limit` whole bars of `seconds` that opened before `before` (epoch ms), built from rows of
// `sourceSeconds` bars (epoch seconds, six fields a bar), oldest first.
export function barsBefore(rows: Float64Array, sourceSeconds: number, seconds: number, before: number, limit: number): ChartBar[] {
  const end = before / 1000;
  const bars: ChartBar[] = [];
  for (let at = rows.length - FIELDS; at >= 0 && bars.length <= limit; at -= FIELDS) {
    const time = rows[at];
    if (time + sourceSeconds > end) continue;
    const open = Math.floor(time / seconds) * seconds * 1000;
    const last = bars[bars.length - 1];
    if (last && last.time === open) {
      last.open = rows[at + 1];
      last.high = Math.max(last.high, rows[at + 2]);
      last.low = Math.min(last.low, rows[at + 3]);
      last.volume = (last.volume ?? 0) + rows[at + 5];
    } else {
      bars.push({ time: open, open: rows[at + 1], high: rows[at + 2], low: rows[at + 3], close: rows[at + 4], volume: rows[at + 5] });
    }
  }
  return bars.slice(0, limit).reverse();
}

// Rows (time, open, high, low, close, volume; epoch seconds) of `sourceSeconds` bars built into
// whole bars of `seconds`, oldest first.
export function resampleRows(rows: Float64Array, sourceSeconds: number, seconds: number): Float64Array {
  if (sourceSeconds === seconds) return rows;
  const out: number[] = [];
  for (let at = 0; at < rows.length; at += FIELDS) {
    const open = Math.floor(rows[at] / seconds) * seconds;
    const last = out.length - FIELDS;
    if (last >= 0 && out[last] === open) {
      out[last + 2] = Math.max(out[last + 2], rows[at + 2]);
      out[last + 3] = Math.min(out[last + 3], rows[at + 3]);
      out[last + 4] = rows[at + 4];
      out[last + 5] += rows[at + 5];
    } else {
      out.push(open, rows[at + 1], rows[at + 2], rows[at + 3], rows[at + 4], rows[at + 5]);
    }
  }
  return Float64Array.from(out);
}
