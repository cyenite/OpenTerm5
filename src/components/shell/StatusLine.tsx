import { useEffect, useRef, useState } from 'react';
import { syncStatuses } from '../../../shared/sync';
import { openApplicationLog } from '../../lib/commands';
import { journalingStore, showJournaling } from '../../lib/journaling';
import { journalStatus } from '../../lib/journaling-model';
import { session, signInName } from '../../lib/session';
import { useStore } from '../../lib/store';
import { syncStore } from '../../lib/sync';
import { requestUpdate, updateStore } from '../../lib/updates';
import { openSettings } from '../../lib/workspace';
import { Glyph } from '../ui/Glyph';
import { Popover } from '../ui/Popover';

type Tone = 'good' | 'wait' | 'bad' | 'off';

interface Connection {
  readonly tone: Tone;
  readonly text: string;
  readonly meta: string;
  readonly title: string;
}

// The connection in words. Orange waits on something, red is broken, grey needs a login.
export function useConnection(): Connection {
  const link = useStore(session, (state) => state.link);
  const status = useStore(session, (state) => state.status);
  const signIn = useStore(session, (state) => state.signIn);
  const isOpen = link.state === 'open';
  const title = link.url || 'Connection settings';
  if (signIn?.state === 'signing-in' || isOpen && status?.connectionState === 'authenticating') return { tone: 'wait', text: 'Signing in…', meta: '', title };
  if (!isOpen) return { tone: link.state === 'connecting' ? 'wait' : 'bad', text: link.error ?? (link.state === 'connecting' ? 'Connecting…' : 'No connection'), meta: '', title };
  if (signIn?.state === 'failed') return { tone: 'bad', text: 'Sign-in failed', meta: '', title: `${signInName(signIn)}: ${signIn.error ?? 'sign-in failed'}` };
  if (status?.connectionState === 'login-required') return { tone: 'off', text: 'Login required', meta: '', title };
  if (status?.isConnected === false) return { tone: 'bad', text: 'Broker offline', meta: '', title };
  const isReadOnly = status?.isTradeAllowed === false || status?.capabilities?.trading === false;
  return { tone: 'good', text: isReadOnly ? 'Connected · read only' : 'Connected', meta: `${link.latency ?? 0} ms`, title };
}

interface Alert {
  readonly key: string;
  readonly text: string;
  readonly tone: 'warn' | 'bad' | 'good' | 'busy';
  readonly run?: () => void;
}

// Journal, sync and update say nothing while they look after themselves. A line appears only when
// one needs the person or is busy, and it opens the place that fixes it.
function useAlerts(): Alert[] {
  const journal = useStore(journalingStore, (state) => state.view);
  const sync = useStore(syncStore, (state) => state.view);
  const syncStatus = useStore(syncStore, (state) => state.settled);
  const update = useStore(updateStore, (state) => state.state);
  const alerts: Alert[] = [];
  if (journal?.isReconnectNeeded) alerts.push({ key: 'journal', text: 'Journal: reconnect', tone: 'bad', run: () => showJournaling() });
  if (sync && (sync.phase === 'on' || sync.phase === 'savingCode')) {
    if (sync.pairingRequests.length > 0) alerts.push({ key: 'sync', text: 'A computer asks to join', tone: 'warn', run: () => openSettings('sync') });
    else if (syncStatus === 'attention') alerts.push({ key: 'sync', text: 'Sync needs you', tone: 'warn', run: () => openSettings('sync') });
  }
  if (update?.version) {
    if (update.phase === 'downloading') alerts.push({ key: 'update', text: `Downloading OpenTerm ${update.version}: ${Math.floor(update.percent)}%`, tone: 'busy' });
    else if (update.phase === 'downloaded') alerts.push({ key: 'update', text: 'Restart to update', tone: 'good', run: () => openSettings('updates') });
    else if (update.phase === 'available') alerts.push(update.canInstall
      ? { key: 'update', text: `Download OpenTerm ${update.version}`, tone: 'warn', run: () => void requestUpdate('updates.download', {}) }
      : { key: 'update', text: `OpenTerm ${update.version} is available`, tone: 'warn', run: () => openSettings('updates') });
  }
  return alerts;
}

