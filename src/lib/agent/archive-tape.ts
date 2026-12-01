import { archivePeriod, type ArchiveTimeframe } from '../../../shared/bar-archive';
import { EXAM_DAYS, type ExamLock } from '../../../shared/study';
import { zoneOffsetMs } from '../server-clock';
import type { SymbolSpec } from '../../../shared/protocol';
import { session, terminal } from '../session';
import { strengthCurrencies, type PairRef, type SeriesRef } from '../study/engine';
import { fail } from './tool-support';

// The window's side of the archive for the study tools: which series exist and what they are called.
// The bars themselves go to the study worker only when it asks for them.

const DAY_MS = 86_400_000;
const NEW_YORK = 'America/New_York';

// The window's symbol list holds summaries whose currencies are empty until a symbol's details are
// loaded, so those are asked for.
export async function symbolSpec(symbol: string): Promise<SymbolSpec | null> {
  const known = session.get().symbols[symbol];
  if (known?.currencyBase && known.currencyProfit) return known;
  return terminal.request('symbols.info', { symbol }).catch(() => known ?? null);
}

// Every archived series of a timeframe on the account's server, keyed by its version.
export async function archivedRefs(timeframe: ArchiveTimeframe): Promise<{ server: string | null; refs: SeriesRef[] }> {
  const status = await terminal.request('archive.status', {});
  const refs = status.series
    .filter((item) => item.timeframe === timeframe)
    .map((item) => ({ key: `${status.server}|${item.symbol}|${timeframe}|${item.updatedAt}:${item.bars}`, symbol: item.symbol, period: archivePeriod(timeframe), timeframe }));
  return { server: status.server, refs };
}

// The study never reads a market's exam window. The first time a study tool touches a market its last
// EXAM_DAYS are locked away (counted back from today in New York), and every series handed to the
// worker for it, its own and other markets', stops where that window starts.
export function examFromToday(): number {
  const now = Date.now();
  return Math.floor((now + zoneOffsetMs(NEW_YORK, now)) / DAY_MS) - EXAM_DAYS;
}

export async function examLock(symbol: string): Promise<ExamLock> {
  const lock = await terminal.request('study.exam', { symbol, examFrom: examFromToday() });
  return lock ?? fail(`The exam window of ${symbol} could not be locked.`);
}

const lockedAt = (ref: SeriesRef, examFrom: number): SeriesRef => ({ ...ref, key: `${ref.key}|before ${examFrom}`, until: examFrom });

// A series read up to its newest closed bar, for live use, never for the study. Its key changes every
// minute, so the worker builds a fresh tape at most once a minute.
export const liveRef = (ref: SeriesRef): SeriesRef => ({ ...ref, key: `${ref.key}|live ${Math.floor(Date.now() / 60_000)}`, isLive: true });

export async function archivedRef(symbol: string, timeframe: ArchiveTimeframe): Promise<{ server: string; ref: SeriesRef; refs: SeriesRef[]; examFrom: number }> {
  const { server, refs } = await archivedRefs(timeframe);
  const ref = refs.find((candidate) => candidate.symbol === symbol);
  if (!server || !ref) fail(`No ${timeframe} history of ${symbol} is in the bar archive for this broker. The user downloads it there; it is not read from the chart. Use the broker's own symbol name (find_symbols).`);
  const { examFrom } = await examLock(symbol);
  return { server, ref: lockedAt(ref!, examFrom), refs: refs.map((item) => lockedAt(item, examFrom)), examFrom };
}

// Every archived pair of two major currencies, one symbol per pair (a broker's suffixed duplicate is
// left out), for currency strength.
export async function pairRefs(refs: readonly SeriesRef[]): Promise<PairRef[]> {
  const majors: readonly string[] = strengthCurrencies;
  const seen = new Set<string>();
  const pairs: PairRef[] = [];
  for (const ref of refs) {
    const spec = await symbolSpec(ref.symbol);
    if (!spec || !majors.includes(spec.currencyBase) || !majors.includes(spec.currencyProfit) || spec.currencyBase === spec.currencyProfit) continue;
    const pair = `${spec.currencyBase}${spec.currencyProfit}`;
    if (seen.has(pair)) continue;
    seen.add(pair);
    pairs.push({ ...ref, base: spec.currencyBase, quote: spec.currencyProfit });
  }
  return pairs;
}
