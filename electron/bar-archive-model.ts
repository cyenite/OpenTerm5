import type { ArchiveGap } from '../shared/bar-archive';
import type { Bar } from '../shared/protocol';

export const BAR_FIELDS = 6;
export const BAR_BYTES = BAR_FIELDS * 8;

const DAY = 86400;
const HOUR = 3600;
const RESERVED_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

export function encodeBars(bars: Float64Array): Buffer {
  const out = Buffer.alloc(bars.length * 8);
  // Explicit little-endian so archives stay readable if the app ever runs on a big-endian host
  for (let i = 0; i < bars.length; i++) out.writeDoubleLE(bars[i], i * 8);
  return out;
}

export function decodeBars(bytes: Uint8Array): Float64Array {
  if (bytes.byteLength % BAR_BYTES !== 0) throw new RangeError('Bar archive file is not a whole number of bars');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rows = new Float64Array(bytes.byteLength / 8);
  for (let i = 0; i < rows.length; i++) rows[i] = view.getFloat64(i * 8, true);
  for (let i = BAR_FIELDS; i < rows.length; i += BAR_FIELDS) {
    if (!(rows[i] > rows[i - BAR_FIELDS])) throw new RangeError('Bar archive times are not increasing');
  }
  return rows;
}

export function rowsOf(bars: readonly Bar[]): Float64Array {
  const rows = new Float64Array(bars.length * BAR_FIELDS);
  bars.forEach((bar, index) => writeRow(rows, index, bar));
  return rows;
}

export function barAt(rows: Float64Array, index: number): Bar {
  const at = index * BAR_FIELDS;
  return { time: rows[at], open: rows[at + 1], high: rows[at + 2], low: rows[at + 3], close: rows[at + 4], volume: rows[at + 5] };
}

export function barCount(rows: Float64Array): number {
  return rows.length / BAR_FIELDS;
}

export function mergeBars(existing: Float64Array, incoming: readonly Bar[]): Float64Array {
  const fresh = sortedRows(incoming);
  const out = new Float64Array(existing.length + fresh.length);
  let e = 0;
  let f = 0;
  let o = 0;
  while (e < existing.length && f < fresh.length) {
    const oldTime = existing[e];
    const newTime = fresh[f];
    if (oldTime < newTime) {
      out.set(existing.subarray(e, e + BAR_FIELDS), o);
      e += BAR_FIELDS;
    } else {
      out.set(fresh.subarray(f, f + BAR_FIELDS), o);
      f += BAR_FIELDS;
      if (oldTime === newTime) e += BAR_FIELDS;
    }
    o += BAR_FIELDS;
  }
  out.set(existing.subarray(e), o);
  o += existing.length - e;
  out.set(fresh.subarray(f), o);
  o += fresh.length - f;
  return o === out.length ? out : out.slice(0, o);
}

export function findGaps(rows: Float64Array, periodSeconds: number, minimumSeconds = 4 * HOUR): ArchiveGap[] {
  const limit = Math.max(minimumSeconds, 10 * periodSeconds);
  const gaps: ArchiveGap[] = [];
  for (let i = BAR_FIELDS; i < rows.length; i += BAR_FIELDS) {
    const from = rows[i - BAR_FIELDS];
    const to = rows[i];
    if (to - from > limit && !isWeekend(from, to)) gaps.push({ from, to });
  }
  return gaps;
}

export function pathPart(name: string): string {
  if (name === '') throw new RangeError('Empty archive name');
  const encoded = encodeURIComponent(name).replace(/\*/g, '%2A');
  // Windows drops a trailing dot from file names, so `A.` and `A` would share a file.
  const safe = encoded === '.' || encoded === '..' ? encoded.replace(/\./g, '%2E') : encoded.replace(/\.$/, '%2E');
  return RESERVED_NAME.test(safe.split('.')[0]) ? `_${safe}` : safe;
}

function writeRow(rows: Float64Array, index: number, bar: Bar): void {
  const at = index * BAR_FIELDS;
  rows[at] = bar.time;
  rows[at + 1] = bar.open;
  rows[at + 2] = bar.high;
  rows[at + 3] = bar.low;
  rows[at + 4] = bar.close;
  rows[at + 5] = bar.volume;
}

function sortedRows(bars: readonly Bar[]): Float64Array {
  const ordered = [...bars].sort((a, b) => a.time - b.time);
  const rows = new Float64Array(ordered.length * BAR_FIELDS);
  let count = 0;
  for (const bar of ordered) {
    // The sort is stable, so of equal times the one seen last is the last occurrence in the input
    if (count > 0 && rows[(count - 1) * BAR_FIELDS] === bar.time) count--;
    writeRow(rows, count, bar);
    count++;
  }
  return rows.subarray(0, count * BAR_FIELDS);
}

// Closing hole runs Fri/Sat to Sat/Sun/Mon. The 4 day cap stops a multi-week outage that happens to
// start and end on those days from being mistaken for a weekend.
function isWeekend(from: number, to: number): boolean {
  const startDay = new Date(from * 1000).getUTCDay();
  const endDay = new Date(to * 1000).getUTCDay();
  return (startDay === 5 || startDay === 6) && (endDay === 6 || endDay === 0 || endDay === 1) && to - from < 4 * DAY;
}
