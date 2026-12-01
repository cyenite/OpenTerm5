import type { ArchiveTimeframe } from '../../../shared/bar-archive';
import { studyRunStates, type SetupLive, type StudyBook } from '../../../shared/study';
import { terminal } from '../session';
import { examFromToday } from './archive-tape';
import { bookNow } from './book-now-tool';
import { fail } from './tool-support';

// A re-study: the book as it stands is kept as a version, the setups whose live record drifted are
// retired by the app (in words without the live numbers, which fall in the new exam window), the exam
// window rolls forward to the last EXAM_DAYS, and a study run measures and writes the book again.
// Screen time already done is not repeated.
export async function restudyMarket(symbol: string, timeframe: ArchiveTimeframe, budget: number | null): Promise<StudyBook> {
  const run = await terminal.request('study.run', {});
  if (run && !studyRunStates.find((state) => state.key === run.state)!.isOver) fail('A study run is going or stopped; finish or cancel it first.');
  const now = await bookNow(symbol, timeframe, true);
  const drifting = (now.setups as { name: string; live?: SetupLive | null }[]).filter((setup) => setup.live?.state === 'drifting');
  const on = new Date().toISOString().slice(0, 10);
  const book = await terminal.request('study.restudy', { symbol, timeframe, examFrom: examFromToday(), retire: drifting.map((setup) => ({ name: setup.name, reason: `drifted toward no edge in live use (decay monitor, ${on})` })) });
  const screen = await terminal.request('study.screen', { symbol, timeframe });
  const studied = screen?.days.filter((day) => day.endedAt !== null).length ?? 0;
  await terminal.request('study.start', { symbols: [symbol], timeframe, days: Math.max(1, studied), examDays: 0, budget });
  return book;
}
