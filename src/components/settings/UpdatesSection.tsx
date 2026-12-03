import { updatePhases, type UpdateState } from '../../../shared/updates';
import { useStore } from '../../lib/store';
import { requestUpdate, updateStore } from '../../lib/updates';
import { UpdateOptionsField } from '../updates/UpdateOptionsField';

const dotOf = (phase: UpdateState['phase'] | undefined) => phase === 'current' || phase === 'downloaded' ? 'is-good' : phase === 'available' ? 'is-busy' : phase === 'error' ? 'is-bad' : '';

function textOf(state: UpdateState | null): string {
  const next = `OpenTerm ${state?.version ?? ''}`.trim();
  switch (state?.phase ?? 'idle') {
    case 'idle': return 'OpenTerm has not looked for a new version since it started.';
    case 'checking': return 'Asking the release server for the newest version.';
    case 'current': return 'OpenTerm is up to date.';
    case 'available': return `${next} is available. ${state?.canInstall ? 'Download it here or from the status line.' : 'On macOS OpenTerm tells you when a new version is out and links to its release page.'}`;
    case 'downloading': return `Downloading ${next}: ${Math.floor(state?.percent ?? 0)}%. You can keep trading.`;
    case 'downloaded': return `${next} is downloaded. Choose Restart to update, or it installs when you quit.`;
    case 'error': return 'Nothing was changed. OpenTerm tries again at the next check.';
    case 'unsupported': return 'This build cannot update itself. Download new versions from the release page.';
  }
}

interface UpdateActionsProps {
  state: UpdateState | null;
}

function UpdateActions({ state }: UpdateActionsProps) {
  const phase = state?.phase ?? 'idle';
  const isBusy = phase === 'checking' || phase === 'downloading';
  const openRelease = () => requestUpdate('updates.openRelease', {});
  return (
    <div className="st-row">
      {phase === 'available' && (state?.canInstall
        ? <button type="button" className="st-go tap" onClick={() => requestUpdate('updates.download', {})}>Download OpenTerm {state.version}</button>
        : <button type="button" className="st-go tap" onClick={openRelease}>Open the release page</button>)}
      {phase === 'unsupported' && <button type="button" className="st-go tap" onClick={openRelease}>Open the release page</button>}
      {phase === 'downloaded' && <button type="button" className="st-go tap" onClick={() => requestUpdate('updates.install', {})}>Restart to update</button>}
      <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => { if (!isBusy) requestUpdate('updates.check', {}); }}>{phase === 'error' ? 'Check again' : 'Check for updates'}</button>
    </div>
  );
}

// OpenTerm never restarts by itself: Restart to update asks once more in the main process, with
// Restart now and Later.
export function UpdatesSection() {
  const state = useStore(updateStore, (current) => current.state);
  const phase = state?.phase ?? 'idle';
  const label = updatePhases.find((item) => item.key === phase)?.label ?? '';
  const isBusy = phase === 'checking' || phase === 'downloading';
  const hasVersion = !!state?.version && (phase === 'available' || phase === 'downloading' || phase === 'downloaded');
  return (
    <>
      <h2 className="settings-title">Updates</h2>
      <p className="settings-lead">OpenTerm never restarts by itself. The trade copier, signals and guards keep running until you choose to restart.</p>
      <div className="settings-columns">
        <div className="card st-pad">
          <div className="st-product">OpenTerm</div>
          <div className="st-update-state" role="status">
            {isBusy ? <span className="busy" aria-hidden /> : <i className={dotOf(phase)} aria-hidden />}
            {label}{hasVersion ? ` (${state?.version})` : ''}
          </div>
          <p className="st-sub">{textOf(state)}</p>
          {phase === 'downloading' && (
            <div className="prog st-progress" role="progressbar" aria-label="Download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(state?.percent ?? 0)}>
              <span style={{ width: `${state?.percent ?? 0}%` }} />
            </div>
          )}
          {state?.error && <p role="alert" className="st-ban is-bad">{state.error}</p>}
          <UpdateActions state={state} />
          <p className="st-hint" style={{ marginTop: 12 }}>Checks run at startup and every four hours while automatic updates are on. Checks you start are written to the application log under Updates. On the .deb build, installing asks for your administrator password.</p>
        </div>
        <div className="settings-column"><UpdateOptionsField /></div>
      </div>
    </>
  );
}
