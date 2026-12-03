import { platforms, type AccountProfile, type Platform } from '../../../shared/protocol';
import { showAccountsView } from '../../lib/accounts-page';
import { session } from '../../lib/session';
import { useStore } from '../../lib/store';
import { Glyph } from '../ui/Glyph';

const tints = ['var(--accent-blue)', 'var(--accent-purple)', 'var(--accent-green)', 'var(--accent-orange)', 'var(--accent-graphite)'] as const;

export const tintOf = (index: number) => tints[Math.max(0, index) % tints.length];

export const accountName = (profile: AccountProfile) => profile.label || String(profile.login);

// As the registry reads stored profiles: one without a platform is MetaTrader 5.
export const platformOf = (profile: AccountProfile): Platform => profile.platform ?? 'mt5';

export const platformLabel = (profile: AccountProfile) => platforms.find((item) => item.key === platformOf(profile))?.label ?? profile.platform;

export const platformKind = (profile: AccountProfile) => platformOf(profile) === 'mt5' ? 'MT5' : platformLabel(profile);

export const badgeOf = (profile: Pick<AccountProfile, 'tradeMode'>) => profile.tradeMode === 'real' ? 'Live' : profile.tradeMode;

interface AccountEntryProps {
  index: number;
  profile: AccountProfile;
  isSelected: boolean;
}

function AccountEntry({ index, profile, isSelected }: AccountEntryProps) {
  const isActive = useStore(session, (state) => state.profileId === profile.id);
  const signInState = useStore(session, (state) => state.signIn?.id === profile.id ? state.signIn.state : null);
  const dot = signInState === 'signing-in' ? ' is-busy' : signInState === 'failed' && !isActive ? ' is-bad' : isActive ? ' is-on' : '';
  return (
    <button type="button" className={`account-entry row tap${isSelected ? ' is-sel' : ''}`} aria-pressed={isSelected} onClick={() => showAccountsView({ kind: 'account', profileId: profile.id })}>
      <span className="account-entry-avatar" style={{ background: tintOf(index) }} aria-hidden>
        {accountName(profile).charAt(0).toUpperCase()}
        <i className={dot} />
      </span>
      <span className="account-entry-text">
        <span className="account-entry-name"><span className="account-name-text">{accountName(profile)}</span><span className={`account-badge is-${profile.tradeMode}`}>{badgeOf(profile)}</span></span>
        <span className="account-entry-sub">{profile.login} · {profile.server}</span>
      </span>
      <span className="account-entry-kind">{platformKind(profile)}</span>
    </button>
  );
}

interface AccountListProps {
  selectedId: string | null;
  isNewShown: boolean;
}

// The dot is the account in the Trading workspace; orange while one signs in, red when its last
// sign-in failed.
export function AccountList({ selectedId, isNewShown }: AccountListProps) {
  const accounts = useStore(session, (state) => state.accounts);
  return (
    <aside className="accounts-list" aria-label="Saved accounts">
      <div className="accounts-list-head">
        <h1 className="h2">Accounts</h1>
        <span>{accounts.length} saved</span>
      </div>
      <div className="accounts-list-body scroll">
        {accounts.map((profile, index) => <AccountEntry key={profile.id} index={index} profile={profile} isSelected={profile.id === selectedId} />)}
        {!accounts.length && <p className="accounts-list-empty">No saved accounts yet. Log in to add one.</p>}
      </div>
      <div className="accounts-list-foot">
        <button type="button" className={`pill tap${isNewShown ? ' is-sel' : ''}`} onClick={() => showAccountsView({ kind: 'signIn' })}>
          <Glyph name="plus" size={13} />Log in to another account
        </button>
      </div>
    </aside>
  );
}
