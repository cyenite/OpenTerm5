import { useEffect, useState } from 'react';
import type { AccountProfile } from '../../../shared/protocol';
import { refreshSession, session, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { SwitchRow } from '../ui/SwitchRow';
import { AddressCallout, AdvancedAddress, ServerField, useServerSearch } from './ServerSearch';
import { failedStatus, sharedStatus, SignInFoot, useCanSaveSecret, type SignInStatus } from './SignInFoot';

interface Mt5SignInProps {
  profile?: AccountProfile;
}

// The broker's error for a Cloudflare-guarded terminal; the next login opens the check window.
const isBotCheck = (message: string | null) => !!message && message.includes('Cloudflare bot check');

export function Mt5SignIn({ profile }: Mt5SignInProps) {
  const signIn = useStore(session, (state) => state.signIn);
  const search = useServerSearch(profile?.server ?? '', profile?.webEndpoint ?? '');
  const canSavePassword = useCanSaveSecret();
  const [otp, setOtp] = useState('');
  const [login, setLogin] = useState(profile ? String(profile.login) : '');
  const [label, setLabel] = useState(profile?.label ?? '');
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [isCheckDue, setIsCheckDue] = useState(false);
  const [isPasswordSaved, setIsPasswordSaved] = useState(profile?.isPasswordSaved ?? false);
  const [isClientIdUnique, setIsClientIdUnique] = useState(false);
  const [isUniqueClientIdRequested, setIsUniqueClientIdRequested] = useState(false);
  useEffect(() => {
    let isCancelled = false;
    void terminal.request('device.identity', {}).then((identity) => { if (!isCancelled) setIsClientIdUnique(identity.isUnique); }).catch(() => undefined);
    return () => { isCancelled = true; };
  }, []);
  const server = search.resolved;
  const isSigningIn = signIn?.state === 'signing-in';
  const hasBasics = !!server && !!login && !!password;
  const isBlocked = !hasBasics || isSigningIn || isBusy;
  const submit = async () => {
    if (!server || isBlocked) return;
    setIsBusy(true);
    setIsDone(false);
    setError(null);
    try {
      const next = await terminal.request('account.login', { login: Number(login), password, label, server: server.server, webEndpoint: server.webEndpoint, isPasswordSaved, isUniqueClientIdRequested, ...(otp ? { otp } : {}) });
      session.set({ account: next });
      await refreshSession();
      setIsDone(true);
      setIsCheckDue(false);
    } catch (reason) {
      const message = (reason as Error).message;
      setError(message);
      setIsCheckDue(isBotCheck(message));
    } finally {
      setOtp('');
      setPassword('');
      setIsBusy(false);
    }
  };

  const shared = sharedStatus(signIn, profile?.id, isBusy);
  const status: SignInStatus = isBusy ? { tone: 'plain', text: isCheckDue ? 'Waiting for the broker\'s check…' : 'Signing in…' }
    : error ? failedStatus(error, 'the password field was cleared')
    : shared ?? (isDone ? { tone: 'good', text: 'Connected. The account is saved on the left.' }
    : search.needsApproval ? { tone: 'warn', text: 'Approve the address to continue' }
    : search.detection.state === 'searching' ? { tone: 'plain', text: `Finding ${search.detection.server}…` }
    : !server ? { tone: 'plain', text: 'Choose a server, then enter your login and password' }
    : !hasBasics ? { tone: 'plain', text: 'Enter your login and password' }
    : { tone: 'plain', text: 'Ready' });
  const isFailed = !!error || shared?.tone === 'bad';
  return (
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <ServerField search={search} isDisabled={isBusy} />
      <div className="group">
        <div className="field"><label htmlFor="sign-in-login">Login</label><input id="sign-in-login" value={login} disabled={isBusy} onChange={(event) => setLogin(event.target.value.replace(/\D/g, ''))} placeholder="Account number" inputMode="numeric" autoComplete="off" /></div>
        <div className="field"><label htmlFor="sign-in-password">Password</label><input id="sign-in-password" type="password" value={password} disabled={isBusy} onChange={(event) => setPassword(event.target.value)} placeholder="Required" autoComplete="current-password" /></div>
        <div className="field"><label htmlFor="sign-in-otp">One-time code</label><input id="sign-in-otp" value={otp} disabled={isBusy} onChange={(event) => setOtp(event.target.value)} placeholder="Only if your account requires it" inputMode="numeric" autoComplete="one-time-code" /></div>
        <div className="field"><label htmlFor="sign-in-label">Label</label><input id="sign-in-label" value={label} disabled={isBusy} onChange={(event) => setLabel(event.target.value)} placeholder="Optional, e.g. Personal demo" maxLength={128} autoComplete="off" /></div>
      </div>
      <div className="group is-switches">
        <SwitchRow
          label="Save password securely"
          hint={canSavePassword ? 'Encrypted with your system keychain. Never stored as plain text.' : 'Secure OS password storage is unavailable. Passwords stay in memory until you quit.'}
          isOn={isPasswordSaved}
          isDisabled={isBusy || !canSavePassword}
          onChange={setIsPasswordSaved}
        />
        <SwitchRow
          label="Generate unique CID"
          hint={isClientIdUnique
            ? 'This computer already sends a client ID nobody else has. All your accounts share it, which is what prop firms expect from one trader.'
            : 'For prop firm accounts: gives this computer a client ID nobody else has, once. Strangers with the same screen, scaling and language can otherwise share one.'}
          isOn={isClientIdUnique || isUniqueClientIdRequested}
          isDisabled={isBusy || isClientIdUnique}
          onChange={setIsUniqueClientIdRequested}
        />
      </div>
      <AdvancedAddress search={search} isDisabled={isBusy} />
      <AddressCallout search={search} />
      <SignInFoot label={isBusy ? 'Signing in…' : isFailed ? 'Try again' : 'Log in'} status={status} isBusy={isBusy} isBlocked={isBlocked} />
    </form>
  );
}
