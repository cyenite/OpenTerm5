import { useEffect, useState } from 'react';
import type { ArchiveStatus, ArchiveTimeframe } from '../../../shared/bar-archive';
import type { ExamLock, ExamLog, ScreenLog, StudyBook, StudyMarketSummary } from '../../../shared/study';
import { log, session, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { ArchiveSection } from '../study/ArchiveSection';
import { BookView } from '../study/BookView';
import { ExamView } from '../study/ExamView';
import { RunSection } from '../study/RunSection';
import { ScreenTimeView } from '../study/ScreenTimeView';
import { TodayView } from '../study/TodayView';
import { EmptyState, Section } from '../ui/Controls';

const MARKETS_RELOAD_MS = 3000;
const localTime = (time: number) => new Date(time).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const keyOf = (market: { symbol: string; timeframe: ArchiveTimeframe }) => `${market.symbol} ${market.timeframe}`;

interface MarketsSectionProps {
  markets: readonly StudyMarketSummary[];
  onReload: () => void;
}

function MarketsSection({ markets, onReload }: MarketsSectionProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [book, setBook] = useState<StudyBook | null>(null);
  const [screen, setScreen] = useState<ScreenLog | null>(null);
  const [lock, setLock] = useState<ExamLock | null>(null);
  const [examLog, setExamLog] = useState<ExamLog | null>(null);
  const current = markets.find((item) => keyOf(item) === selected) ?? markets[0] ?? null;
  const updatedAt = current?.updatedAt;
  useEffect(() => {
    if (!current) {
      setBook(null);
      setScreen(null);
      setLock(null);
      setExamLog(null);
      return;
    }
    let isCurrent = true;
    const market = { symbol: current.symbol, timeframe: current.timeframe };
    void Promise.all([terminal.request('study.book', market), terminal.request('study.screen', market), terminal.request('study.exam', { symbol: current.symbol }), terminal.request('study.examLog', market)]).then(([loadedBook, loadedScreen, loadedLock, loadedExam]) => {
      if (!isCurrent) return;
      setBook(loadedBook);
      setScreen(loadedScreen);
      setLock(loadedLock);
      setExamLog(loadedExam);
    }).catch((error: Error) => log(error.message, 'Study'));
    return () => { isCurrent = false; };
  }, [current?.symbol, current?.timeframe, updatedAt]);
  return (
    <Section title="Studied markets" detail="What the study learned about each market, and the days it studied without hindsight. Every number in a setup was measured when it was written." actions={<button type="button" className="link-button" onClick={onReload}>Reload</button>}>
      {markets.length ? (
        <>
          <div className="study-table">
            <table className="grid compact">
              <thead><tr><th>Market</th><th className="num">Setups</th><th className="num">Discoveries</th><th className="num">Days studied</th><th>Updated</th></tr></thead>
              <tbody>
                {markets.map((item) => {
                  const isSelected = current !== null && keyOf(item) === keyOf(current);
                  return (
                    <tr key={keyOf(item)} className={isSelected ? 'is-selected' : ''}>
                      <td><button type="button" className="link-button" aria-pressed={isSelected} onClick={() => setSelected(keyOf(item))}>{keyOf(item)}</button></td>
                      <td className="num">{item.setups}</td>
                      <td className="num">{item.discoveries}</td>
                      <td className="num">{item.planned ? `${item.studied} of ${item.planned}` : ''}</td>
                      <td>{localTime(item.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {book && <TodayView book={book} lock={lock} onBook={setBook} />}
          {book && <BookView book={book} />}
          {book && <ExamView book={book} examFrom={lock?.examFrom ?? null} examLog={examLog} onExamined={setBook} />}
          {screen && <ScreenTimeView log={screen} />}
        </>
      ) : <p className="is-muted">Nothing studied yet. Ask the agent to study an archived market; its book and screen time show here, with the measurements behind them.</p>}
    </Section>
  );
}

export function StudyPage() {
  const [status, setStatus] = useState<ArchiveStatus | null>(null);
  const [markets, setMarkets] = useState<readonly StudyMarketSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const accountServer = useStore(session, (state) => state.account?.server ?? null);
  const reloadMarkets = () => void terminal.request('study.markets', {}).then(setMarkets).catch((failure: Error) => log(failure.message, 'Study'));
  const show = (next: ArchiveStatus) => {
    setStatus(next);
    setError(null);
  };
  useEffect(() => terminal.on('archive', show), []);
  // A study run writes books and screen time as it goes; the list follows it, at most every few seconds.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = terminal.on('studyRun', () => {
      timer ??= setTimeout(() => {
        timer = null;
        reloadMarkets();
      }, MARKETS_RELOAD_MS);
    });
    return () => {
      stop();
      if (timer) clearTimeout(timer);
    };
  }, []);
  // The archive and the study are kept per server, so both are read again when the account changes.
  useEffect(() => {
    setMarkets([]);
    void terminal.request('archive.status', {}).then(show).catch((failure: Error) => setError(failure.message));
    if (accountServer) reloadMarkets();
  }, [accountServer]);
  if (error && !status) return <div className="page-scroll single"><EmptyState title="The study needs an MT5 account" detail={error} /></div>;
  if (!status) return <div className="page-scroll single"><EmptyState title="Loading the archive" detail="One moment." /></div>;
  return (
    <div className="page-scroll single study-page">
      <div className="section-header-row">
        <h2>Study</h2>
        {status.server && <span className="is-muted">{status.server}</span>}
      </div>
      {!status.server ? <EmptyState title="Sign in to an MT5 account" detail="The bar archive and the study are kept per broker server." /> : (
        <>
          <ArchiveSection status={status} />
          <RunSection series={status.series} />
          <MarketsSection markets={markets} onReload={reloadMarkets} />
        </>
      )}
    </div>
  );
}
