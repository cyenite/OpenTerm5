import { useEffect } from 'react';
import { accountsPage } from '../../lib/accounts-page';
import { log, session, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { AccountDetail } from '../accounts/AccountDetail';
import { AccountList } from '../accounts/AccountList';
import { SignInForm } from '../accounts/SignInForm';

// Saved accounts on the left, the selected account or the sign-in form on the right. With nothing
// asked for, the account in use shows, or the form when there is none.
export function AccountsPage() {
  const view = useStore(accountsPage, (state) => state.view);
  const serial = useStore(accountsPage, (state) => state.serial);
  const accounts = useStore(session, (state) => state.accounts);
  const profileId = useStore(session, (state) => state.profileId);
  useEffect(() => {
    void terminal.request('accounts.list', {}).then((profiles) => session.set({ accounts: profiles })).catch((error: Error) => log(error.message, 'Accounts'));
  }, []);
  const shownId = view?.kind === 'account' ? view.profileId : view === null ? profileId : null;
  const index = accounts.findIndex((item) => item.id === shownId);
  const shown = index >= 0 ? accounts[index] : null;
  const edited = view?.kind === 'signIn' && view.profileId ? accounts.find((item) => item.id === view.profileId) : undefined;
  return (
    <div className="accounts-page">
      <AccountList selectedId={shown?.id ?? edited?.id ?? null} isNewShown={!shown && !edited} />
      <main className="accounts-main scroll">
        {shown ? <AccountDetail key={shown.id} index={index} profile={shown} /> : <SignInForm key={`${serial}:${edited?.id ?? ''}`} profile={edited} />}
      </main>
    </div>
  );
}
