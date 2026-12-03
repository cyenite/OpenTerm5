import { useState } from 'react';
import { accountLabel, automation } from '../../lib/automation';
import { session } from '../../lib/session';
import { useStore } from '../../lib/store';
import { statusLabel, toneOf } from './Controls';

interface UnlockRowProps {
  accountId: string;
  error?: string;
  state: string;
}

// One account a copier or a signal source trades through, with a password box when the
// account's password is not saved on this computer.
export function UnlockRow({ accountId, error, state }: UnlockRowProps) {
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const label = useStore(session, (current) => current.accounts.find((profile) => profile.id === accountId)?.label ?? accountLabel(accountId));
  const needsPassword = !!error?.includes('Password');
  const tone = toneOf(state);
  return (
    <div className="wconn">
      <div className="wconn-row">
        <span className="wlist-text">
          <span className="wconn-name">{label}</span>
          <span className={`wlist-detail${error ? ' is-bad' : ''}`}>{error ?? accountId.split('|')[0].replace('wss://', '')}</span>
        </span>
        <span className={`wdotword is-${tone}`}><span className={`wdot is-${tone}`} aria-hidden="true" />{statusLabel(state)}</span>
      </div>
      {needsPassword && (
        <form className="wconn-form" onSubmit={(event) => {
          event.preventDefault();
          automation.request('accounts.unlock', { id: accountId, password }).then(() => { setPassword(''); setMessage('Connecting…'); }).catch((reason: Error) => setMessage(reason.message));
        }}>
          <input className="plain fbox is-text" type="password" aria-label={`Password for ${label}`} placeholder="Password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
          <button type="submit" className="pill tap" disabled={!password}>Connect</button>
        </form>
      )}
      {message && <small className="wconn-note">{message}</small>}
    </div>
  );
}
