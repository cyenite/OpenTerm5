import type { ArchiveTimeframe } from '../../../shared/bar-archive';
import { terminal } from '../session';
import { isNameable, namedSymbols } from '../study/peers';
import { archivedRefs, liveRef, pairRefs, symbolSpec } from './archive-tape';
import { setupsOf } from './exam-tool';
import { studySymbol, studyTimeframe } from './profile-tool';
import { runStudy } from './study-client';
import { fail, type Args } from './tool-support';

// The market's book on today's bars, up to the last closed one: live use of what the study learned,
// never part of the study. Read by the agent (book_now), the Study page and the watchers alike.
export async function bookNow(symbol: string, timeframe: ArchiveTimeframe, withRecord = true): Promise<Record<string, unknown>> {
  const book = await terminal.request('study.book', { symbol, timeframe }) ?? fail(`${symbol} ${timeframe} has no book yet.`);
  const lock = await terminal.request('study.exam', { symbol });
  const { refs } = await archivedRefs(timeframe);
  const base = refs.find((ref) => ref.symbol === symbol) ?? fail(`No ${timeframe} history of ${symbol} is in the bar archive.`);
  const setups = setupsOf(book);
  const sources = setups.flatMap(({ request, modifiers }) => [request.when, request.then, request.stop, request.target, ...modifiers]);
  const named = namedSymbols(sources, refs.filter((ref) => ref.symbol !== symbol && isNameable(ref.symbol)).map((ref) => ref.symbol));
  const pairs = sources.some((source) => source?.includes('strength.')) ? await pairRefs(refs) : [];
  const digits = (await symbolSpec(symbol))?.digits ?? 5;
  return runStudy({ kind: 'bookNow', base: liveRef(base), digits, named: refs.filter((ref) => named.includes(ref.symbol)).map(liveRef), pairs: pairs.map((pair) => ({ ...liveRef(pair), base: pair.base, quote: pair.quote })), examFrom: lock?.examFrom ?? null, setups, withRecord });
}

// book_now: the book on today's bars, for judging the day with what the study measured.
export async function bookNowTool(args: Args) {
  const symbol = studySymbol(args);
  const timeframe = studyTimeframe(args);
  return { symbol, timeframe, ...(await bookNow(symbol, timeframe)) };
}
