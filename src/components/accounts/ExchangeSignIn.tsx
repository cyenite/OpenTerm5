import { useState } from 'react';
import { exchangeEnvironments, type AccountProfile, type ExchangeLogin, type ExchangePlatform } from '../../../shared/protocol';
import { refreshSession, session, terminal } from '../../lib/session';
import { useStore } from '../../lib/store';
import { Segments } from '../ui/Segments';
import { SwitchRow } from '../ui/SwitchRow';
import { failedStatus, sharedStatus, SignInFoot, useCanSaveSecret, type SignInStatus } from './SignInFoot';

interface ExchangeSignInProps {
  platform: ExchangePlatform;
  profile?: AccountProfile;
}

// Binance takes either kind of key; the secret box changes, the request does not: the main process
// tells an Ed25519 PEM from an HMAC secret by its text.
const keyTypes = [
  { key: 'hmac', label: 'HMAC' },
  { key: 'ed25519', label: 'Ed25519' },
] as const;

type KeyType = (typeof keyTypes)[number]['key'];

const keyGuides: Record<ExchangePlatform, { placeholder: string; guide: (environment: string, keyType: KeyType) => string }> = {
  bybit: {
    placeholder: 'Bybit demo',
    guide: (environment) => `Create a system-generated key on ${environment === 'demo' ? 'Bybit, after switching to Demo Trading' : environment === 'testnet' ? 'testnet.bybit.com' : 'Bybit'} with Contract Orders and Positions allowed and Withdraw off. OpenTerm refuses keys that can withdraw. Keys without an IP restriction stop working after 90 days.`,
  },
  binance: {
    placeholder: 'Binance demo',
    guide: (environment, keyType) => `Create a key on ${environment === 'demo' ? 'demo.binance.com' : 'Binance'} with Enable Futures on and Enable Withdrawals off${environment === 'demo' ? ' (demo keys cannot be checked, so make sure yourself)' : '; OpenTerm refuses keys that can withdraw'}. ${keyType === 'hmac' ? 'An HMAC key needs an IP restriction before Binance lets it trade.' : 'A self-generated Ed25519 key trades without an IP restriction: register its public key on Binance and paste the private key (PEM) here.'}`,
  },
};

export function ExchangeSignIn({ platform, profile }: ExchangeSignInProps) {
  const signIn = useStore(session, (state) => state.signIn);
  const canSaveSecret = useCanSaveSecret();
  const environments = exchangeEnvironments[platform];
  const initial: string = environments.find((item) => item.restUrl === profile?.webEndpoint)?.key ?? environments[0].key;
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState(profile?.label ?? '');
  const [apiKey, setApiKey] = useState('');
  const [keyType, setKeyType] = useState<KeyType>('hmac');
  const [apiSecret, setApiSecret] = useState('');
  const [environment, setEnvironment] = useState(initial);
  const [isBusy, setIsBusy] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [isPasswordSaved, setIsPasswordSaved] = useState(profile?.isPasswordSaved ?? false);
  const isSigningIn = signIn?.state === 'signing-in';
  const guide = keyGuides[platform];
  const isPemBox = platform === 'binance' && keyType === 'ed25519';
  const hasBasics = !!apiKey && !!apiSecret;
  const isBlocked = !hasBasics || isSigningIn || isBusy;
  const submit = async () => {
    if (isBlocked) return;
    setIsBusy(true);
    setIsDone(false);
    setError(null);
    try {
      const next = await terminal.request('exchange.login', { platform, environment, apiKey, apiSecret, label, isPasswordSaved } as ExchangeLogin);
      session.set({ account: next });
      await refreshSession();
      setIsDone(true);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setApiSecret('');
      setIsBusy(false);
    }
  };

  const shared = sharedStatus(signIn, profile?.id, isBusy);
  const status: SignInStatus = isBusy ? { tone: 'plain', text: 'Signing in…' }
    : error ? failedStatus(error, 'the secret field was cleared')
    : shared ?? (isDone ? { tone: 'good', text: 'Connected. The account is saved on the left.' }
    : !hasBasics ? { tone: 'plain', text: 'Paste the key and its secret' }
    : { tone: 'plain', text: 'Ready' });
  const isFailed = !!error || shared?.tone === 'bad';
  return (
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="segs-sub">
        <Segments label="Environment" value={environment} options={environments} height={32} onChange={(next) => { if (!isBusy) { setEnvironment(next); setError(null); } }} />
        {platform === 'binance' && <Segments label="Key type" value={keyType} options={keyTypes} height={32} onChange={(next) => { if (!isBusy) { setKeyType(next); setApiSecret(''); } }} />}
      </div>
      <div className="group">
        <div className="field"><label htmlFor="sign-in-key">API key</label><input id="sign-in-key" value={apiKey} disabled={isBusy} onChange={(event) => setApiKey(event.target.value.trim())} placeholder="Paste the key" autoComplete="off" spellCheck={false} /></div>
        {isPemBox
          ? <div className="field is-tall"><label htmlFor="sign-in-secret">Private key PEM</label><textarea id="sign-in-secret" value={apiSecret} disabled={isBusy} onChange={(event) => setApiSecret(event.target.value.trim())} placeholder="-----BEGIN PRIVATE KEY-----" autoComplete="off" spellCheck={false} rows={4} /></div>
          : <div className="field"><label htmlFor="sign-in-secret">API secret</label><input id="sign-in-secret" type="password" value={apiSecret} disabled={isBusy} onChange={(event) => setApiSecret(event.target.value.trim())} placeholder="Paste it here" autoComplete="off" /></div>}
        <div className="field"><label htmlFor="sign-in-label">Label</label><input id="sign-in-label" value={label} disabled={isBusy} onChange={(event) => setLabel(event.target.value)} placeholder={`Optional, e.g. ${guide.placeholder}`} maxLength={128} autoComplete="off" /></div>
      </div>
      <div className="group is-switches">
        <SwitchRow
          label="Save API secret securely"
          hint={canSaveSecret ? 'Encrypted with your system keychain.' : 'Secure OS storage is unavailable. The secret stays in memory until you quit.'}
          isOn={isPasswordSaved}
          isDisabled={isBusy || !canSaveSecret}
          onChange={setIsPasswordSaved}
        />
      </div>
      <p className="note">{guide.guide(environment, keyType)}</p>
      <SignInFoot label={isBusy ? 'Signing in…' : isFailed ? 'Try again' : 'Log in'} status={status} isBusy={isBusy} isBlocked={isBlocked} />
    </form>
  );
}
