import { useState } from 'react';
import { examVerdicts, type BookExam, type ExamLog, type ExamSetupResult, type ExamSide, type StudyBook } from '../../../shared/study';
import { discretionVerdicts, MIN_EXAM_DAYS, summarizeExam, type RScores } from '../../lib/study/exam-score';
import { runBookExam } from '../../lib/agent/book-exam';
import { StatusPill } from '../ui/Controls';

const DAY_MS = 86_400_000;
const tradingDate = (day: number) => new Date(day * DAY_MS).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const localDate = (time: number) => new Date(time).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
const percent = (value: number) => `${Math.round(value * 100)}%`;
const signedR = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`;
const verdictTones = { held: 'ok', unclear: 'idle', failed: 'failed', noEdge: 'idle', thin: 'idle' } as const;

function sideText(metric: ExamSetupResult['metric'], side: ExamSide): string {
  if (side.value === null) return `no events in ${side.days} days`;
  if (metric === 'rate') return `${percent(side.value)} against ${side.reference === null ? 'n/a' : percent(side.reference)} on all days (${side.events})`;
  if (metric === 'mean') return `${side.value >= 0 ? '+' : ''}${side.value.toFixed(3)} (${side.events})`;
  return `${signedR(side.value)} a trade (${side.events})`;
}

interface ExamResultsProps {
  exam: BookExam;
  book: StudyBook;
}

function ExamResults({ exam, book }: ExamResultsProps) {
  const { portfolio } = exam;
  return (
    <>
      <p className="is-muted">
        Examined {localDate(exam.ranAt)}{exam.firstDay !== null && exam.lastDay !== null ? `, over ${tradingDate(exam.firstDay)} to ${tradingDate(exam.lastDay)}` : ''}.
        {exam.bookUpdatedAt !== book.updatedAt && ' The book has changed since; examine it again for the book as it is.'}
      </p>
      <dl className="study-facts">
        <dt>Mechanical book</dt>
        <dd>
          {!portfolio ? 'Empty: no trade setup was a discovery in the study, so there was nothing to trade.'
            : portfolio.trades
              ? <>{portfolio.trades} trades from {portfolio.setups} {portfolio.setups === 1 ? 'setup' : 'setups'}: <b>{signedR(portfolio.totalR)}</b>, {signedR(portfolio.averageR!)} a trade (95% {signedR(portfolio.low!)} to {signedR(portfolio.high!)}), {percent(portfolio.winRate!)} won, deepest fall {portfolio.maxDrawdownR.toFixed(1)}R</>
              : `No trades from ${portfolio.setups} ${portfolio.setups === 1 ? 'setup' : 'setups'} on these months.`}
        </dd>
      </dl>
      <div className="study-table">
        <table className="grid compact">
          <thead><tr><th>Setup</th><th>In the study</th><th>In the exam</th><th>Verdict</th></tr></thead>
          <tbody>
            {exam.setups.map((setup) => (
              <tr key={setup.name}>
                <td>{setup.name}</td>
                <td>{sideText(setup.metric, setup.study)}</td>
                <td>{sideText(setup.metric, setup.exam)}</td>
                <td><StatusPill status={verdictTones[setup.verdict]} label={examVerdicts.find((verdict) => verdict.key === setup.verdict)!.label} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const discretionTones = { discretion: 'ok', book: 'idle', neither: 'failed', waiting: 'idle' } as const;
const fixed = (value: number | null) => (value === null ? 'n/a' : value.toFixed(3));
const rLine = (scores: RScores) => (scores.trades ? `${scores.trades} trades, ${signedR(scores.totalR)} (${signedR(scores.averageR!)} a trade, 95% ${signedR(scores.low!)} to ${signedR(scores.high!)})` : 'no trades');

interface AgentExamProps {
  log: ExamLog;
  book: StudyBook;
}

function AgentExam({ log, book }: AgentExamProps) {
  const summary = summarizeExam(log);
  const verdict = discretionVerdicts.find((candidate) => candidate.key === summary.verdict)!;
  return (
    <section className="study-setups">
      <h4>The agent's exam</h4>
      <p className="is-muted">
        {summary.finished} of {summary.planned} exam days decided, blind and in date order.
        {log.bookUpdatedAt !== book.updatedAt && ' It examined an earlier version of the book; the next exam day starts over for the book as it is.'}
      </p>
      <dl className="study-facts">
        <dt>Verdict</dt>
        <dd><StatusPill status={discretionTones[summary.verdict]} label={verdict.label} />{summary.verdict === 'waiting' && <span className="is-muted"> judged from {MIN_EXAM_DAYS} days</span>}</dd>
        <dt>Forecasts</dt>
        <dd>Brier {fixed(summary.brier)} against {fixed(summary.baseBrier)} for the study's base rates{summary.skill === null ? '' : `; skill ${summary.skill >= 0 ? '+' : ''}${percent(summary.skill)}`}</dd>
        <dt>Mechanical book</dt>
        <dd>{rLine(summary.mechanical)}</dd>
        <dt>Agent on the book</dt>
        <dd>
          {summary.mechanical.trades
            ? <>{rLine(summary.agent)}; passed {percent(summary.passRate!)}, which {summary.difference.value >= 0 ? 'saved' : 'cost'} {signedR(Math.abs(summary.difference.value))} (95% {signedR(summary.difference.low!)} to {signedR(summary.difference.high!)}); passing as many at random did as well {percent(summary.controlP!)} of the time</>
            : 'nothing to pass: the mechanical book is empty'}
        </dd>
        <dt>Own trades</dt>
        <dd>{rLine(summary.offBook)}</dd>
      </dl>
    </section>
  );
}

interface ExamViewProps {
  book: StudyBook;
  examFrom: number | null;
  examLog: ExamLog | null;
  onExamined: (book: StudyBook) => void;
}

export function ExamView({ book, examFrom, examLog, onExamined }: ExamViewProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = book.exams.at(-1) ?? null;
  const isReady = !isRunning && examFrom !== null;
  const run = () => {
    if (!isReady) return;
    setIsRunning(true);
    setError(null);
    runBookExam(book.symbol, book.timeframe).then(onExamined, (failure: Error) => setError(failure.message)).finally(() => setIsRunning(false));
  };
  return (
    <div className="study-book">
      <div className="study-book-title">
        <h3>Exam</h3>
        <span className="is-muted">{examFrom === null ? 'No exam window yet' : `The months from ${tradingDate(examFrom)}, never read by the study`}</span>
      </div>
      <p className="study-prose is-muted">The book's setups measured again on months the study never saw. A setup held if its effect kept the direction it had in the study and is clear on those months; the mechanical book trades every discovered trade setup exactly as written. The agent never sees these results, so the book is not tuned to its own exam.</p>
      {error && <p className="banner is-bad">{error}</p>}
      {latest ? <ExamResults exam={latest} book={book} /> : <p className="is-muted">Not examined yet.</p>}
      <div className="button-row">
        <button type="button" className="is-primary" aria-disabled={!isReady} onClick={run}>{isRunning ? 'Examining' : latest ? 'Examine again' : 'Run the exam'}</button>
      </div>
      {examLog ? <AgentExam log={examLog} book={book} /> : <p className="is-muted">The agent has not taken the exam. A study run with exam days, or the exam tools in the AI Agent panel, has it decide the exam days one by one: which book setups to take or pass, and trades of its own.</p>}
    </div>
  );
}
