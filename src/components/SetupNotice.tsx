import { useEffect, useState } from 'react';
import { setupArmings, type SetupArming } from '../lib/agent/book-watch';
import { workspace } from '../lib/workspace';

// A watched setup that just armed, until dismissed.
export function SetupNotice() {
  const [arming, setArming] = useState<SetupArming | null>(null);
  useEffect(() => {
    let shown = Date.now();
    return setupArmings.subscribe(() => {
      const latest = setupArmings.get().armings.at(-1);
      if (!latest || latest.time < shown) return;
      shown = latest.time + 1;
      setArming(latest);
    });
  }, []);
  if (!arming) return null;
  return (
    <aside className="price-alert-notice setup-notice" role="status" aria-live="polite">
      <strong>{arming.market}: {arming.setup} armed</strong>
      <span>{arming.detail}</span>
      <button type="button" onClick={() => { workspace.set({ page: 'study' }); setArming(null); }}>Open Study</button>
      <button type="button" aria-label="Dismiss setup notice" onClick={() => setArming(null)}>×</button>
    </aside>
  );
}
