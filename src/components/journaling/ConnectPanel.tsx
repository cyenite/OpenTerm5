import { useState } from 'react';
import { connectFlows, normalizeCode, type JournalingView } from '../../../shared/journaling';
import { journaling, journalingStore } from '../../lib/journaling';
import { openDialog } from '../../lib/workspace';
import { Callout } from '../ui/Controls';
import { Dot, PageTitle } from '../pages/WorkPage';

interface CodeFieldProps {
  isBusy: boolean;
}

// A code from Tradescribe's connect page, typed by the user, so it is exchanged without a prompt.
export function CodeField({ isBusy }: CodeFieldProps) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isValid = !!normalizeCode(code);
  const redeem = async () => {
    if (!isValid || isBusy) return;
    setError(null);
    try {
      journalingStore.set({ view: await journaling.request('journaling.redeem', { code }) });
      setCode('');
    } catch (reason) { setError((reason as Error).message); }
  };
  return (
    <form className="wcode-form" onSubmit={(event) => { event.preventDefault(); void redeem(); }}>
      <label className="frow">
        <span className="frow-text">
          <span className="frow-label">Have a code?</span>
          <small className="frow-hint" id="journal-code-hint">Tradescribe shows one when you connect OpenTerm from its Accounts or Import page.</small>
        </span>
        <input className="plain fbox is-text is-mono is-code" value={code} placeholder="ABCD-EFGH" maxLength={12} autoComplete="off" spellCheck={false} aria-describedby="journal-code-hint" onChange={(event) => setCode(event.target.value)} />
        <button type="submit" className="pill tap" aria-disabled={!isValid || isBusy}>Connect with code</button>
      </label>
      {error && <Callout tone="bad" title="The code did not work.">{error}</Callout>}
    </form>
  );
}

interface BrowserConnectProps {
  view: JournalingView;
  label: string;
}

export function BrowserConnect({ view, label }: BrowserConnectProps) {
  const [error, setError] = useState<string | null>(null);
  const isWaiting = view.flow !== 'idle';
  const connect = async () => {
    if (isWaiting) return;
    setError(null);
    try { journalingStore.set({ view: await journaling.request('journaling.connect', {}) }); }
    catch (reason) { setError((reason as Error).message); }
  };
  const cancel = () => void journaling.request('journaling.cancelConnect', {}).catch(() => undefined);
  return (
    <>
      <div className="wstep-row">
        <button type="button" className="pill is-primary tap" aria-disabled={isWaiting} onClick={connect}>{label}</button>
        {view.flow === 'browser' && <button type="button" className="pill tap" onClick={cancel}>Cancel</button>}
        {isWaiting && <span className="wwait" role="status"><span className="busy" aria-hidden /> {connectFlows.find((flow) => flow.key === view.flow)?.label}</span>}
      </div>
      {error && <Callout tone="bad" title="Not connected.">{error}</Callout>}
    </>
  );
}

const points = [
  { title: 'Automatic', detail: 'Trades arrive as they close, and earlier ones from the last 90 days on first sync.' },
  { title: 'Verified', detail: "They come from MT5's own deal records, so Tradescribe marks them as verified." },
  { title: 'Reviewed here', detail: "Rate, tag and note today's trades without leaving the terminal." },
  { title: 'Free', detail: 'For up to 20 trades a month.' },
] as const;

interface ConnectPanelProps {
  view: JournalingView;
}

export function ConnectPanel({ view }: ConnectPanelProps) {
  return (
    <>
      <PageTitle state={<><Dot tone="neutral" />Not connected</>} title="Journal every trade automatically" detail="Connect Tradescribe and OpenTerm sends the deals of the account you are logged in to straight to your trading journal." />
      <div className="fgroup">
        {points.map((point) => (
          <div className="frow" key={point.title}>
            <span className="frow-text">
              <span className="frow-label">{point.title}</span>
              <small className="frow-hint">{point.detail}</small>
            </span>
          </div>
        ))}
      </div>
      <div className="fgroup is-padded">
        <BrowserConnect view={view} label="Connect Tradescribe" />
      </div>
      <div className="fgroup">
        <CodeField isBusy={view.flow !== 'idle'} />
      </div>
      <p className="wsec-note">
        Journals to {view.platformUrl}.{' '}
        <button type="button" className="plain tap wlink" onClick={() => openDialog({ kind: 'connection' })}>Change the address</button>
      </p>
    </>
  );
}
