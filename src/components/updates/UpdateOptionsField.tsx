import { useState } from 'react';
import { updates, updateStore } from '../../lib/updates';
import { useStore } from '../../lib/store';
import { SwitchRow } from '../ui/SwitchRow';

// Saved on its own like the journaling platform: applying connection settings reconnects MT5.
export function UpdateOptionsField() {
  const state = useStore(updateStore, (current) => current.state);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const toggle = async (isAutomatic: boolean) => {
    setIsSaving(true);
    setError(null);
    try { updateStore.set({ state: await updates.request('updates.setAutomatic', { isAutomatic }) }); }
    catch (reason) { setError((reason as Error).message); }
    finally { setIsSaving(false); }
  };

  return (
    <div className="card st-switches is-single">
      <SwitchRow
        label="Check for and download updates automatically"
        hint={state?.canInstall === false
          ? 'On macOS OpenTerm tells you when a new version is out and links to its release page.'
          : 'Updates download in the background and install when you choose Restart to update or quit. OpenTerm never restarts by itself.'}
        isOn={state?.isAutomatic ?? true}
        isDisabled={!state || isSaving}
        onChange={(isAutomatic) => void toggle(isAutomatic)}
      />
      {error && <p role="alert" className="st-ban is-bad">{error}</p>}
    </div>
  );
}
