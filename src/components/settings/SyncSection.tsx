import { useState, type FormEvent } from 'react';
import { passphraseProblem, syncKindInfo, syncStatuses, type SyncAttention, type SyncMethod, type SyncMethods, type SyncResolution, type SyncView } from '../../../shared/sync';
import { confirmAction } from '../../lib/confirm';
import { showNotice } from '../../lib/notice';
import { useStore } from '../../lib/store';
import { requestSync, syncStore } from '../../lib/sync';
import { SwitchRow } from '../ui/SwitchRow';

function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const run = async <M extends SyncMethod>(method: M, params: SyncMethods[M][0]) => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    setError(await requestSync(method, params));
    setIsBusy(false);
  };
  return { error, isBusy, run };
}

interface ErrorLineProps {
  error: string | null;
}

function ErrorLine({ error }: ErrorLineProps) {
  return error ? <p role="alert" className="st-ban is-bad">{error}</p> : null;
}

interface WaitingProps {
  text: string;
}

function Waiting({ text }: WaitingProps) {
  return <span role="status" className="st-wait"><span className="busy" aria-hidden />{text}</span>;
}

interface SyncStepProps {
  view: SyncView;
}

function DeviceCode({ view }: SyncStepProps) {
  return (
    <>
      <p className="st-sub">Enter this code on the GitHub page that opened in your browser, and check the page names <b>OpenTerm5 Sync</b>:</p>
      <p className="secret" aria-label="GitHub code">{view.userCode}</p>
      <div className="st-row">
        <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.open', { page: 'verification' })}>Open the page again</button>
        <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.cancel', {})}>Cancel</button>
        <Waiting text="Waiting for GitHub" />
      </div>
    </>
  );
}

function StartStep({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  return (
    <>
      <div className="card st-pad">
        <div className="st-ttl">Sync with GitHub</div>
        <ol className="st-steps">
          <li>Create an empty <b>private</b> repository for sync. <button type="button" className="st-link plain tap" onClick={() => void requestSync('sync.open', { page: 'newRepository' })}>Create one on GitHub</button></li>
          <li>Install the <b>OpenTerm5 Sync</b> app on that repository only. <button type="button" className="st-link plain tap" onClick={() => void requestSync('sync.open', { page: 'install' })}>Install the app</button></li>
          <li>Connect GitHub below.</li>
        </ol>
        {view.userCode ? <DeviceCode view={view} /> : <div className="st-row"><button type="button" className="st-go tap" aria-disabled={isBusy} onClick={() => void run('sync.connect', {})}>Connect GitHub</button></div>}
        {!view.userCode && <p className="st-hint">To end OpenTerm's access to GitHub after you stop syncing, <button type="button" className="st-link plain tap" onClick={() => void requestSync('sync.open', { page: 'authorizations' })}>revoke it on GitHub</button>.</p>}
        <ErrorLine error={error ?? view.error} />
      </div>
      {!view.userCode && (
        <div className="card st-pad">
          <div className="st-ttl">Or use a sync file</div>
          <p className="st-sub">No GitHub account? Keep the encrypted sync data in one file instead, on a USB drive, a network share or a folder your cloud storage syncs. Open the same file on each computer.</p>
          <div className="st-row">
            <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void run('sync.useFile', { mode: 'new' })}>Create a sync file</button>
            <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void run('sync.useFile', { mode: 'open' })}>Open a sync file</button>
          </div>
        </div>
      )}
    </>
  );
}

const lockPath = 'M5 7V5.5a3 3 0 016 0V7M3.5 7h9v6.5h-9z';
const globePath = 'M8 2.5a5.5 5.5 0 100 11a5.5 5.5 0 000-11zM2.5 8h11';

