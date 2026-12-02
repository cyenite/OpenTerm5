import { useState } from 'react';
import { demoStore, setDemoLimits, startDemoRun } from '../../lib/agent/demo';
import { demoEntryKinds, demoLimits } from '../../lib/agent/demo-model';
import { useStore } from '../../lib/store';

const SHOWN = 12;

const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const kindLabel = (key: string) => demoEntryKinds.find((kind) => kind.key === key)?.label ?? key;

interface DemoStartProps {
  isBlocked: boolean;
}

// On the setup card: the run's limits, a plain word on what it does, and Start on demo.
export function DemoStart({ isBlocked }: DemoStartProps) {
  const limits = useStore(demoStore, (state) => state.limits);
  const [isOpen, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isStarting, setStarting] = useState(false);
  if (!isOpen) return <button type="button" disabled={isBlocked} onClick={() => setOpen(true)}>Trade on demo…</button>;
  const start = async () => {
    setStarting(true);
    const problem = await startDemoRun();
    setStarting(false);
    setError(problem);
    if (!problem) setOpen(false);
  };
  return (
    <div className="agent-card-demo">
      <p className="agent-card-note">Trades these rules live on the demo account you are signed in to, with real orders on that demo account, within these limits. A live account is refused.</p>
      <dl className="agent-card-rows">
        {demoLimits.map((limit) => (
          <div key={limit.key}>
            <dt><label htmlFor={`demo-${limit.key}`}>{limit.label}</label></dt>
            <dd>
              <input id={`demo-${limit.key}`} type="number" min={limit.min} max={limit.max} step={limit.step} value={limits[limit.key]} onChange={(event) => setDemoLimits({ [limit.key]: Number(event.target.value) })} />
              {limit.unit && <span> {limit.unit}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="agent-card-actions">
        <button type="button" className="is-primary" disabled={isStarting} onClick={() => void start()}>{isStarting ? 'Starting…' : 'Start on demo'}</button>
        <button type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {error && <p className="agent-card-error" role="alert">{error}</p>}
    </div>
  );
}

// The demo journal under the conversation: every order, change, close and refusal, newest last.
export function DemoJournal() {
  const journal = useStore(demoStore, (state) => state.journal);
  const isOn = useStore(demoStore, (state) => state.isOn);
  const login = useStore(demoStore, (state) => state.login);
  const day = useStore(demoStore, (state) => state.day);
  if (!journal.length) return null;
  return (
    <details className="agent-forecasts">
      <summary>
        <strong>Demo trading</strong>
        <span>{isOn ? `on account ${login}` : 'ended'}{day ? ` · ${day.trades} trade${day.trades === 1 ? '' : 's'} today` : ''}{day?.isHalted ? ' · stopped for the day' : ''}</span>
      </summary>
      <ol className="agent-forecasts-list agent-demo-journal">
        {journal.slice(-SHOWN).map((line) => (
          <li key={`${line.time}-${line.text}`}>
            <span><time>{clock(line.time)}</time> <b>{kindLabel(line.kind)}</b> {line.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}
