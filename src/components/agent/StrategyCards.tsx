import { useState } from 'react';
import { runStore } from '../../lib/agent/run';
import { approveStrategy, editStrategyRule, reopenStrategy, strategyStore } from '../../lib/agent/strategy';
import { ENOUGH_TRADES, honestyPeriods, verdictOf } from '../../lib/agent/honesty-model';
import { signedR } from '../../lib/agent/run-report-model';
import { isOpen, openPoints, partLabel, periodLabel, setupEstimate, WAKE_COST, type StrategyRule } from '../../lib/agent/strategy-model';
import { startSetupRun } from '../../lib/agent/strategy-start';
import { useStore } from '../../lib/store';
import { DemoStart } from './DemoJournal';

interface RuleRowProps {
  rule: StrategyRule;
  index: number;
  isLocked: boolean;
}

function RuleRow({ rule, index, isLocked }: RuleRowProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const isEditing = draft !== null;
  const save = () => {
    if (draft?.trim()) editStrategyRule(index, draft);
    setDraft(null);
  };
  return (
    <li className={`agent-card-rule${isOpen(rule) ? ' is-open' : ''}`}>
      <span className="agent-card-dot" aria-label={isOpen(rule) ? 'Open' : 'Clear'} />
      <div className="agent-card-rule-body">
        {isEditing ? (
          <form onSubmit={(event) => { event.preventDefault(); save(); }}>
            <label className="agent-card-rule-part" htmlFor={`rule-${index}`}>{partLabel(rule.part)}</label>
            <textarea id={`rule-${index}`} value={draft} rows={3} autoFocus onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setDraft(null); }} />
            <div className="agent-card-actions">
              <button type="submit" className="is-primary" disabled={!draft.trim()}>Save rule</button>
              <button type="button" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </form>
        ) : (
          <>
            <p><b>{partLabel(rule.part)}</b> {rule.rule}{rule.isEdited && <span className="agent-card-edited"> (yours)</span>}</p>
            {rule.when && <code>{rule.when}</code>}
            {isOpen(rule) && <p className="agent-card-question">Open: {rule.question}</p>}
          </>
        )}
      </div>
      {!isEditing && !isLocked && <button type="button" className="agent-card-edit" aria-label={`Edit the ${partLabel(rule.part)} rule`} onClick={() => setDraft(rule.rule)}>Edit</button>}
    </li>
  );
}

const verdictTones = { holds: ' is-up', unproven: ' is-warn', noEdge: ' is-down' } as const;

// The rules traded mechanically over the kept history (rules_test): the verdict, the evidence and
// what the check could not test.
function RulesCheckView() {
  const check = useStore(strategyStore, (state) => state.check);
  if (!check) return null;
  const { result, spec } = check;
  const verdict = verdictOf(result.verdict);
  const years = (check.lastDay - check.firstDay + 1) / 365.25;
  const interval = result.interval ? ` (95% ${signedR(result.interval.low)} to ${signedR(result.interval.high)})` : '';
  return (
    <div className="agent-card-check">
      <div className="agent-card-check-head">
        <span className="agent-card-cap">Honesty check</span>
        <span className={`agent-card-tag${verdictTones[result.verdict]}`}>{verdict.label}</span>
      </div>
      <p>{result.trades} trades over {years.toFixed(1)} years of {spec.symbol} {spec.timeframe} with {spec.costPips} pip{spec.costPips === 1 ? '' : 's'} of costs: {signedR(result.averageR)} a trade{interval}.</p>
      <p className="agent-card-note">{result.periods.map((period, index) => `${honestyPeriods[index].label}: ${signedR(period.averageR)}`).join(' · ')}</p>
      {result.trades < ENOUGH_TRADES && <p className="agent-card-question">Too few trades to tell skill from luck.</p>}
      {check.judgment.length > 0 && <p className="agent-card-note">Judgment, not tested: {check.judgment.join(', ')}.</p>}
    </div>
  );
}