function RepositoryStep({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  return (
    <div className="card st-pad">
      <div className="st-ttl">Choose the sync repository</div>
      <p className="st-sub">Signed in to GitHub as {view.login ?? 'you'}. OpenTerm5 Sync can only see the repositories you installed it on.</p>
      {view.repositories.length > 0 && (
        <div className="st-repos">
          {view.repositories.map((repository) => (
            <button key={repository.id} type="button" className="st-repo row tap" aria-disabled={isBusy || !repository.isPrivate} title={repository.isPrivate ? undefined : 'Public repositories are not used for sync'} onClick={() => { if (repository.isPrivate && !isBusy) void run('sync.chooseRepository', { id: repository.id }); }}>
              <svg className="ic" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d={repository.isPrivate ? lockPath : globePath} /></svg>
              <span>{repository.fullName}</span>
              <span>{repository.isPrivate ? 'Private' : 'public, not usable'}</span>
            </button>
          ))}
        </div>
      )}
      {!view.repositories.length && <p className="st-sub">The app is not installed on any repository yet.</p>}
      <div className="st-row">
        <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.open', { page: 'install' })}>Install on a repository</button>
        <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void run('sync.refreshRepositories', {})}>Refresh</button>
        <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.cancel', {})}>Cancel</button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

function CreateStep({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  const [passphrase, setPassphrase] = useState('');
  const problem = passphrase ? passphraseProblem(passphrase) : null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!problem && !isBusy) void run('sync.create', { passphrase: passphrase || null });
  };
  return (
    <form className="card st-pad" onSubmit={submit}>
      <div className="st-ttl">Set up sync</div>
      <p className="st-sub">{view.backend === 'file' ? 'This sync file is new' : `${view.repository} is empty`}, so this computer creates the sync key. You get a recovery code next: it unlocks sync on your other computers.</p>
      {!view.canKeepSecrets && <p className="st-ban is-warn">This computer has no system keychain, so the sync key is kept only until OpenTerm closes. You will need the recovery code again after a restart.</p>}
      <label className="st-lab" htmlFor="sync-passphrase">Passphrase (optional)</label>
      <input id="sync-passphrase" className="st-inp plain" type="password" value={passphrase} autoComplete="new-password" aria-describedby="sync-passphrase-hint" onChange={(event) => setPassphrase(event.target.value)} />
      <p id="sync-passphrase-hint" className={`st-hint${problem ? ' is-bad' : ''}`}>{problem ?? 'A second way to unlock sync, easier to remember than the recovery code. Leave it empty to use the code only.'}</p>
      <div className="st-row">
        <button type="submit" className="st-go tap" aria-disabled={isBusy || !!problem}>Create sync key</button>
        <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.cancel', {})}>Cancel</button>
      </div>
      <ErrorLine error={error} />
    </form>
  );
}

function JoinStep({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  const [isPassphrase, setIsPassphrase] = useState(false);
  const [secret, setSecret] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (secret.trim() && !isBusy) void run('sync.join', isPassphrase ? { passphrase: secret } : { recoveryCode: secret });
  };
  return (
    <form className="card st-pad" onSubmit={submit}>
      <div className="st-ttl">Unlock sync</div>
      <p className="st-sub">{view.backend === 'file' ? 'This sync file' : view.repository} is already set up by another computer. Approve this computer from one that already syncs, or unlock it with the recovery code or your passphrase.</p>
      <div className="st-row"><button type="button" className="st-go tap" aria-disabled={isBusy} onClick={() => void run('sync.requestPairing', {})}>Approve from another computer</button></div>
      <label className="st-lab" htmlFor="sync-secret">{isPassphrase ? 'Passphrase' : 'Recovery code'}</label>
      <input id="sync-secret" className={`st-inp plain${isPassphrase ? '' : ' is-mono'}`} type={isPassphrase ? 'password' : 'text'} value={secret} placeholder={isPassphrase ? undefined : 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX'} autoComplete="off" spellCheck={false} onChange={(event) => setSecret(event.target.value)} />
      <div className="st-row">
        <button type="submit" className="pill st-btn tap" aria-disabled={isBusy || !secret.trim()}>{isBusy ? 'Unlocking…' : 'Unlock'}</button>
        <button type="button" className="st-link plain tap" onClick={() => { setIsPassphrase(!isPassphrase); setSecret(''); }}>{isPassphrase ? 'Use the recovery code' : 'Use the passphrase'}</button>
        <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.cancel', {})}>Cancel</button>
      </div>
      <ErrorLine error={error} />
    </form>
  );
}

interface PairingWordsProps {
  words: readonly string[];
}

function PairingWords({ words }: PairingWordsProps) {
  return <p className="secret is-words" aria-label="Pairing words">{words.join(' ')}</p>;
}

// The three words are typed, never filled in: they prove the key came from the person's computer.
function PairingStep({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  const [words, setWords] = useState('');
  if (view.isPairingApproved) {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      if (words.trim() && !isBusy) void run('sync.confirmPairing', { words });
    };
    return (
      <form className="card st-pad" onSubmit={submit}>
        <div className="st-ttl">Confirm the approval</div>
        <p className="st-sub">The other computer approved this one and now shows three words. Type them here: they prove the sync key really came from your computer.</p>
        <label className="st-lab" htmlFor="sync-words">Three words from the other computer</label>
        <input id="sync-words" className="st-inp plain" value={words} autoComplete="off" spellCheck={false} onChange={(event) => setWords(event.target.value)} />
        <div className="st-row">
          <button type="submit" className="st-go tap" aria-disabled={isBusy || !words.trim()}>Confirm</button>
          <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void run('sync.cancelPairing', {})}>Cancel</button>
        </div>
        <ErrorLine error={error} />
      </form>
    );
  }
  return (
    <div className="card st-pad">
      <div className="st-ttl">Waiting for approval</div>
      <p className="st-sub">On a computer that already syncs, open Settings, then Sync. Approve the request there only if it shows exactly these six words.</p>
      <PairingWords words={view.pairingWords} />
      <div className="st-row">
        <Waiting text="Waiting for the other computer" />
        <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void run('sync.cancelPairing', {})}>Use the recovery code instead</button>
      </div>
      <ErrorLine error={error ?? view.error} />
    </div>
  );
}

