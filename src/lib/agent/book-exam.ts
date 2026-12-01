import type { ArchiveTimeframe } from '../../../shared/bar-archive';
import type { BookExam, ExamSetupResult, ExamPortfolio, StudyBook } from '../../../shared/study';
import { terminal } from '../session';
import type { ExamSetupInput } from '../study/engine';
import { isNameable, namedSymbols } from '../study/peers';
import { archivedRefs, pairRefs } from './archive-tape';
import { runStudy } from './study-client';
import { fail } from './tool-support';

// The exam of a market's book, run for the user and never offered to the agent: the only reader of a
// market's exam window. Each run is kept with the book as it stood, newest last.

const KEPT_EXAMS = 10;
// A trade setup joins the mechanical book only if it was a discovery in the study.
const DISCOVERY_Q = 0.1;

export async function runBookExam(symbol: string, timeframe: ArchiveTimeframe): Promise<StudyBook> {
  const book = await terminal.request('study.book', { symbol, timeframe }) ?? fail(`${symbol} ${timeframe} has no book to examine.`);
  const lock = await terminal.request('study.exam', { symbol }) ?? fail(`${symbol} has never been studied, so it has no exam window.`);
  const setups: ExamSetupInput[] = book.setups.filter((setup) => setup.state === 'candidate' && (setup.then || setup.side)).map((setup) => ({
    name: setup.name,
    request: { when: setup.when, then: setup.then, side: setup.side, stop: setup.stop, target: setup.target, cost: setup.cost, holdDays: setup.holdDays },
    isTraded: !!setup.side && setup.evidence.q !== null && setup.evidence.q <= DISCOVERY_Q,
  }));
  if (!setups.length) fail('The book has no candidate setup that claims an outcome or a trade, so there is nothing to examine.');
  const { refs } = await archivedRefs(timeframe);
  const base = refs.find((ref) => ref.symbol === symbol) ?? fail(`No ${timeframe} history of ${symbol} is in the bar archive.`);
  const sources = setups.flatMap(({ request }) => [request.when, request.then, request.stop, request.target]);
  const named = namedSymbols(sources, refs.filter((ref) => ref.symbol !== symbol && isNameable(ref.symbol)).map((ref) => ref.symbol));
  const pairs = sources.some((source) => source?.includes('strength.')) ? await pairRefs(refs) : [];
  const result = await runStudy({ kind: 'exam', base, peers: refs.filter((ref) => named.includes(ref.symbol)), pairs, examFrom: lock.examFrom, setups });
  const exam: BookExam = {
    ranAt: Date.now(),
    examFrom: lock.examFrom,
    firstDay: result.firstDay as number | null,
    lastDay: result.lastDay as number | null,
    bookUpdatedAt: book.updatedAt,
    setups: result.setups as ExamSetupResult[],
    portfolio: result.portfolio as ExamPortfolio | null,
  };
  return terminal.request('study.saveBook', { book: { ...book, exams: [...book.exams, exam].slice(-KEPT_EXAMS) } });
}
