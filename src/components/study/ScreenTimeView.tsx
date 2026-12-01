import { screenOutcomes, screenSteps, type ScreenDay, type ScreenForecast, type ScreenLog } from '../../../shared/study';
import { summarizeScreen, recognitionVerdicts, type ScreenScores } from '../../lib/study/screen-score';
import { StatusPill } from '../ui/Controls';

const DAY_MS = 86_400_000;
const tradingDate = (day: number) => new Date(day * DAY_MS).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const percent = (value: number) => `${Math.round(value * 100)}%`;
const fixed = (value: number | null) => (value === null ? 'n/a' : value.toFixed(3));
const stepLabel = (key: string) => screenSteps.find((step) => step.key === key)?.label ?? key;
const verdictTones = { waiting: 'idle', clear: 'ok', remembering: 'failed' } as const;

interface ScoresLineProps {
  scores: ScreenScores;
}

function ScoresLine({ scores }: ScoresLineProps) {
  if (!scores.days) return <span className="is-muted">No days yet</span>;
  return <span>{scores.days} {scores.days === 1 ? 'day' : 'days'}, Brier <b>{fixed(scores.brier)}</b> against {fixed(scores.baseBrier)} for the base rates; skill {scores.skill === null ? 'n/a' : `${scores.skill >= 0 ? '+' : ''}${percent(scores.skill)}`}</span>;
}

interface ForecastLineProps {
  forecast: ScreenForecast;
}

function ForecastLine({ forecast }: ForecastLineProps) {
  const odds = screenOutcomes.map(({ key }) => `${key} ${percent(forecast.odds[key])}`).join(', ');
  return (
    <>
      <dt>{stepLabel(forecast.step)}</dt>
      <dd>{odds}{forecast.outcome && <>; closed <b>{forecast.outcome}</b> ({forecast.move! >= 0 ? '+' : ''}{forecast.move!.toFixed(2)} daily ATR), Brier {fixed(forecast.brier)} against {fixed(forecast.baseBrier)}</>}</dd>
    </>
  );
}

interface ScreenDayBlockProps {
  day: ScreenDay;
  number: number;
}

function ScreenDayBlock({ day, number }: ScreenDayBlockProps) {
  return (
    <article className="study-setup">
      <header>
        <h4>Day {number}</h4>
        <StatusPill status="idle" label={day.isNamed ? 'Named' : 'Blind'} />
        <span className="is-muted">{tradingDate(day.day)}</span>
      </header>
      <dl className="study-facts">
        {day.forecasts.map((forecast) => <ForecastLine key={forecast.step} forecast={forecast} />)}
      </dl>
      {day.tell && <p className="study-prose">{day.tell}</p>}
      {day.forecasts.length > 0 && (
        <details className="study-evidence">
          <summary>Plans</summary>
          {day.forecasts.map((forecast) => <p key={forecast.step} className="study-prose"><b>{stepLabel(forecast.step)}.</b> {forecast.plan}</p>)}
        </details>
      )}
    </article>
  );
}

interface ScreenTimeViewProps {
  log: ScreenLog;
}

export function ScreenTimeView({ log }: ScreenTimeViewProps) {
  const summary = summarizeScreen(log);
  const verdict = recognitionVerdicts.find((candidate) => candidate.key === summary.verdict)!;
  const open = log.days.find((day) => day.endedAt === null);
  const finished = log.days.map((day, index) => ({ day, number: index + 1 })).filter(({ day }) => day.endedAt !== null).reverse();
  const peers = log.peers.map((peer) => `${peer.symbol} (${peer.correlation >= 0 ? '+' : ''}${peer.correlation.toFixed(2)})`).join(', ');
  return (
    <div className="study-book">
      <div className="study-book-title">
        <h3>Screen time</h3>
        <span className="is-muted">{log.symbol} {log.timeframe}, {summary.finished} of {summary.planned} days studied</span>
      </div>
      <p className="study-prose is-muted">Days are drawn from before {tradingDate(log.examFrom)}; the months from then on stay unseen for the exam. Most are blind, some named to check the model is reading the days rather than remembering them.{peers && ` Shown beside each day: ${peers}.`}</p>
      <dl className="study-facts">
        <dt>Blind</dt><dd><ScoresLine scores={summary.blind} /></dd>
        <dt>Named</dt><dd><ScoresLine scores={summary.named} /></dd>
        <dt>Memory</dt><dd><StatusPill status={verdictTones[summary.verdict]} label={verdict.label} />{summary.p !== null && <span className="is-muted"> p {fixed(summary.p)}, named against blind</span>}</dd>
      </dl>
      {open && <p className="is-muted">Day {log.days.indexOf(open) + 1} is open at the {stepLabel(open.step)}.</p>}
      {finished.length > 0 && (
        <section className="study-setups">
          <h4>Days studied</h4>
          {finished.map(({ day, number }) => <ScreenDayBlock key={day.day} day={day} number={number} />)}
        </section>
      )}
    </div>
  );
}
