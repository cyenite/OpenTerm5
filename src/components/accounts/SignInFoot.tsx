import { useEffect, useState, type ReactNode } from 'react';
import type { AccountSignIn } from '../../../shared/protocol';
import { signInName, terminal } from '../../lib/session';
import { SigningIn } from '../ui/SigningIn';

export type StatusTone = 'plain' | 'good' | 'warn' | 'bad';

export interface SignInStatus {
  readonly text: ReactNode;
  readonly tone: StatusTone;
}

// The main process refuses a secret it cannot store, so the switch follows what it reports.
export function useCanSaveSecret(): boolean {
  const [canSave, setCanSave] = useState(false);
  useEffect(() => {
    let isCancelled = false;
    void terminal.request('accounts.storage', {}).then((storage) => { if (!isCancelled) setCanSave(storage.canSavePasswords); });
    return () => { isCancelled = true; };
  }, []);
  return canSave;
}

export const sentence = (text: string) => /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;

export const failedStatus = (message: string, cleared: string): SignInStatus => ({ tone: 'bad', text: `Sign-in failed: ${sentence(message)} Nothing was saved, and ${cleared}.` });

// What every platform's footer says before its own words: another sign-in that holds the line,
// or a failure of this saved account that happened elsewhere (at startup, from the list).
export function sharedStatus(signIn: AccountSignIn | null, profileId: string | undefined, isBusy: boolean): SignInStatus | null {
  if (signIn?.state === 'signing-in' && !isBusy) return { tone: 'plain', text: <><SigningIn signIn={signIn} /> Log in here once it finishes.</> };
  if (signIn?.state === 'failed' && profileId && signIn.id === profileId) return { tone: 'bad', text: `The last sign-in to ${signInName(signIn)} failed: ${signIn.error ?? 'no reason given'}` };
  return null;
}

interface SignInFootProps {
  label: string;
  status: SignInStatus;
  isBusy: boolean;
  isBlocked: boolean;
  onBack?: () => void;
}

export function SignInFoot({ label, status, isBusy, isBlocked, onBack }: SignInFootProps) {
  return (
    <div className="sign-in-foot">
      <span role="status" aria-live="polite" className={`sign-in-status is-${status.tone}`}>
        {isBusy && <span className="busy" aria-hidden />}
        {status.text}
      </span>
      {onBack && <button type="button" className="pill tap" disabled={isBusy} onClick={onBack}>Back</button>}
      <button type="submit" className="accounts-go tap" aria-disabled={isBlocked || isBusy}>{label}</button>
    </div>
  );
}
