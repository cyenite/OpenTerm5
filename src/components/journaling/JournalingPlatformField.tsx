import { useEffect, useState } from 'react';
import { defaultPlatformUrl, parsePlatformUrl } from '../../../shared/journaling';
import { confirmAction } from '../../lib/confirm';
import { journaling, journalingStore } from '../../lib/journaling';
import { useStore } from '../../lib/store';

// Saved through the journaling service, not with the connection settings: saving those reconnects
// MT5, and a platform change only concerns Journaling.
export function JournalingPlatformField() {
  const view = useStore(journalingStore, (state) => state.view);
  const saved = view?.platformUrl ?? defaultPlatformUrl;
  const [url, setUrl] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  useEffect(() => setUrl(saved), [saved]);

  const isChanged = url.trim() !== saved;
  const save = async () => {
    if (!isChanged || isSaving) return;
    setError(null);
    setMessage(null);
    let next: string;
    try { next = parsePlatformUrl(url); }
    catch (reason) { setError((reason as Error).message); return; }
    if (next === saved) { setUrl(saved); return; }
    const isLinked = view?.isConnected || view?.isReconnectNeeded;
    if (isLinked && !await confirmAction({
      title: 'Change the journaling platform?',
      body: `Journaling disconnects from ${saved} and you connect again on ${next}.`,
      keepLabel: `Keep ${saved}`,
      goLabel: 'Change and disconnect',
      isDanger: true,
    })) return;
    setIsSaving(true);
    try {
      journalingStore.set({ view: await journaling.request('journaling.setPlatform', { url: next }) });
      setMessage(isLinked ? 'Saved. Journaling is disconnected; connect it on the Journaling page.' : 'Saved.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setIsSaving(false); }
  };

  return (
    <form className="card st-pad" aria-label="Journaling platform" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="st-ttl">Journaling platform</div>
      <label className="st-lab" htmlFor="journaling-platform">Platform address</label>
      <input id="journaling-platform" className="st-inp plain is-mono" value={url} spellCheck={false} autoComplete="off" placeholder={defaultPlatformUrl} onChange={(event) => { setUrl(event.target.value); setError(null); setMessage(null); }} />
      <p className="st-hint">Where Journaling sends your trades. Change it only if you host Tradescribe yourself; plain http works for localhost.</p>
      {error && <p role="alert" className="st-ban is-bad">{error}</p>}
      {message && <p role="status" className="st-hint" style={{ color: 'var(--label)' }}>{message}</p>}
      <div className="st-row">
        {url !== defaultPlatformUrl && <button type="button" className="pill st-btn tap" onClick={() => { setUrl(defaultPlatformUrl); setError(null); setMessage(null); }}>Use {defaultPlatformUrl}</button>}
        <button type="submit" className="pill st-btn tap" aria-disabled={!isChanged || isSaving}>Save platform</button>
      </div>
    </form>
  );
}
