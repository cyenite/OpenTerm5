import { bookSections, exitWords, setupStates, type BookSetup, type SetupEvidence, type StudyBook } from '../../../shared/study';
import { StatusPill } from '../ui/Controls';

const localDate = (time: number) => new Date(time).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
const qText = (q: number) => (q < 0.001 ? 'q < 0.001' : `q ${q.toFixed(3)}`);

function valueText(evidence: SetupEvidence, value: number | null): string {
  if (value === null || Number.isNaN(value)) return 'n/a';
  if (evidence.metric === 'rate' || evidence.metric === 'events') return `${Math.round(value * 100)}%`;
  if (evidence.metric === 'R') return `${value >= 0 ? '+' : ''}${value.toFixed(2)}R`;
  return value.toFixed(3);
}

const metricLabel = { rate: 'of event days', mean: 'mean', R: 'per trade', events: 'of days' } as const;

interface EvidenceProps {
  evidence: SetupEvidence;
}

function Evidence({ evidence }: EvidenceProps) {
  const isDiscovery = evidence.q !== null && evidence.q <= 0.1;
  const interval = evidence.low !== null && evidence.high !== null ? ` (95% ${valueText(evidence, evidence.low)} to ${valueText(evidence, evidence.high)})` : '';
  return (
    <div className="study-evidence">
      <p>
        <StatusPill status={isDiscovery ? 'ok' : 'idle'} label={evidence.q === null ? 'No test' : `${isDiscovery ? 'Discovery' : 'Not a discovery'}, ${qText(evidence.q)}`} />
        <span><b>{valueText(evidence, evidence.value)}</b> {metricLabel[evidence.metric]}{interval}</span>
        {evidence.periods > 0 && <span>{evidence.agreeing} of {evidence.periods} periods agree</span>}
        <span className="is-muted">{evidence.events} events over {evidence.days} days, measured {localDate(evidence.measuredAt)} among {evidence.tests} {evidence.tests === 1 ? 'test' : 'tests'}</span>
      </p>
      <details>
        <summary>Full measurement</summary>
        <pre>{evidence.text}</pre>
      </details>
    </div>
  );
}

interface SetupBlockProps {
  setup: BookSetup;
}

function SetupBlock({ setup }: SetupBlockProps) {
  return (
    <article className={`study-setup${setup.state === 'retired' ? ' is-retired' : ''}`}>
      <header>
        <h4>{setup.name}</h4>
        {setup.state === 'retired' && <StatusPill status="closed" label="Retired" />}
      </header>
      <p className="study-prose">{setup.description}</p>
      <dl className="study-conditions">
        <dt>When</dt><dd><code>{setup.when}</code></dd>
        {setup.then && <><dt>Then</dt><dd><code>{setup.then}</code></dd></>}
        {setup.side && <><dt>Trade</dt><dd>{setup.side === 'long' ? 'Long' : 'Short'}, stop <code>{setup.stop}</code>{setup.target && <>, target <code>{setup.target}</code></>}, {exitWords(setup.holdDays)}</dd></>}
      </dl>
      <Evidence evidence={setup.evidence} />
      {setup.modifiers.length > 0 && (
        <ul className="study-modifiers">
          {setup.modifiers.map((modifier) => (
            <li key={modifier.condition}>
              <StatusPill status={modifier.q !== null && modifier.q <= 0.1 ? 'ok' : 'idle'} label={modifier.q === null ? 'No test' : qText(modifier.q)} />
              <span>{modifier.text}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

interface BookViewProps {
  book: StudyBook;
}

export function BookView({ book }: BookViewProps) {
  return (
    <div className="study-book">
      <div className="study-book-title">
        <h3>{book.symbol} {book.timeframe}</h3>
        <span className="is-muted">Updated {localDate(book.updatedAt)}</span>
      </div>
      {bookSections.map((section) => {
        const note = book.notes.find((candidate) => candidate.section === section.key);
        return note ? (
          <section key={section.key} className="study-note">
            <h4>{section.label}</h4>
            <p className="study-prose">{note.text}</p>
          </section>
        ) : null;
      })}
      {setupStates.map((state) => {
        const setups = book.setups.filter((setup) => setup.state === state.key);
        return setups.length ? (
          <section key={state.key} className="study-setups">
            <h4>{state.label} setups</h4>
            {setups.map((setup) => <SetupBlock key={setup.name} setup={setup} />)}
          </section>
        ) : null;
      })}
      {!book.setups.length && <p className="is-muted">No setups yet. The agent writes a setup here once it is measured and survives the false discovery check.</p>}
    </div>
  );
}
