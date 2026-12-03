import { useEffect, useState } from 'react';
import { isExchangePlatform, type AccountProfile } from '../../../shared/protocol';
import { connectProfile, removeProfile } from '../../lib/accounts';
import { showAccountsView } from '../../lib/accounts-page';
import { session, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { workspace } from '../../lib/workspace';
import { accountName, platformLabel, platformOf, tintOf } from './AccountList';

interface AccountDetailProps {
  index: number;
  profile: AccountProfile;
}

const secretPlace = (profile: AccountProfile) => profile.isPasswordSaved ? 'Kept in the system keychain' : profile.hasPassword ? 'In memory until you quit' : 'Not kept: asked for at the next login';

function factsOf(profile: AccountProfile, isUnique: boolean | null, isTradeAllowed: boolean | null): [string, string][] {
  const platform = platformLabel(profile);
  if (isExchangePlatform(platformOf(profile))) {
    return [['Platform', platform], ['Account', String(profile.login)], ['Environment', profile.server], ['Connection', `${platform} REST and WebSocket`], ['API key', secretPlace(profile)], ['Client ID', 'Not used']];
  }
  if (platformOf(profile) === 'ctrader') {
    const access: [string, string][] = isTradeAllowed === null ? [] : [['Access', isTradeAllowed ? 'Trading allowed' : 'View only: orders are refused']];
    return [['Platform', platform], ['Login', String(profile.login)], ['Broker', profile.company || profile.server], ['Connection', 'cTrader Open API'], ['cTrader sign-in', secretPlace(profile)], ...access];
  }
  return [
    ['Platform', platform], ['Login', String(profile.login)], ['Server', profile.server], ['Connection', profile.webEndpoint], ['Password', secretPlace(profile)],
    ...(isUnique === null ? [] : [['Client ID', isUnique ? 'Unique to this computer' : 'Standard'] as [string, string]]),
  ];
}

// One saved account: what it is, where its secret is kept, and the presses that act on it. The
// account at the broker is never touched from here.
export function AccountDetail({ index, profile }: AccountDetailProps) {
  const signIn = useStore(session, (state) => state.signIn);
  const isActive = useStore(session, (state) => state.profileId === profile.id);
  const isTradeAllowed = useStore(session, (state) => platformOf(profile) === 'ctrader' && state.profileId === profile.id && state.status ? state.status.isTradeAllowed !== false : null);
  const [isUnique, setIsUnique] = useState<boolean | null>(null);
  useEffect(() => {
    let isCurrent = true;
    void terminal.request('device.identity', {}).then((identity) => { if (isCurrent) setIsUnique(identity.isUnique); }).catch(() => undefined);
    return () => { isCurrent = false; };
  }, []);
  const name = accountName(profile);
  const isSigningIn = signIn?.state === 'signing-in';
  const isOwnSignIn = isSigningIn && signIn.id === profile.id;
  const hasFailed = signIn?.state === 'failed' && signIn.id === profile.id && !isActive;
  const dot = isOwnSignIn ? ' is-busy' : hasFailed ? ' is-bad' : isActive ? ' is-on' : '';
  const state = isOwnSignIn ? 'Signing in…' : hasFailed ? `Sign-in failed: ${signIn.error ?? 'no reason given'}` : isActive ? 'Active in the Trading workspace' : 'Saved. The copier and signal engines keep their own sessions.';
  const note = isExchangePlatform(platformOf(profile))
    ? 'Crypto chart tabs and watchlists stay on crypto accounts, and forex ones on MetaTrader 5 and cTrader accounts.'
    : 'One account is active in the Trading workspace at a time.';
  const forget = async () => { if (await removeProfile(profile)) showAccountsView(null); };
  return (
    <div className="accounts-sheet is-detail">
      <div className="account-hero">
        <span className="account-hero-avatar" style={{ background: tintOf(index) }} aria-hidden>{name.charAt(0).toUpperCase()}</span>
        <div className="account-hero-text">
          <h2 className="accounts-title">{name}</h2>
          <div className="account-hero-state" role="status"><i className={dot} />{state}</div>
        </div>
      </div>
      <div className="group account-facts">
        {factsOf(profile, isUnique, isTradeAllowed).map(([label, value]) => <div key={label} className="kv"><span>{label}</span><span>{value}</span></div>)}
      </div>
      <p className="note">{note}</p>
      <div className="account-actions">
        {isActive
          ? <button type="button" className="accounts-go tap" onClick={() => workspace.set({ page: 'trading' })}>Open the workspace</button>
          : <button type="button" className="accounts-go tap" aria-disabled={isSigningIn} title={isSigningIn && !isOwnSignIn ? 'Available once the current sign-in finishes' : undefined} onClick={() => { if (!isSigningIn) void connectProfile(profile); }}>
              {isOwnSignIn && <span className="busy" aria-hidden />}{isOwnSignIn ? 'Signing in…' : hasFailed ? 'Try again' : 'Switch to this account'}
            </button>}
        <button type="button" className="pill tap" onClick={() => showAccountsView({ kind: 'signIn', profileId: profile.id })}>Edit login</button>
        <button type="button" className="pill tap is-danger" onClick={() => void forget()}>Forget</button>
      </div>
    </div>
  );
}