function RecoveryStep({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  const [answers, setAnswers] = useState<string[]>(view.recoveryCheck.map(() => ''));
  const [isCopied, setIsCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(view.recoveryCode ?? '');
    setIsCopied(true);
    // The code should not linger on the clipboard.
    setTimeout(() => { void navigator.clipboard.writeText('').catch(() => undefined); setIsCopied(false); }, 60_000);
  };
  const isShort = answers.some((answer) => answer.trim().length !== 4);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isShort && !isBusy) void run('sync.confirmRecovery', { answers });
  };
  return (
    <form className="card st-pad" onSubmit={submit}>
      <div className="st-ttl">Save your recovery code</div>
      <p className="st-sub">Keep it in your password manager or on paper. With it you can unlock sync on any computer, even if you lose this one. Nobody, including OpenTerm, can recover your synced data without it.</p>
      <p className="secret" aria-label="Recovery code">{view.recoveryCode}</p>
      <div className="st-row">
        <button type="button" className="pill st-btn tap" onClick={() => void copy()}>{isCopied ? 'Copied for 60 seconds' : 'Copy'}</button>
        <span className="st-hint" style={{ margin: 0 }}>The copy is cleared from the clipboard after 60 seconds.</span>
      </div>
      <p className="st-sub" style={{ marginTop: 14, color: 'var(--label)' }}>To show it is saved, type these groups of the code:</p>
      <div className="st-checks">
        {view.recoveryCheck.map((group, index) => (
          <div key={group}>
            <label className="st-lab" htmlFor={`sync-group-${group}`}>Group {group}</label>
            <input id={`sync-group-${group}`} className="st-inp plain is-mono" maxLength={4} value={answers[index] ?? ''} autoComplete="off" spellCheck={false} onChange={(event) => setAnswers(answers.map((answer, position) => position === index ? event.target.value : answer))} />
          </div>
        ))}
      </div>
      <div className="st-row"><button type="submit" className="st-go tap" aria-disabled={isBusy || isShort}>I saved it</button></div>
      <ErrorLine error={error} />
    </form>
  );
}

interface Resolution {
  readonly choice: SyncResolution;
  readonly label: string;
  readonly isAsked?: boolean;
}

const resolutions: Partial<Record<SyncAttention['reason'], readonly Resolution[]>> = {
  held: [{ choice: 'useSynced', label: 'Restore from sync' }, { choice: 'allowDeletions', label: 'Delete everywhere', isAsked: true }],
  join: [{ choice: 'merge', label: 'Merge' }, { choice: 'useSynced', label: 'Use synced data', isAsked: true }],
  stale: [{ choice: 'useSynced', label: 'Use the synced data', isAsked: true }],
  rollback: [{ choice: 'acceptHistory', label: 'I restored it on purpose' }],
};

