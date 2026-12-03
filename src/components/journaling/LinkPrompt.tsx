import { useState } from 'react';
import type { JournalingView, PendingLink } from '../../../shared/journaling';
import { journaling, journalingStore } from '../../lib/journaling';
import { Callout } from '../ui/Controls';

interface LinkPromptProps {
  link: PendingLink;
  view: JournalingView;
}

// A link can come from anyone, and connecting with someone else's code would send this account's
// trades to their journal, so the account it connects to is shown and confirmed first.
export function LinkPrompt({ link, view }: LinkPromptProps) {
  const [error, setError] = useState<string | null>(null);
  const isBusy = view.flow !== 'idle';
  const confirm = async () => {
    if (isBusy) return;
    setError(null);
    try { journalingStore.set({ view: await journaling.request('journaling.confirmLink', {}) }); }
    catch (reason) { setError((reason as Error).message); }
  };
  const dismiss = () => void journaling.request('journaling.dismissLink', {}).then((next) => journalingStore.set({ view: next })).catch(() => undefined);
  return (
    <section className="fgroup is-padded wprompt" role="alertdialog" aria-labelledby="journal-prompt-title" aria-describedby="journal-prompt-detail">
      <div>
        <h3 id="journal-prompt-title" className="wprompt-title">Connect Journaling to Tradescribe as {link.email || 'this account'}?</h3>
        <p id="journal-prompt-detail" className="wstep-detail">
          {link.name ? `${link.name}'s journal` : 'The journal'} on {link.platform}. Continue only if you just chose to connect OpenTerm in Tradescribe. With someone else's code, your trades would go to their journal.
        </p>
      </div>
      {error && <Callout tone="bad" title="Not connected.">{error}</Callout>}
      <div className="wstep-row is-end">
        <button type="button" className="pill tap" onClick={dismiss} autoFocus>Cancel</button>
        <button type="button" className="pill is-primary tap" aria-disabled={isBusy} onClick={confirm}>Connect</button>
      </div>
    </section>
  );
}
