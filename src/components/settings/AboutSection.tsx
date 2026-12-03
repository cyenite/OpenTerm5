import { updatePhases } from '../../../shared/updates';
import { startTour } from '../../lib/onboarding';
import { session, signingIn, signInName } from '../../lib/session';
import { useStore } from '../../lib/store';
import { requestUpdate, updateStore } from '../../lib/updates';

export function AboutSection() {
  const signIn = useStore(session, signingIn);
  const status = useStore(session, (state) => state.status);
  const update = useStore(updateStore, (state) => state.state);
  const updateLabel = updatePhases.find((item) => item.key === (update?.phase ?? 'idle'))?.label ?? '';
  const isBusy = update?.phase === 'checking' || update?.phase === 'downloading';
  const server = signIn ? `Signing in to ${signInName(signIn)}…` : status?.isConnected ? `Connected to ${status.company ?? 'trade server'}, server build ${status.build}` : 'Not connected';
  return (
    <>
      <h2 className="settings-title" style={{ paddingBottom: 14 }}>About</h2>
      <div className="card st-pad st-about">
        <div className="st-product">OpenTerm</div>
        <p className="st-sub">A cross-platform trading terminal modelled on the MetaTrader 5 desktop workflow.</p>
        <div className="st-about-facts">
          <div className="kv"><span>Updates</span><span>{updateLabel}{update?.version && update.phase !== 'current' ? ` (${update.version})` : ''}</span></div>
          <div className="kv"><span>Trade server</span><span role="status">{server}</span></div>
        </div>
        <p className="st-hint" style={{ marginTop: 12 }}>MetaTrader is a trademark of MetaQuotes Ltd. OpenTerm is not affiliated with MetaQuotes.</p>
        <div className="st-row"><button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => { if (!isBusy) requestUpdate('updates.check', {}); }}>Check for updates</button><button type="button" className="pill st-btn tap" onClick={startTour}>Show the walkthrough</button></div>
      </div>
    </>
  );
}
