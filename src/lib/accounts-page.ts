import { Store } from './store';

// What the right side of the Accounts page shows. `null` shows the active account, or the
// sign-in form when there is none. A sign-in with `profileId` edits that saved login.
export type AccountsView =
  | { readonly kind: 'account'; readonly profileId: string }
  | { readonly kind: 'signIn'; readonly profileId?: string };

// `serial` changes on every request, so asking for the same form again starts it afresh.
export const accountsPage = new Store<{ view: AccountsView | null; serial: number }>({ view: null, serial: 0 });

export function showAccountsView(view: AccountsView | null): void {
  accountsPage.set((state) => ({ view, serial: state.serial + 1 }));
}
