import { useEffect, useState } from 'react';
import { decayStates, type ExamLock, type SetupLive, type StudyBook } from '../../../shared/study';
import { bookNow } from '../../lib/agent/book-now-tool';
import { restudyMarket } from '../../lib/agent/restudy';
import { log, terminal } from '../../lib/session';
import { StatusPill, Switch } from '../ui/Controls';

const REFRESH_MS = 60_000;
const RETRY_MS = 10_000;
const DAY_MS = 86_400_000;
// A study window more than this old is due a re-study, as is any book with a drifting setup.
const RESTUDY_DAYS = 30;
const RESTUDY_BUDGET = 10;
const decayTones = { steady: 'ok', drifting: 'failed', thin: 'idle', noEdge: 'idle' } as const;
const tradingDate = (day: number) => new Date(day * DAY_MS).toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: 'UTC' });

function liveValue(live: SetupLive, value: number | null): string {
  if (value === null) return 'n/a';
  if (live.metric === 'rate') return `${Math.round(value * 100)}%`;
  if (live.metric === 'R') return `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`;
  return value.toFixed(3);
}

interface LiveLineProps {
  live: SetupLive;
}

function LiveLine({ live }: LiveLineProps) {
  const label = decayStates.find((state) => state.key === live.state)!.label;
  return (
    <p className="study-evidence-line">
      <StatusPill status={decayTones[live.state]} label={label} />
      <span>Since {tradingDate(live.since)}: {live.events ? <>{liveValue(live, live.value)} over {live.events} {live.events === 1 ? 'event' : 'events'}</> : 'no events yet'}, against {liveValue(live, live.expected)} in the study and {liveValue(live, live.reference)} with no edge</span>
    </p>
  );
}

interface NowSetup {
  readonly name: string;
  readonly description: string;
  readonly isArmed: boolean;
  readonly today: string;
  readonly levels?: string;
  readonly modifiers?: readonly string[];
  readonly live?: SetupLive | null;
}

interface BookToday {
  readonly lastBar: string;
  readonly phase: string;
  readonly today: readonly string[];
  readonly setups: readonly NowSetup[];
}

interface TodaySetupProps {
  setup: NowSetup;
}

function TodaySetup({ setup }: TodaySetupProps) {
  return (
    <article className="study-setup">
      <header>
        <h4>{setup.name}</h4>
        <StatusPill status={setup.isArmed ? 'running' : 'idle'} label={setup.isArmed ? 'Armed' : 'Not armed'} />
        <span className="is-muted">{setup.today}</span>
      </header>
      {setup.levels && <p className="study-prose"><b>{setup.levels}</b></p>}
      {setup.modifiers && <ul className="study-modifiers">{setup.modifiers.map((modifier) => <li key={modifier}>{modifier}</li>)}</ul>}
      {setup.live && <LiveLine live={setup.live} />}
    </article>
  );
}

interface RestudyProps {
  book: StudyBook;
  lock: ExamLock | null;
  drifting: number;
  onBook: (book: StudyBook) => void;
}

function Restudy({ book, lock, drifting, onBook }: RestudyProps) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const age = lock ? Math.floor((Date.now() - lock.lockedAt) / DAY_MS) : null;
  const reasons = [...(drifting ? [`${drifting} ${drifting === 1 ? 'setup is' : 'setups are'} drifting`] : []), ...(age !== null && age >= RESTUDY_DAYS ? [`the study window was set ${age} days ago`] : [])];
  const start = () => {
    setIsConfirming(false);
    restudyMarket(book.symbol, book.timeframe, RESTUDY_BUDGET).then(onBook, (failure: Error) => setError(failure.message));
  };
  return (
    <div className="study-restudy">
      <p className="study-prose is-muted">
        Version {book.version}. {reasons.length ? <b>Re-study due: {reasons.join(', and ')}.</b> : 'No re-study due.'} A re-study keeps this version, retires the drifting setups, moves the exam window to the last six months and starts a study run (the AI agent's model, a ${RESTUDY_BUDGET} budget) that measures the book again.
      </p>
      {error && <p className="banner is-bad">{error}</p>}
      <div className="button-row">
        {isConfirming
          ? <><button type="button" className="is-primary" onClick={start}>Keep version {book.version} and re-study</button><button type="button" className="link-button" onClick={() => setIsConfirming(false)}>Not now</button></>
          : <button type="button" onClick={() => setIsConfirming(true)}>Re-study</button>}
      </div>
    </div>
  );
}

interface TodayViewProps {
  book: StudyBook;
  lock: ExamLock | null;
  onBook: (book: StudyBook) => void;
}

// The book on today's bars, read again every minute while the page shows it.
export function TodayView({ book, lock, onBook }: TodayViewProps) {
  const [today, setToday] = useState<BookToday | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let isCurrent = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const read = () => void bookNow(book.symbol, book.timeframe).then((result) => {
      if (!isCurrent) return;
      setToday(result as unknown as BookToday);
      setError(null);
    }, (failure: Error) => {
      if (!isCurrent) return;
      setError(failure.message);
      // Most failures are the app still starting (the broker clock, the symbol list): try again soon.
      retry ??= setTimeout(() => { retry = null; read(); }, RETRY_MS);
    });
    read();
    const timer = setInterval(read, REFRESH_MS);
    return () => {
      isCurrent = false;
      clearInterval(timer);
      if (retry) clearTimeout(retry);
    };
  }, [book.symbol, book.timeframe, book.updatedAt]);
  // Watching is not a change to what the book says, so the book keeps its time and its exam.
  const watch = (isWatched: boolean) => void terminal.request('study.saveBook', { book: { ...book, isWatched } }).then(onBook).catch((failure: Error) => log(failure.message, 'Study'));
  return (
    <div className="study-book">
      <div className="study-book-title">
        <h3>Today</h3>
        {today && <span className="is-muted">{today.phase}, last bar {today.lastBar} New York</span>}
      </div>
      <Switch label="Notify me when a setup arms" hint="While the app runs, on each closed bar, in the app and to your notification targets that take study setups." isOn={book.isWatched} onChange={watch} />
      {error && <p className="banner is-warn">{error}</p>}
      {today && (
        <>
          <div className="study-note">{today.today.map((line) => <p key={line} className="study-prose">{line}</p>)}</div>
          {today.setups.length ? today.setups.map((setup) => <TodaySetup key={setup.name} setup={setup} />) : <p className="is-muted">The book has no candidate setups to read today.</p>}
          <Restudy book={book} lock={lock} drifting={today.setups.filter((setup) => setup.live?.state === 'drifting').length} onBook={onBook} />
        </>
      )}
      {!today && !error && <p className="is-muted">Reading today's bars.</p>}
    </div>
  );
}