interface ConnectionRowsProps {
  onDone: () => void;
}

// Every background service with its current state, the quiet ones included.
function ConnectionRows({ onDone }: ConnectionRowsProps) {
  const connection = useConnection();
  const account = useStore(session, (state) => state.account);
  const status = useStore(session, (state) => state.status);
  const journal = useStore(journalingStore, (state) => state.view);
  const sync = useStore(syncStore, (state) => state.view);
  const syncStatus = useStore(syncStore, (state) => state.settled);
  const update = useStore(updateStore, (state) => state.state);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const isTrading = !!status?.isTradeAllowed && !!status.capabilities?.trading;
  const syncLabel = !sync || sync.phase === 'off' ? 'Off' : `${syncStatuses.find((item) => item.key === syncStatus)?.label ?? 'On'}${sync.lastSyncedAt ? ` · last synced ${new Date(sync.lastSyncedAt).toLocaleTimeString()}` : ''}`;
  const updateLabel = !update ? 'Not checked yet' : update.phase === 'downloaded' ? `${update.version} ready: restart to update` : update.phase === 'downloading' ? `Downloading ${update.version}: ${Math.floor(update.percent)}%` : update.phase === 'available' ? `${update.version} is available` : 'Up to date';
  const go = (run: () => void) => () => { run(); onDone(); };
  return (
    <>
      <div className="popover-head">
        <span className={`dot is-${connection.tone}`} aria-hidden />
        <strong>{connection.text}</strong>
        <span className="cap">{connection.meta}</span>
      </div>
      <div className="kv"><span>Account</span><span>{account ? `${account.login} · ${account.server}` : 'Not logged in'}</span></div>
      <div className="kv"><span>Trading</span><span>{!account ? 'Log in first' : isTrading ? 'Enabled' : 'Read only: orders are refused'}</span></div>
      <div className="kv"><span>Journal</span><span>{journalStatus(journal, now)?.text.replace(/^Journal:? /, '') ?? 'Not connected'}</span></div>
      <div className="kv"><span>Sync</span><span>{syncLabel}</span></div>
      <div className="kv"><span>Update</span><span>{updateLabel}</span></div>
      <div className="popover-actions">
        <button type="button" className="row mi tap" onClick={go(openApplicationLog)}><Glyph name="log" />Application log<span className="kbd">Ctrl Shift L</span></button>
        <button type="button" className="row mi tap" onClick={go(() => openSettings('connection'))}><Glyph name="cog" />Connection settings</button>
      </div>
    </>
  );
}

// The bottom of the side panel: quiet when everything looks after itself.
export function StatusLine() {
  const connection = useConnection();
  const alerts = useAlerts();
  const trigger = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="status-line">
      {alerts.map((alert) => alert.run
        ? <button key={alert.key} type="button" className={`status-alert tap is-${alert.tone}`} role="status" onClick={alert.run}><i aria-hidden /><span>{alert.text}</span><Glyph name="chevronRight" size={10} isBold /></button>
        : <div key={alert.key} className={`status-alert is-${alert.tone}`} role="status"><span className="busy" aria-hidden /><span>{alert.text}</span></div>)}
      <button ref={trigger} type="button" className="status-connection tap" aria-expanded={isOpen} aria-haspopup="dialog" title={connection.title} onClick={() => setIsOpen((open) => !open)}>
        <span className={`dot is-${connection.tone}`} aria-hidden />
        <span className="status-connection-text">{connection.text}</span>
        <span>{connection.meta}</span>
      </button>
      {isOpen && (
        <Popover anchor={trigger} label="Connection" width={264} placement="above-start" onClose={() => setIsOpen(false)}>
          <ConnectionRows onDone={() => setIsOpen(false)} />
        </Popover>
      )}
    </div>
  );
}
