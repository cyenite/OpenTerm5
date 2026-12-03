import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ArchiveSeries, ArchiveTimeframe } from '../../shared/bar-archive';
import { barsBefore, resampleRows, sourceSeries } from './archive-history-model';

const series = (symbol: string, timeframe: ArchiveTimeframe, bars = 100): ArchiveSeries => ({ symbol, timeframe, bars, updatedAt: 1, firstTime: 0, lastTime: 1_000_000, hasReachedStart: false, gaps: [] });

// M5 rows from `start` (epoch seconds): bar n opens at n, highs and lows one either side, closes one up.
function m5Rows(start: number, count: number): Float64Array {
  const rows = new Float64Array(count * 6);
  for (let index = 0; index < count; index++) rows.set([start + index * 300, index, index + 1, index - 1, index + 1, 10], index * 6);
  return rows;
}

test('a chart timeframe is read from the same kept series, or built from the coarsest finer one up to an hour', () => {
  const kept = [series('EURUSD', 'M1'), series('EURUSD', 'M5'), series('EURUSD', 'H4'), series('GBPUSD', 'M15')];
  assert.equal(sourceSeries(kept, 'EURUSD', 300)?.timeframe, 'M5');
  assert.equal(sourceSeries(kept, 'EURUSD', 900)?.timeframe, 'M5', 'M15 from M5, not M1');
  assert.equal(sourceSeries(kept, 'EURUSD', 3600)?.timeframe, 'M5');
  assert.equal(sourceSeries(kept, 'EURUSD', 14400)?.timeframe, 'H4', 'kept H4 as kept');
  assert.equal(sourceSeries(kept, 'EURUSD', 86400), null, 'no daily bars are built: each broker starts its day differently');
  assert.equal(sourceSeries(kept, 'EURUSD', 120)?.timeframe, 'M1');
  assert.equal(sourceSeries(kept, 'GBPUSD', 300), null, 'nothing finer is kept');
  assert.equal(sourceSeries([series('EURUSD', 'M5', 0)], 'EURUSD', 300), null, 'an empty series serves nothing');
});

test('older bars end before the chart\'s oldest, and built bars are whole', () => {
  const rows = m5Rows(3600, 36);
  const same = barsBefore(rows, 300, 300, (3600 + 12 * 300) * 1000, 5);
  assert.deepEqual(same.map((bar) => bar.time / 1000), [3600 + 7 * 300, 3600 + 8 * 300, 3600 + 9 * 300, 3600 + 10 * 300, 3600 + 11 * 300]);
  const quarter = barsBefore(rows, 300, 900, (3600 + 12 * 300) * 1000, 10);
  assert.deepEqual(quarter.map((bar) => bar.time / 1000), [3600, 4500, 5400, 6300]);
  assert.deepEqual(quarter[1], { time: 4500_000, open: 3, high: 6, low: 2, close: 6, volume: 30 }, 'open of the first, extremes of all, close of the last');
  const limited = barsBefore(rows, 300, 900, (3600 + 12 * 300) * 1000, 2);
  assert.deepEqual(limited.map((bar) => bar.time / 1000), [5400, 6300], 'the newest whole bars when limited');
  assert.deepEqual(barsBefore(rows, 300, 300, 3600 * 1000, 5), [], 'nothing opened before the archive');
});

test('rows are built into whole bars of a longer period', () => {
  const quarter = resampleRows(m5Rows(3600, 6), 300, 900);
  assert.deepEqual([...quarter], [3600, 0, 3, -1, 3, 30, 4500, 3, 6, 2, 6, 30]);
  const same = m5Rows(0, 2);
  assert.equal(resampleRows(same, 300, 300), same);
});
