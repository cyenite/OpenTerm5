import { connectProfile } from '../../lib/accounts';
import { openContextMenu } from '../../lib/context-menu';
import { activeBacktest, backtest } from '../../lib/backtest/runtime';
import { session, signInName } from '../../lib/session';
import { useStore } from '../../lib/store';
import { openDialog, openSettings, workspace } from '../../lib/workspace';
import type { MenuItem } from '../MenuBar';
import { Glyph } from '../ui/Glyph';

interface AccountChipProps {
  // The top bar's chip is one line; the side panel's has the login and server under the name.
  isCompact?: boolean;
}

function accountMenu(): MenuItem[] {
  const { accounts, profileId } = session.get();
  return [
    ...accounts.map((item) => ({ label: `${item.label || item.login} · ${item.server}`, isChecked: item.id === profileId, action: () => { if (item.id !== profileId) void connectProfile(item); } })),
    { label: '', isSeparator: true },
    { label: 'Log in to another account…', action: () => openDialog({ kind: 'login' }) },
    { label: 'Manage accounts…', action: () => workspace.set({ page: 'accounts' }) },
    { label: '', isSeparator: true },
    { label: 'Settings…', shortcut: 'Ctrl+,', action: () => openSettings() },
  ];
}

// The account in use, always on screen: who is signed in, on which broker, and whether the money
// is real. Its four states follow the table in the design system's "Sending orders".
export function AccountChip({ isCompact = false }: AccountChipProps) {
  const signIn = useStore(session, (state) => state.signIn);
  const account = useStore(session, (state) => state.account);
  const profile = useStore(session, (state) => state.accounts.find((item) => item.id === state.profileId));
  const isBacktest = useStore(workspace, (state) => state.isBacktestMode);
  const backtestName = useStore(backtest, (state) => activeBacktest(state)?.name ?? null);
  const isReadOnly = useStore(session, (state) => state.status?.isTradeAllowed === false || state.status?.capabilities?.trading === false);
  const className = `account-chip${isCompact ? ' is-compact' : ''}`;

  if (isBacktest) {
    return (
      <div className={`${className} is-simulated`} role="status" title="Backtest orders are simulated: nothing is sent to your broker, journaled or copied.">
        <span className="account-avatar is-simulated" aria-hidden>S</span>
        <span className="account-text">
          <span className="account-name"><span className="account-name-text">Simulated account</span><span className="account-badge">Simulated</span></span>
          {!isCompact && <span className="account-sub">{backtestName ?? 'No session running'}</span>}
        </span>
      </div>
    );
  }
  if (signIn?.state === 'signing-in') {
    return (
      <div className={className} role="status" aria-busy title={`Signing in to ${signInName(signIn)}…`}>
        <span className="account-avatar" aria-hidden><span className="busy" /></span>
        <span className="account-text">
          <span className="account-name"><span className="account-name-text">{signIn.label || signIn.login}</span></span>
          <span className="account-sub">Signing in…</span>
        </span>
      </div>
    );
  }
  if (!account) {
    const isFailed = signIn?.state === 'failed';
    const login = () => openDialog({ kind: 'login', ...(signIn?.id ? { profileId: signIn.id } : {}) });
    return (
      <div className={`${className} is-out`}>
        <div className="account-row">
          <span className="account-avatar is-off" aria-hidden>{isFailed ? '!' : '?'}</span>
          <span className="account-text">
            <span className="account-name">{isFailed ? 'Sign-in failed' : 'Not logged in'}</span>
            {!isCompact && <span className="account-sub" title={isFailed ? signIn.error ?? undefined : undefined}>{isFailed ? signIn.error ?? `${signInName(signIn)} did not sign in` : 'Charts and lists stay as you left them'}</span>}
          </span>
        </div>
        <button type="button" className="tap account-login" onClick={login}>{isFailed ? 'Try again' : 'Log in'}</button>
      </div>
    );
  }
  const name = profile?.label || String(account.login);
  return (
    <button type="button" className={`${className} row tap`} aria-haspopup="menu" title={`${account.login} · ${account.server} · ${account.company}`} onClick={(event) => openContextMenu(event, accountMenu())} onContextMenu={(event) => openContextMenu(event, accountMenu())}>
      <span className="account-avatar" aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
      <span className="account-text">
        <span className="account-name"><span className="account-name-text">{name}</span><span className={`account-badge is-${account.tradeMode}`}>{account.tradeMode}</span></span>
        {!isCompact && <span className="account-sub">{account.login} · {account.server}{isReadOnly ? ' · read only' : ''}</span>}
      </span>
      <Glyph name="upDown" />
    </button>
  );
}
