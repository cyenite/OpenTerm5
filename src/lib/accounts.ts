import { isExchangePlatform, type AccountProfile } from '../../shared/protocol';
import { confirmAction } from './confirm';
import { log, refreshSession, session, signingIn, terminal } from './session';
import { openDialog } from './workspace';

export async function connectProfile(profile: AccountProfile): Promise<void> {
  if (signingIn(session.get())) return;
  if (!profile.hasPassword) { openDialog({ kind: 'login', profileId: profile.id }); return; }
  try {
    await terminal.request('accounts.connect', { id: profile.id });
    await refreshSession();
  } catch (error) {
    log(`${profile.label || profile.login}: ${(error as Error).message}`, 'Accounts');
    openDialog({ kind: 'login', profileId: profile.id });
  }
}

const secretName =(profile: Pick<AccountProfile, 'platform'>) => profile.platform === 'ctrader' ? 'cTrader sign-in' : isExchangePlatform(profile.platform) ? 'API key' : 'password';

export async function removeProfile(profile: AccountProfile): Promise<boolean> {
  const name = profile.label || String(profile.login);
  const isConfirmed = await confirmAction({
    title: `Forget ${name}?`,
    body: `Its saved ${secretName(profile)} is removed from this computer's keychain and the account leaves this list. Nothing changes at the broker: open positions and pending orders stay as they are.`,
    keepLabel: 'Keep account',
    goLabel: 'Forget account',
    isDanger: true,
  });
  if (!isConfirmed) return false;
  try {
    await terminal.request('accounts.remove', { id: profile.id });
    return true;
  } catch (error) {
    log(`${name}: ${(error as Error).message}`, 'Accounts');
    return false;
  }
}
