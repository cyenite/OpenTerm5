import { useEffect, useState, type FormEvent } from 'react';
import { archiveTimeframes, type ArchiveSeries, type ArchiveTimeframe } from '../../../shared/bar-archive';
import { studyRunStates, studyStages, type StudyRun, type StudyRunMarket } from '../../../shared/study';
import { agentLabel, agentStore, isAgentConnected } from '../../lib/agent/agent';
import { log, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { NumberField, Section, SelectField, StatusPill, TextField } from '../ui/Controls';

const DEFAULT_DAYS = 80;
const DEFAULT_BUDGET = 10;
const SHOWN_LINES = 60;
const stateTones = { running: 'running', paused: 'paused', failed: 'failed', finished: 'ok', cancelled: 'closed' } as const;
const dollars = (value: number) => `$${value.toFixed(2)}`;
const tokens = (value: number) => (value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `${Math.round(value / 1e3)}k` : String(value));
const clock = (time: number) => new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const ask = (method: 'study.pause' | 'study.cancel') => () => void terminal.request(method, {}).catch((error: Error) => log(error.message, 'Study'));

interface StageStepsProps {
  market: StudyRunMarket;
  days: number;
  examDays: number;
}

function StageSteps({ market, days, examDays }: StageStepsProps) {
  const at = market.stage === null ? studyStages.length : studyStages.findIndex((stage) => stage.key === market.stage);
  return (
    <ol className="study-stages">
      {studyStages.map((stage, index) => (
        <li key={stage.key} className={index < at ? 'is-done' : index === at ? 'is-current' : ''} aria-current={index === at ? 'step' : undefined}>
          {index < at && <span aria-hidden>✓ </span>}{stage.label}{stage.key === 'screenTime' && index <= at && <span className="is-muted"> {market.studied} of {days}</span>}{stage.key === 'exam' && (examDays ? index <= at && <span className="is-muted"> {market.examined} of {examDays}</span> : <span className="is-muted"> (agent's left out)</span>)}
        </li>
      ))}
    </ol>
  );
}

interface RunProgressProps {
  run: StudyRun;
}

function RunProgress({ run }: RunProgressProps) {
  const [budget, setBudget] = useState(run.budget ?? DEFAULT_BUDGET);
  const state = studyRunStates.find((candidate) => candidate.key === run.state)!;
  const resume = () => void terminal.request('study.resume', { budget }).catch((error: Error) => log(error.message, 'Study'));
  const cost = run.usage.cost === null ? 'cost not reported by this agent' : `${dollars(run.usage.cost)}${run.budget === null ? '' : ` of ${dollars(run.budget)}`}`;
  const lines = run.log.slice(-SHOWN_LINES).reverse();
  const working = run.markets.find((market) => market.stage !== null);
  return (
    <div className="study-run">
      <div className="status-strip">
        <StatusPill status={stateTones[run.state]} label={state.label} />
        {run.agent && <span>on <b>{run.agent}</b></span>}
        <span><b>{cost}</b></span>
        <span>{tokens(run.usage.inputTokens)} tokens in, {tokens(run.usage.outputTokens)} out</span>
        {run.state === 'running' && <button type="button" className="link-button" onClick={ask('study.pause')}>Pause</button>}
        {!state.isOver && <button type="button" className="link-button" onClick={ask('study.cancel')}>Cancel run</button>}
      </div>
      {run.note && <p className={`banner ${run.state === 'failed' ? 'is-bad' : 'is-warn'}`}>{run.note}</p>}
      {state.canResume && (
        <div className="study-resume">
          <NumberField label="Budget" value={budget} min={0.5} step={0.5} suffix="USD" onChange={setBudget} />
          <button type="button" className="is-primary" onClick={resume}>Resume the run</button>
        </div>
      )}
      {run.state === 'running' && working && <p className="study-now"><span className="study-pulse" aria-hidden />{working.symbol} {working.timeframe}: {run.current ?? 'Starting'}</p>}
      <div className="study-table">
        <table className="grid compact">
          <thead><tr><th>Market</th><th>Stages</th></tr></thead>
          <tbody>
            {run.markets.map((market) => (
              <tr key={`${market.symbol}-${market.timeframe}`}>
                <td>{market.symbol} {market.timeframe}</td>
                <td><StageSteps market={market} days={run.days} examDays={run.examDays} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lines.length > 0 && (
        <details className="study-evidence" open={run.state === 'running'}>
          <summary>What the agent did ({run.log.length} steps)</summary>
          <ol className="study-log">
            {lines.map((line, index) => <li key={`${line.time}-${index}`}><span className="is-muted">{clock(line.time)} {line.market}</span> {line.text}</li>)}
          </ol>
        </details>
      )}
    </div>
  );
}

interface RunFormProps {
  series: readonly ArchiveSeries[];
}

function RunForm({ series }: RunFormProps) {
  const view = useStore(agentStore, (state) => state.view);
  const timeframes = archiveTimeframes.filter((timeframe) => series.some((item) => item.timeframe === timeframe));
  const [timeframe, setTimeframe] = useState<ArchiveTimeframe>(timeframes.includes('M5') ? 'M5' : timeframes[0] ?? 'M5');
  const [symbols, setSymbols] = useState('');
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [examDays, setExamDays] = useState(0);
  const [budget, setBudget] = useState(DEFAULT_BUDGET);
  const names = symbols.split(/[\s,]+/).filter(Boolean);
  const isConnected = isAgentConnected(view);
  const isReady = isConnected && names.length > 0;
  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!isReady) return;
    void terminal.request('study.start', { symbols: names, timeframe, days, examDays, budget }).then(() => setSymbols('')).catch((error: Error) => log(error.message, 'Study'));
  };
  if (!timeframes.length) return <p className="is-muted">Download a market's history above first; a run studies archived markets.</p>;
  return (
    <form className="study-download" onSubmit={start}>
      <div className="study-download-row">
        <TextField label="Markets" value={symbols} placeholder="EURUSD, GBPUSD" onChange={setSymbols} />
        <SelectField label="Timeframe" value={timeframe} options={timeframes.map((key) => ({ key, label: key }))} onChange={setTimeframe} />
        <NumberField label="Days of screen time" value={days} min={1} max={80} step={1} onChange={(value) => setDays(Math.round(Math.min(80, Math.max(1, value))))} />
        <NumberField label="Exam days" value={examDays} min={0} max={200} step={1} onChange={(value) => setExamDays(Math.round(Math.min(200, Math.max(0, value))))} />
        <NumberField label="Budget" value={budget} min={0.5} step={0.5} suffix="USD" onChange={setBudget} />
        <button type="submit" className="is-primary" aria-disabled={!isReady}>Start the run</button>
      </div>
      <small className="is-muted">
        {isConnected && view ? `Runs on the AI agent's model, ${agentLabel(view)}; change it in the AI Agent panel.` : 'Connect the AI agent first, in the AI Agent panel.'}
        {' '}The agent gets the study tools only, never a live chart, so the most recent months stay unseen for the exam. Exam days have the agent decide those months day by day once its book is written (about 126 of them; 0 leaves its exam out). The run pauses when the budget is spent.
      </small>
    </form>
  );
}

interface RunSectionProps {
  series: readonly ArchiveSeries[];
}

export function RunSection({ series }: RunSectionProps) {
  const [run, setRun] = useState<StudyRun | null>(null);
  useEffect(() => {
    void terminal.request('study.run', {}).then(setRun).catch((error: Error) => log(error.message, 'Study'));
    return terminal.on('studyRun', setRun);
  }, []);
  const isOver = !run || studyRunStates.find((state) => state.key === run.state)!.isOver;
  return (
    <Section title="Study run" detail="The AI agent studies each market unattended: its character, days of screen time without hindsight, then measuring what it noticed and writing the book.">
      {run && <RunProgress key={run.id} run={run} />}
      {isOver && <RunForm series={series} />}
    </Section>
  );
}
