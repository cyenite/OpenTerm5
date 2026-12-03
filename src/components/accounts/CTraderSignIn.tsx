import { Fragment, useState } from 'react';
import { ctraderEnvironment, type AccountProfile, type CTraderGrant } from '../../../shared/protocol';
import { refreshSession, session, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { Glyph } from '../ui/Glyph';
import { SwitchRow } from '../ui/SwitchRow';
import { failedStatus, sharedStatus, SignInFoot, useCanSaveSecret, type SignInStatus } from './SignInFoot';

interface CTraderSignInProps {
  profile?: AccountProfile;
}

const APP_KEY = 'openterm.ctrader-app.v1';
const DEFAULT_REDIRECT_URI = 'http://localhost/openterm5/ctrader';

const steps = [
  { key: 'app', label: '1 Your Open API application' },
  { key: 'wait', label: '2 Sign in with cTrader ID' },
  { key: 'pick', label: '3 Choose the account' },
] as const;

type Step = (typeof steps)[number]['key'];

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

interface StepTrailProps {
  step: Step;
}

function StepTrail({ step }: StepTrailProps) {
  return (
    <div className="trail ctrader-trail" aria-label="Steps">
      {steps.map((item, index) => (
        <Fragment key={item.key}>
          {index > 0 && <Glyph name="chevronRight" size={10} isBold />}
          <span className={item.key === step ? 'is-now' : undefined} aria-current={item.key === step ? 'step' : undefined}>{item.label}</span>
        </Fragment>
      ))}
    </div>
  );
}

export function CTraderSignIn({ profile }: CTraderSignInProps) {
  const signIn = useStore(session, (state) => state.signIn);
  const canSaveSecret = useCanSaveSecret();
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState(profile?.label ?? '');
  const [grant, setGrant] = useState<CTraderGrant | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [clientId, setClientId] = useState(() => savedApp().clientId);
  const [accountId, setAccountId] = useState(0);
  const [redirectUri, setRedirectUri] = useState(() => savedApp().redirectUri);
  const [clientSecret, setClientSecret] = useState('');
  const [isPasswordSaved, setIsPasswordSaved] = useState(profile?.isPasswordSaved ?? false);
  const isSigningIn = signIn?.state === 'signing-in';
  const step: Step = grant ? 'pick' : isBusy ? 'wait' : 'app';
  const hasBasics = grant ? !!accountId : !!clientId && !!clientSecret && !!redirectUri;
  const isBlocked = !hasBasics || isBusy || isSigningIn;
  const authorize = async () => {
    if (isBlocked) return;
    setIsBusy(true);
    setIsDone(false);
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
    if (!grant || isBlocked) return;
    setIsBusy(true);
    setError(null);
    try {
      const next = await terminal.request('ctrader.login', { grant: grant.grant, accountId, label, isPasswordSaved });
      session.set({ account: next });
      await refreshSession();
      setIsDone(true);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setIsBusy(false);
    }
  };

  const shared = sharedStatus(signIn, profile?.id, isBusy);
  const status: SignInStatus = step === 'wait' ? { tone: 'plain', text: 'Waiting for cTrader ID…' }
    : isBusy ? { tone: 'plain', text: 'Signing in…' }
    : error && grant ? failedStatus(error, 'the cTrader ID sign-in is kept for another try')
    : error ? { tone: 'bad', text: `${error} Nothing was saved, and the client secret field was cleared.` }
    : shared ?? (isDone ? { tone: 'good', text: 'Connected. The account is saved on the left.' }
    : grant ? { tone: 'plain', text: 'Choose the account to connect' }
    : !hasBasics ? { tone: 'plain', text: 'Enter your Open API application details' }
    : { tone: 'plain', text: 'Ready' });
  const submitLabel = step === 'wait' ? 'Waiting for cTrader ID…' : !grant ? 'Sign in with cTrader ID' : isBusy ? 'Signing in…' : error || shared?.tone === 'bad' ? 'Try again' : 'Log in';
  return (
    <form onSubmit={(event) => { event.preventDefault(); void (grant ? connect() : authorize()); }}>
      <StepTrail step={step} />
      {!grant ? <>
        <div className="group">
          <div className="field"><label htmlFor="sign-in-client">Client id</label><input id="sign-in-client" value={clientId} disabled={isBusy} onChange={(event) => setClientId(event.target.value.trim())} placeholder="From openapi.ctrader.com" autoComplete="off" spellCheck={false} /></div>
          <div className="field"><label htmlFor="sign-in-client-secret">Client secret</label><input id="sign-in-client-secret" type="password" value={clientSecret} disabled={isBusy} onChange={(event) => setClientSecret(event.target.value.trim())} placeholder="Required" autoComplete="off" /></div>
          <div className="field"><label htmlFor="sign-in-redirect">Redirect URI</label><input id="sign-in-redirect" value={redirectUri} disabled={isBusy} onChange={(event) => setRedirectUri(event.target.value.trim())} autoComplete="off" spellCheck={false} /></div>
        </div>
        <p className="note">Use your own Open API application from openapi.ctrader.com (Applications, then Credentials) and add this redirect URI to it. cTrader ID opens in its own window: sign in there and allow access to the accounts you want here. Nothing runs at the redirect address; OpenTerm reads the sign-in from it.</p>
        <p className="note">The client id and redirect URI are remembered on this computer. The client secret is not.</p>
      </> : <>
        <div className="group ctrader-picks" role="radiogroup" aria-label="Account">
          <div className="ctrader-picks-cap" aria-hidden>Account</div>
          {grant.accounts.map((item) => {
            const isOn = item.accountId === accountId;
            const isDemo = item.environment === 'demo';
            return (
              <button key={item.accountId} type="button" role="radio" aria-checked={isOn} disabled={isBusy} className={`server-result row tap${isOn ? ' is-sel' : ''}`} onClick={() => setAccountId(item.accountId)}>
                <span className="server-result-name">{item.broker}</span>
                <span className="server-result-broker">{item.login}</span>
                <span className={`server-chip ${isDemo ? 'is-warn' : 'is-good'}`}>{ctraderEnvironment(item.environment)?.label ?? item.environment}</span>
              </button>
            );
          })}
        </div>
        {!grant.isTradingAllowed && (
          <div className="address-callout is-top" role="status">
            <Glyph name="eye" size={18} />
            <span>
              <b>Access was granted view only</b>
              <small>Charts and history work, orders are refused. Sign in again and allow trading to place orders.</small>
            </span>
          </div>
        )}
        <div className="group">
          <div className="field"><label htmlFor="sign-in-label">Label</label><input id="sign-in-label" value={label} disabled={isBusy} onChange={(event) => setLabel(event.target.value)} placeholder="Optional, e.g. IC Markets cTrader demo" maxLength={128} autoComplete="off" /></div>
        </div>
        <div className="group is-switches">
          <SwitchRow
            label="Save the sign-in securely on this computer"
            hint={canSaveSecret ? 'Encrypted with your system keychain. Without it, the sign-in stays in memory until you quit.' : 'Secure OS storage is unavailable. The sign-in stays in memory until you quit.'}
            isOn={isPasswordSaved}
            isDisabled={isBusy || !canSaveSecret}
            onChange={setIsPasswordSaved}
          />
        </div>
        <p className="note">The sign-in renews itself a week before it expires, for every saved account that uses it.</p>
      </>}
      <SignInFoot label={submitLabel} status={status} isBusy={isBusy && step !== 'wait'} isBlocked={isBlocked} onBack={grant ? () => { setGrant(null); setError(null); setIsDone(false); } : undefined} />
    </form>
  );
}
