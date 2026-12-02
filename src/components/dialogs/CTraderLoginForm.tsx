import { useEffect, useState } from 'react';
import { ctraderEnvironment, type AccountProfile, type CTraderGrant } from '../../../shared/protocol';
import { refreshSession, session, signInName, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { closeDialog } from '../../lib/workspace';
import { SigningIn } from '../ui/SigningIn';

interface CTraderLoginFormProps {
  profile?: AccountProfile;
}

const APP_KEY = 'openterm.ctrader-app.v1';
const DEFAULT_REDIRECT_URI = 'http://localhost/openterm5/ctrader';

// The client id and redirect URI are not secret (they travel in the sign-in address), so they are
// remembered on this computer to save typing them again; the client secret is not.
function savedApp(): { clientId: string; redirectUri: string } {
  try {
    const value = JSON.parse(localStorage.getItem(APP_KEY) ?? '{}') as { clientId?: unknown; redirectUri?: unknown };
    return { clientId: typeof value.clientId === 'string' ? value.clientId : '', redirectUri: typeof value.redirectUri === 'string' && value.redirectUri ? value.redirectUri : DEFAULT_REDIRECT_URI };
  } catch { return { clientId: '', redirectUri: DEFAULT_REDIRECT_URI }; }
}

function saveApp(clientId: string, redirectUri: string): void {
  try { localStorage.setItem(APP_KEY, JSON.stringify({ clientId, redirectUri })); } catch { /* remembered only for convenience */ }
}

export function CTraderLoginForm({ profile }: CTraderLoginFormProps) {
  const signIn = useStore(session, (state) => state.signIn);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState(profile?.label ?? '');
  const [grant, setGrant] = useState<CTraderGrant | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [clientId, setClientId] = useState(() => savedApp().clientId);
  const [accountId, setAccountId] = useState(0);
  const [redirectUri, setRedirectUri] = useState(() => savedApp().redirectUri);
  const [clientSecret, setClientSecret] = useState('');
  const [canSaveSecret, setCanSaveSecret] = useState(false);
  const [isPasswordSaved, setIsPasswordSaved] = useState(profile?.isPasswordSaved ?? false);
  useEffect(() => {
    let isCancelled = false;
    void terminal.request('accounts.storage', {}).then((storage) => { if (!isCancelled) setCanSaveSecret(storage.canSavePasswords); });
    return () => { isCancelled = true; };
  }, []);
  const isSigningIn = signIn?.state === 'signing-in';
  const authorize = async () => {
    setIsBusy(true);
    setError(null);
    try {
      saveApp(clientId, redirectUri);
      const next = await terminal.request('ctrader.authorize', { clientId, clientSecret, redirectUri });
      const preferred = next.accounts.find((item) => profile && item.login === profile.login) ?? next.accounts[0];
      setGrant(next);
      setAccountId(preferred.accountId);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setClientSecret('');
      setIsBusy(false);
    }
  };
  const connect = async () => {
    if (!grant || isSigningIn) return;
    setIsBusy(true);
    setError(null);
    try {
      const next = await terminal.request('ctrader.login', { grant: grant.grant, accountId, label, isPasswordSaved });
      session.set({ account: next });
      await refreshSession();
      closeDialog();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <form
      className="order-form"
      onSubmit={(event) => {
        event.preventDefault();
        void (grant ? connect() : authorize());
      }}
    >
      {!grant ? <>
        <label className="field">
          <span>Client id</span>
          <input disabled={isBusy} value={clientId} onChange={(event) => setClientId(event.target.value.trim())} autoComplete="off" spellCheck={false} required />
        </label>
        <label className="field">
          <span>Client secret</span>
          <input type="password" disabled={isBusy} value={clientSecret} onChange={(event) => setClientSecret(event.target.value.trim())} autoComplete="off" required />
        </label>
        <label className="field">
          <span>Redirect URI</span>
          <input disabled={isBusy} value={redirectUri} onChange={(event) => setRedirectUri(event.target.value.trim())} autoComplete="off" spellCheck={false} required />
        </label>
        <p className="is-muted">
          Use your own Open API application from openapi.ctrader.com (Applications, then Credentials) and add this redirect URI to it.
          cTrader ID opens in its own window: sign in there and allow access to the accounts you want here. Nothing runs at the redirect address; OpenTerm5 reads the sign-in from it.
        </p>
      </> : <>
        <label className="field">
          <span>Account</span>
          <select value={accountId} disabled={isBusy} onChange={(event) => setAccountId(Number(event.target.value))}>
            {grant.accounts.map((item) => <option key={item.accountId} value={item.accountId}>{item.broker} {ctraderEnvironment(item.environment)?.label ?? item.environment} · {item.login}</option>)}
          </select>
        </label>
        {!grant.isTradingAllowed && <p className="is-muted">Access was granted view only: charts and history work, orders are refused. Sign in again and allow trading to place orders.</p>}
        <label className="field"><span>Label</span><input value={label} disabled={isBusy} onChange={(event) => setLabel(event.target.value)} placeholder="Optional, e.g. IC Markets cTrader demo" maxLength={128} /></label>
        <label className="check"><input type="checkbox" checked={isPasswordSaved} disabled={isBusy || !canSaveSecret} onChange={(event) => setIsPasswordSaved(event.target.checked)} />Save the sign-in securely on this computer</label>
        {!canSaveSecret && <p className="is-muted">Secure OS storage is unavailable. The sign-in stays in memory until you quit.</p>}
      </>}
      {isSigningIn && !isBusy && signIn && <p className="is-muted"><SigningIn signIn={signIn} /> Log in here once it finishes.</p>}
      {signIn?.state === 'failed' && profile && signIn.id === profile.id && !error && <p role="alert" className="is-loss">The last sign-in to {signInName(signIn)} failed: {signIn.error ?? 'unknown error'}</p>}
      {error && <p role="alert" className="is-loss">{error}</p>}
      <div className="dialog-actions">
        {grant && <button type="button" disabled={isBusy} onClick={() => setGrant(null)}>Back</button>}
        <button type="button" onClick={closeDialog}>Cancel</button>
        <button className="is-primary" type="submit" disabled={isBusy || isSigningIn || (grant ? !accountId : !clientId || !clientSecret || !redirectUri)}>
          {isBusy ? (grant ? 'Signing in…' : 'Waiting for cTrader ID…') : grant ? 'Login' : 'Sign in with cTrader ID'}
        </button>
      </div>
    </form>
  );
}