const changeLine = (change: SyncAttention['changes'][number]) => `${syncKindInfo(change.kind).label}: ${change.removed} of ${change.total} removed ${change.side === 'local' ? 'on this computer' : 'on another computer'}`;

// Removing data everywhere or replacing this computer's asks first: neither can be undone from sync.
function askResolution(attention: SyncAttention, resolution: Resolution): Promise<boolean> {
  if (!resolution.isAsked) return Promise.resolve(true);
  if (resolution.choice === 'allowDeletions') {
    return confirmAction({
      title: 'Delete this data on every computer?',
      body: `${attention.changes.map(changeLine).join('. ')}${attention.changes.length ? '. ' : ''}It is removed from every computer that syncs, and sync cannot bring it back.`,
      keepLabel: 'Decide later',
      goLabel: 'Delete everywhere',
      isDanger: true,
    });
  }
  return confirmAction({
    title: 'Replace this computer\'s layouts and lists?',
    body: attention.reason === 'join'
      ? 'This computer\'s layouts, drawings and lists are replaced with the synced ones. Saved accounts and their passwords always merge.'
      : 'This computer\'s synced data is replaced with the copy in sync. What only this computer had is not kept.',
    keepLabel: 'Decide later',
    goLabel: resolution.label,
    isDanger: true,
  });
}

interface AttentionCalloutProps {
  attention: SyncAttention;
}

function AttentionCallout({ attention }: AttentionCalloutProps) {
  const { error, isBusy, run } = useAction();
  const choices = resolutions[attention.reason] ?? [];
  const resolve = async (resolution: Resolution) => {
    if (isBusy || !await askResolution(attention, resolution)) return;
    void run('sync.resolve', { choice: resolution.choice });
  };
  return (
    <div className="st-ban is-warn" role="alert">
      <p>{attention.message}</p>
      {attention.changes.length > 0 && <ul>{attention.changes.map((change) => <li key={`${change.kind}-${change.side}`}>{changeLine(change)}</li>)}</ul>}
      <div className="st-row">
        {attention.reason === 'reconnect' && <button type="button" className="st-go tap" aria-disabled={isBusy} onClick={() => void run('sync.connect', {})}>Reconnect GitHub</button>}
        {choices.map((resolution) => <button key={resolution.choice} type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void resolve(resolution)}>{resolution.label}</button>)}
        {attention.reason !== 'reconnect' && attention.reason !== 'join' && <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void run('sync.syncNow', {})}>Try again</button>}
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

// Approving wraps the sync key to that computer, so the words must match what it shows.
function PairingRequests({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  if (!view.pairingRequests.length) return null;
  return (
    <>
      {view.pairingRequests.map((request) => (
        <div key={request.deviceId} className="st-ban is-warn" role="alert">
          <p>A computer asks to join sync. Approve only if the new computer shows exactly the same six words. If you did not ask, decline.</p>
          <PairingWords words={request.words} />
          <div className="st-row">
            <button type="button" className="st-go tap" aria-disabled={isBusy} onClick={() => void run('sync.answerPairing', { deviceId: request.deviceId, isApproved: true })}>The words match: approve</button>
            <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void run('sync.answerPairing', { deviceId: request.deviceId, isApproved: false })}>Decline</button>
          </div>
        </div>
      ))}
      <ErrorLine error={error} />
    </>
  );
}

const formatWhen = (time: number | null) => time ? new Date(time).toLocaleString() : 'never';

