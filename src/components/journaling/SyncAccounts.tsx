import { useEffect, useState } from 'react';
import { syncState, type JournalingView } from '../../../shared/journaling';
import { journaling, journalingStore } from '../../lib/journaling';
import { accountRows, relativeTime } from '../../lib/journaling-model';
import { session, signingIn, signInName } from '../../lib/session';
import { useStore } from '../../lib/store';
import { BigSwitch, ListHead } from '../pages/WorkPage';

export function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

async function run(work: () => Promise<JournalingView>, onError: (message: string | null) => void): Promise<void> {
  onError(null);
  try { journalingStore.set({ view: await work() }); }
  catch (reason) { onError((reason as Error).message); }
}

// Sync now for the account the terminal is logged in to, with the reason it cannot run.
export function useSyncNow(view: JournalingView) {
  const signIn = useStore(session, signingIn);
  const [error, setError] = useState<string | null>(null);
  const active = view.accounts.find((account) => account.isActive);
  const canSync = view.isConnected && !!active?.isEnabled && active.state !== 'syncing';
  const hint = !active && signIn ? `Available once ${signInName(signIn)} has signed in.` : !active ? 'Log in to an MT5 account to sync it.' : !active.isEnabled ? 'Sync is off for the active account.' : 'Fetch the active account\'s deals now.';
  const syncNow = () => { if (canSync) void run(() => journaling.request('journaling.syncNow', {}), setError); };
  return { canSync, hint, error, syncNow };
}

interface SyncAccountsProps {
  view: JournalingView;
}

export function SyncAccounts({ view }: SyncAccountsProps) {
  const profiles = useStore(session, (state) => state.accounts);
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  const rows = accountRows(profiles, view.accounts);
  return (
    <>
      <ListHead title="Synced accounts" />
      {error && <p className="wlist-note is-bad" role="alert">{error}</p>}
      {rows.length ? rows.map(({ key, label, sync }) => {
        const state = syncState(sync.isEnabled ? sync.state : 'off');
        const when = sync.lastSyncAt ? relativeTime(sync.lastSyncAt, now) : 'never';
        const summary = sync.state === 'synced' && sync.isEnabled ? `Synced ${when}` : sync.state === 'idle' && sync.isEnabled ? `Syncs when active · ${when}` : `${state.label} · ${when}`;
        const detail = [sync.message, sync.retryAt ? `Retrying at ${new Date(sync.retryAt).toLocaleTimeString()}` : null].filter(Boolean).join(' ');
        return (
          <div className="wconn" key={key}>
            <div className="wconn-row">
              <span className="wlist-text">
                <span className="wconn-name">{label}{sync.isActive && <span className="wmuted"> · active</span>}</span>
                <span className={`wlist-detail is-${state.tone}`} title={sync.lastSyncAt ? new Date(sync.lastSyncAt).toLocaleString() : `${sync.login} · ${sync.server}`}>{summary}</span>
              </span>
              <BigSwitch label={`Sync ${label}`} size="small" isOn={sync.isEnabled} isDisabled={!view.isConnected} onChange={(isEnabled) => void run(() => journaling.request('journaling.setEnabled', { key, isEnabled }), setError)} />
            </div>
            {detail && <small className={`wconn-note is-${state.tone}`}>{detail}</small>}
          </div>
        );
      }) : <p className="wlist-note">No MT5 accounts yet. Log in to one and its trades sync here.</p>}
    </>
  );
}
