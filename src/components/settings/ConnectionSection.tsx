import { useEffect, useState } from 'react';
import type { ConnectionSettings } from '../../../shared/protocol';
import { session, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { JournalingPlatformField } from '../journaling/JournalingPlatformField';

const linkStates = {
  open: { text: 'Connected', tone: 'is-good' },
  connecting: { text: 'Connecting…', tone: 'is-busy' },
  closed: { text: 'Disconnected', tone: 'is-bad' },
  idle: { text: 'Not connected', tone: '' },
} as const;

// Saving reconnects the trade server, so a wrong address is refused before anything disconnects.
function TradeServerCard() {
  const link = useStore(session, (state) => state.link);
  const [saved, setSaved] = useState<ConnectionSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  useEffect(() => {
    void terminal.settings().then((settings) => { setSaved(settings); setAddress(settings.webEndpoint); }).catch((reason: Error) => setError(reason.message));
  }, []);
  const isSame = !saved || address === saved.webEndpoint;
  const isBlocked = !saved || isSaving || link.state === 'connecting';
  const save = async () => {
    if (!saved || isBlocked) return;
    setIsSaving(true);
    setError(null);
    try {
      const endpoint = new URL(address);
      if (endpoint.protocol !== 'wss:' || endpoint.username || endpoint.password || endpoint.hash) {
        throw new Error('Enter a secure WebSocket endpoint (wss://) without credentials or a fragment.');
      }
      const next = { ...saved, webEndpoint: address };
      await terminal.saveSettings(next);
      setSaved(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Connection settings could not be saved.');
    } finally {
      setIsSaving(false);
    }
  };
  const state = linkStates[link.state];
  return (
    <form className="card st-pad" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="st-ttl">Trade server</div>
      <label className="st-lab" htmlFor="connection-address">Server address</label>
      <input id="connection-address" className="st-inp plain is-mono" value={address} disabled={!saved || isSaving} placeholder="wss://web.metatrader.app/terminal" spellCheck={false} autoComplete="off" onChange={(event) => { setAddress(event.target.value); setError(null); }} />
      <p className="st-hint">Advanced. The Accounts page fills this in from the trade server you pick, so you rarely need to change it.</p>
      {error && <p role="alert" className="st-ban is-bad">{error}</p>}
      <div className="kv st-status"><span>Status</span><span role="status"><i className={state.tone} aria-hidden />{state.text}{link.error ? `: ${link.error}` : ''}</span></div>
      <p className="st-hint">Applying disconnects from the trade server and connects again. Positions and orders stay at the broker.</p>
      <div className="st-row">
        <button type="button" className="pill st-btn tap" aria-disabled={isSame || isSaving} onClick={() => { if (saved && !isSaving) { setAddress(saved.webEndpoint); setError(null); } }}>Revert</button>
        <button type="submit" className="st-go tap" aria-disabled={isBlocked}>Apply and reconnect</button>
      </div>
    </form>
  );
}

export function ConnectionSection() {
  return (
    <>
      <h2 className="settings-title">Connection</h2>
      <p className="settings-lead">Where OpenTerm connects. You rarely need to change either address.</p>
      <div className="settings-columns is-even">
        <TradeServerCard />
        <JournalingPlatformField />
      </div>
    </>
  );
}