function OnCard({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  const status = syncStatuses.find((item) => item.key === view.status)?.label;
  const isFile = view.backend === 'file';
  const isWarned = view.status === 'attention' || !!view.attention || view.pairingRequests.length > 0;
  const isQuiet = view.status === 'offline' || view.status === 'retrying';
  const disconnect = async () => {
    const isConfirmed = await confirmAction({
      title: 'Stop syncing this computer?',
      body: `This computer forgets the sync key and stops syncing. Your data here and in the ${isFile ? 'sync file' : 'repository'} stays.${isFile ? '' : ' To also end OpenTerm\'s access to GitHub, revoke it on GitHub afterwards.'}`,
      keepLabel: 'Keep syncing',
      goLabel: 'Stop syncing this computer',
      isDanger: true,
    });
    if (!isConfirmed) return;
    await run('sync.disconnect', {});
    if (!isFile) showNotice('This computer stopped syncing. To end OpenTerm\'s access, revoke it on GitHub from Settings, Sync.');
  };
  return (
    <div className="card st-pad">
      <div className="st-on-head">
        <i className={isWarned ? 'is-warn' : isQuiet ? 'is-quiet' : ''} aria-hidden />
        <div className="st-ttl">{isFile ? 'Syncing through a sync file' : `Syncing with ${view.repository}`}</div>
      </div>
      <p className="st-sub" role="status">{status}. Last synced {formatWhen(view.lastSyncedAt)}. {isFile ? `File: ${view.repository}.` : `GitHub account: ${view.login ?? 'not connected'}.`}</p>
      {view.userCode && (
        <div className="st-ban" role="group" aria-label="GitHub code">
          <p>Enter this code on the GitHub page that opened in your browser, and check the page names OpenTerm5 Sync:</p>
          <p className="secret" aria-label="GitHub code">{view.userCode}</p>
          <div className="st-row">
            <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.open', { page: 'verification' })}>Open the page again</button>
            <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.cancel', {})}>Cancel</button>
            <Waiting text="Waiting for GitHub" />
          </div>
        </div>
      )}
      {view.pairingConfirmation.length > 0 && (
        <div className="st-ban is-good" role="status">
          <p>Approved. Type these three words on the new computer to finish:</p>
          <PairingWords words={view.pairingConfirmation} />
          <div className="st-row"><button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.dismissConfirmation', {})}>Done</button></div>
        </div>
      )}
      <PairingRequests view={view} />
      {view.attention && !view.userCode && <AttentionCallout attention={view.attention} />}
      {!view.isRecoveryConfirmed && <p className="st-ban is-warn" role="note">The recovery code for this sync was never confirmed. Make a new one and save it.</p>}
      {isQuiet && view.error && <p className="st-ban is-warn" role="note">{view.error} OpenTerm keeps your edits and tries again.</p>}
      <p className="st-sub">Layouts, charts, drawings, watchlists, templates, alerts, Pine scripts, saved accounts and settings stay the same on your computers. Panels, and which layout is in front, stay with each one.</p>
      {view.devices.length > 0 && (
        <div className="st-drows" role="table" aria-label="Computers">
          <div className="st-drow is-cap" role="row"><span role="columnheader">Computer</span><span role="columnheader">System</span><span role="columnheader">Last synced</span></div>
          {view.devices.map((device) => (
            <div key={device.id} className={`st-drow${device.isRevoked ? ' is-off' : ''}`} role="row">
              <span role="cell"><b>{device.name}</b><span>{device.isThisComputer ? ' (this computer)' : device.isRevoked ? ' (removed)' : ''}</span></span>
              <span role="cell">{device.platform}</span>
              <span role="cell">{formatWhen(device.lastSeen)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="st-row">
        <button type="button" className="pill st-btn tap" aria-disabled={isBusy || !!view.attention} onClick={() => { if (!view.attention) void run('sync.syncNow', {}); }}>Sync now</button>
        <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => void run('sync.newRecoveryCode', {})}>New recovery code</button>
        <button type="button" className="pill st-btn tap" onClick={() => void requestSync('sync.open', { page: 'repository' })}>{isFile ? 'Show file' : 'Open repository'}</button>
        <span className="st-spacer" />
        <button type="button" className="pill st-btn tap is-danger" aria-disabled={isBusy} onClick={() => void disconnect()}>Disconnect…</button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

// Secrets and the CID sync only on request, and only where the system keychain can hold them.
function SharingCard({ view }: SyncStepProps) {
  const { error, isBusy, run } = useAction();
  const share = (change: Partial<SyncMethods['sync.setSharing'][0]>) => void run('sync.setSharing', { isSecretsSynced: view.isSecretsSynced, isIdentitySynced: view.isIdentitySynced, ...change });
  return (
    <div className="card st-switches">
      <div className="st-switches-head">
        <div className="st-ttl">Passwords and identity</div>
        <p className="st-sub">Saved accounts always sync. Their passwords and the CID sync only if you turn them on here, on each computer.</p>
      </div>
      <SwitchRow
        label="Sync saved passwords, API keys and webhook secrets"
        hint={view.canKeepSecrets ? 'Encrypted with your sync key, and stored here in the system keychain. The newest saved password wins.' : 'This computer has no system keychain, so passwords cannot be kept here.'}
        isOn={view.isSecretsSynced}
        isDisabled={isBusy || !view.canKeepSecrets}
        onChange={(isSecretsSynced) => share({ isSecretsSynced })}
      />
      <SwitchRow
        label="Use one CID on all my computers"
        hint="Brokers and prop firms then see your computers as one device. Off, each computer is its own device. Logging in to one account from two computers at once can look like one device on two networks."
        isOn={view.isIdentitySynced}
        isDisabled={isBusy || view.isIdentityChoiceNeeded}
        onChange={(isIdentitySynced) => share({ isIdentitySynced })}
      />
      {view.isIdentityChoiceNeeded && (
        <div className="st-ban is-warn" role="alert">
          <p>Your other computers already share a different CID. Which one should all your computers use? A change applies from each computer's next login.</p>
          <div className="st-row">
            <button type="button" className="st-go tap" aria-disabled={isBusy} onClick={() => share({ isIdentitySynced: true, identityChoice: 'synced' })}>Use the synced CID</button>
            <button type="button" className="pill st-btn tap" aria-disabled={isBusy} onClick={() => share({ isIdentitySynced: true, identityChoice: 'this' })}>Use this computer's CID</button>
          </div>
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

function factsOf(view: SyncView): [string, string][] {
  const key = view.canKeepSecrets ? 'This computer\'s system keychain' : 'In memory until OpenTerm closes';
  if (view.phase === 'on') {
    return [
      ['Synced data', view.backend === 'file' ? view.repository ?? 'A sync file' : `${view.repository}, a private repository`],
      ['Sync key', key],
      ['Recovery code', view.isRecoveryConfirmed ? 'Confirmed as saved by you' : 'Never confirmed'],
      ['Passwords', view.isSecretsSynced ? 'Synced, encrypted with the sync key' : 'Stay on each computer'],
      ['CID', view.isIdentitySynced ? 'One for all your computers' : 'One per computer'],
    ];
  }
  return [
    ['Encryption', 'On this computer, before anything leaves it'],
    ['Sync key', view.canKeepSecrets ? 'Kept in this computer\'s system keychain' : 'In memory until OpenTerm closes: this computer has no system keychain'],
    ['Recovery code', 'Shown once at setup. It unlocks sync on any computer'],
    ['New computers', 'Approved from one that syncs, with words you compare'],
    ['Passwords, CID', 'Not synced unless you turn them on'],
  ];
}

function FactsCard({ view }: SyncStepProps) {
  return (
    <div className="card st-pad">
      <div className="st-ttl">{view.phase === 'on' ? 'Where things are kept' : 'How it is protected'}</div>
      <div className="st-facts">
        {factsOf(view).map(([label, value]) => <div key={label} className="kv"><span>{label}</span><span>{value}</span></div>)}
      </div>
    </div>
  );
}

function SyncStep({ view }: SyncStepProps) {
  switch (view.phase) {
    case 'off':
    case 'signingIn': return <StartStep view={view} />;
    case 'choosingRepository': return <RepositoryStep view={view} />;
    case 'creating': return <CreateStep view={view} />;
    case 'joining': return <JoinStep view={view} />;
    case 'pairing': return <PairingStep view={view} />;
    case 'savingCode': return <RecoveryStep key={view.recoveryCode} view={view} />;
    case 'on': return <OnCard view={view} />;
  }
}

export function SyncSection() {
  const view = useStore(syncStore, (state) => state.view);
  return (
    <>
      <h2 className="settings-title">Sync across computers</h2>
      <p className="settings-lead">Keep your layouts, drawings and settings the same on every computer. Everything is encrypted on this computer before it leaves, so GitHub only ever stores data it cannot read.</p>
      {view ? (
        <div className="settings-columns">
          <div className="settings-column"><SyncStep view={view} /></div>
          <div className="settings-column">
            {view.phase === 'on' && <SharingCard view={view} />}
            <FactsCard view={view} />
          </div>
        </div>
      ) : <Waiting text="Loading" />}
    </>
  );
}