// The strategy as rules: each part clear or open, editable in place, approved before any run.
export function StrategyCard() {
  const card = useStore(strategyStore, (state) => state.card);
  const error = useStore(strategyStore, (state) => (state.setup ? null : state.error));
  const isStarted = useStore(strategyStore, (state) => state.startedSessionId !== null);
  if (!card) return null;
  const open = openPoints(card);
  const tag = card.isApproved ? { label: 'Approved', tone: ' is-up' } : open.length ? { label: `${open.length} open point${open.length === 1 ? '' : 's'}`, tone: ' is-warn' } : { label: 'Ready to approve', tone: '' };
  return (
    <section className="agent-card" aria-label="Strategy card">
      <header className="agent-card-head">
        <strong>{card.name}</strong>
        <span className={`agent-card-tag${tag.tone}`}>{tag.label}</span>
      </header>
      <p className="agent-card-source">{card.source && /^https?:\/\//.test(card.source) ? `From ${card.source}` : 'Described in the chat'}</p>
      <ol className="agent-card-rules">
        {card.rules.map((rule, index) => <RuleRow key={`${rule.part}-${index}`} rule={rule} index={index} isLocked={isStarted} />)}
      </ol>
      <RulesCheckView />
      {open.length > 0 && <p className="agent-card-note">A run cannot start until every point is clear. Answer the agent's question, or edit the rule yourself.</p>}
      {!isStarted && (
        <div className="agent-card-actions">
          {card.isApproved
            ? <button type="button" onClick={reopenStrategy}>Change rules</button>
            : <button type="button" className="is-primary" disabled={open.length > 0} onClick={() => void approveStrategy()}>Approve rules</button>}
        </div>
      )}
      {error && <p className="agent-card-error" role="alert">{error}</p>}
    </section>
  );
}

// The run the agent proposes, with what it should cost, and Start run once the rules are approved.
export function SetupCard() {
  const setup = useStore(strategyStore, (state) => state.setup);
  const error = useStore(strategyStore, (state) => state.error);
  const progress = useStore(strategyStore, (state) => state.progress);
  const isApproved = useStore(strategyStore, (state) => !!state.card?.isApproved);
  const isStarted = useStore(strategyStore, (state) => state.startedSessionId !== null);
  const isRunGoing = useStore(runStore, (state) => state.state !== 'off' && state.state !== 'finished');
  if (!setup) return null;
  const estimate = setupEstimate(setup, WAKE_COST);
  const hint = isStarted ? 'Started: the run is in its own tab.' : !isApproved ? 'Approve the rules first.' : isRunGoing ? 'End the current run first.' : null;
  return (
    <section className="agent-card" aria-label="Run setup">
      <header className="agent-card-head"><strong>Run setup</strong></header>
      <dl className="agent-card-rows">
        <div><dt>Market</dt><dd>{setup.symbol}</dd></div>
        <div><dt>Period</dt><dd>{periodLabel(setup)}</dd></div>
        <div><dt>Charts</dt><dd>{[`${setup.focus} large`, ...setup.context].join(', ')}</dd></div>
        <div><dt>Risk per trade</dt><dd>{setup.riskPercent}%</dd></div>
        <div><dt>Budget</dt><dd>${setup.budget.toFixed(2)}</dd></div>
      </dl>
      <p className="agent-card-note">About {estimate.wakes} wake{estimate.wakes === 1 ? '' : 's'} over {estimate.tradingDays} trading day{estimate.tradingDays === 1 ? '' : 's'}: roughly ${estimate.cost.toFixed(2)} and {estimate.minutes} minute{estimate.minutes === 1 ? '' : 's'}. Any history the period lacks is downloaded first.</p>
      {progress && <p className="agent-card-progress" role="status">{progress}…</p>}
      {!isStarted && (
        <div className="agent-card-actions">
          <button type="button" className="is-primary" disabled={!isApproved || isRunGoing || !!progress} onClick={() => void startSetupRun()}>Start run</button>
          <DemoStart isBlocked={!isApproved || isRunGoing || !!progress} />
        </div>
      )}
      {hint && !progress && <p className="agent-card-note">{hint}</p>}
      {error && <p className="agent-card-error" role="alert">{error}</p>}
    </section>
  );
}
