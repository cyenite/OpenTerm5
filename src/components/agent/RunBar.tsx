import { useActiveBacktest } from '../../lib/backtest/runtime';
import { rMultiple } from '../../lib/backtest/stats';
import { formatTime } from '../../lib/format';
import { addRunBudget, isBudgetSpent, pauseRun, resumeRun, runStates, runStore, sendDuringRun, setRunSpeed, stopRun } from '../../lib/agent/run';
import { runPaces, runSpeeds, type RunSpeed } from '../../lib/agent/run-pace';
import { agentStore } from '../../lib/agent/agent';
import { replay } from '../../lib/replay-session';
import { useStore } from '../../lib/store';
import { StatusPill } from '../ui/Controls';

const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}`;

// The backtest run the agent is driving: where it is, how far through, how it is doing, and the
// controls. Shown above the conversation while a run exists.
export function RunBar() {
  const run = useStore(runStore, (state) => state);
  const clock = useStore(replay, (state) => state.session?.time ?? null);
  const item = useActiveBacktest();
  if (run.state === 'off') return null;
  const state = runStates.find((candidate) => candidate.key === run.state)!;
  const book = item?.id === run.sessionId ? item.book : null;
  const rs = (book?.trades ?? []).map(rMultiple).filter((value): value is number => value !== null);
  const total = rs.reduce((sum, value) => sum + value, 0);
  const wins = rs.filter((value) => value > 0).length;
  const span = run.until !== null && run.startedAt !== null ? run.until - run.startedAt : null;
  const progress = span && clock !== null && run.startedAt !== null ? Math.min(1, Math.max(0, (clock - run.startedAt) / span)) : null;
  const isActive = run.state === 'playing' || run.state === 'thinking' || run.state === 'asking';
  return (
    <section className={`runbar agent-run is-${run.state}`} aria-label="Backtest run">
      <div className="agent-run-head">
        <StatusPill status={state.tone} label={run.kind === 'demo' && run.state === 'playing' ? 'Live on demo' : state.label} />
        <span className="agent-run-clock">{clock === null ? '' : formatTime(clock, false)}</span>
        {isActive
          ? <button type="button" className="pill tap agent-run-pill" onClick={pauseRun}>Pause</button>
          : run.state === 'paused' && (isBudgetSpent(run) && run.budgetStep !== null
            ? <button type="button" className="pill tap agent-run-pill is-go" onClick={() => void addRunBudget()}>Add ${run.budgetStep.toFixed(2)} and resume</button>
            : <button type="button" className="pill tap agent-run-pill is-go" onClick={() => void resumeRun()}>Resume</button>)}
        <button type="button" className="pill tap agent-run-pill" onClick={stopRun} title="End the run; the backtest stays open">End run</button>
      </div>
      {progress !== null && <div className="prog agent-run-progress" role="progressbar" aria-label="Run progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><span style={{ width: `${progress * 100}%` }} /></div>}
      <dl className="agent-run-stats">
        <div className="stat"><dt>Trades</dt><dd>{book?.trades.length ?? 0}</dd></div>
        <div className="stat"><dt>Won</dt><dd>{rs.length ? `${Math.round((wins / rs.length) * 100)}%` : '-'}</dd></div>
        <div className="stat"><dt>Net</dt><dd className={total > 0 ? 'is-up' : total < 0 ? 'is-down' : ''}>{rs.length ? `${signed(total)}R` : '-'}</dd></div>
        <div className="stat"><dt>Drawdown</dt><dd>{book ? `${book.maxDrawdownPercent.toFixed(1)}%` : '-'}</dd></div>
        <div className="stat"><dt>Wakes</dt><dd>{run.wakes}</dd></div>
        <div className="stat"><dt>Cost</dt><dd title={run.budget === null ? 'What the run has cost so far' : `What the run has cost so far, of its $${run.budget.toFixed(2)} budget`}>${run.spent.toFixed(2)}{run.budget !== null && <small> / ${run.budget.toFixed(2)}</small>}</dd></div>
      </dl>
      {run.kind === 'backtest' && (
        <label className="agent-run-speed" title="How fast the run plays between wakes. Auto moves the chart six bars a second while waiting, three with a trade open, and one and a half when price nears a level a watch waits on.">
          <span>Speed</span>
          <select className="plain" value={run.speed} aria-label="Run speed" onChange={(event) => setRunSpeed(event.target.value as RunSpeed)}>
            {runSpeeds.map((speed) => <option key={speed} value={speed}>{speed === 'auto' ? 'Auto' : speed}</option>)}
          </select>
          {run.speed === 'auto' && run.state === 'playing' && run.pace && <em>{runPaces.find((pace) => pace.key === run.pace)!.label}</em>}
        </label>
      )}
      {run.note && <p className="agent-run-note is-strong" role="status">{run.note}</p>}
      {run.queued && <p className="agent-run-note">Your message goes to the agent when it finishes this turn.</p>}
    </section>
  );
}

// A question the agent asked during a run, with its choices to tap; typing an answer works too.
export function RunQuestion() {
  const question = useStore(runStore, (state) => state.question);
  const isAsking = useStore(runStore, (state) => state.state === 'asking');
  const isIntake = useStore(runStore, (state) => state.state === 'off' || state.state === 'finished');
  const isAgentBusy = useStore(agentStore, (state) => !!state.conversation?.isRunning);
  // Outside a run the agent asks while writing the strategy; the question shows once its turn ends.
  if (!question || !(isAsking || (isIntake && !isAgentBusy))) return null;
  return (
    <section className="agent-question" aria-label="The agent asks">
      <p>{question.text}</p>
      {question.choices.length > 0 && (
        <div className="agent-question-choices">
          {question.choices.map((choice) => <button key={choice} type="button" className="sugg tap" onClick={() => void sendDuringRun(choice)}>{choice}</button>)}
        </div>
      )}
    </section>
  );
}
