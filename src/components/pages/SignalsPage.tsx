import { useEffect, useState } from 'react';
import type { NotificationTarget, SignalRecord, WebhookSettings, WebhookSource } from '../../../shared/automation';
import { notificationEvents, notificationKinds, signalActions } from '../../../shared/automation';
import { distanceUnits, riskModes } from '../../../shared/risk';
import { automation, automationStore, refreshAutomation } from '../../lib/automation';
import { confirmAction } from '../../lib/confirm';
import { formatTime } from '../../lib/format';
import { session } from '../../lib/session';
import { useStore } from '../../lib/store';
import type { Tone } from '../ui/Controls';
import { Callout, EmptyState, FieldRow, NumberField, SelectField, Switch, TextField, statusLabel } from '../ui/Controls';
import { Segments } from '../ui/Segments';
import { UnlockRow } from '../ui/UnlockRow';
import { BigSwitch, Dot, EventRow, ListAdd, ListHead, ListRow, PageTitle, SectionHead, WorkPage, isToday, shortTime } from './WorkPage';

const sizingModes = [{ key: 'signal', label: 'From the signal' }, ...riskModes] as const;

const sourceViews = [
  { key: 'settings', label: 'Settings' },
  { key: 'connect', label: 'Connect' },
  { key: 'test', label: 'Test' },
  { key: 'notify', label: 'Notify' },
] as const;

type SourceView = (typeof sourceViews)[number]['key'];

const signalFields = [
  { name: 'action', detail: `${signalActions.map((action) => action.key).join(', ')} (also long, short, exit, flat)` },
  { name: 'symbol / ticker', detail: 'Exchange prefixes like OANDA: are removed; then the symbol map and suffix apply.' },
  { name: 'volume | risk | risk_money', detail: 'Lots, percent of balance, or account-currency amount (only when sizing is "from the signal").' },
  { name: 'sl | sl_points | sl_pips', detail: 'Stop as a price or a distance from entry.' },
  { name: 'tp | tp_points | tp_pips | tp_r', detail: 'Up to 5 targets; each gets an equal share. tp_r is a multiple of the stop distance.' },
  { name: 'price, expiration_minutes', detail: 'For limit and stop orders.' },
  { name: 'trailing_points, trailing_start_points, breakeven_r', detail: 'Managed by OpenTerm while it is running.' },
  { name: 'close_percent, ticket, scope', detail: 'Partial closes, one ticket, or "symbol" to include trades not opened by this source.' },
  { name: 'id', detail: 'Idempotency key: a repeated id within 24 hours is answered without trading again.' },
] as const;

const recordTone = (status: SignalRecord['status']): Tone => (status === 'executed' ? 'good' : status === 'rejected' || status === 'failed' ? 'bad' : 'neutral');

function copy(text: string): void {
  void navigator.clipboard.writeText(text);
}

interface CopyButtonProps {
  text: string;
  isTall?: boolean;
}

function CopyButton({ text, isTall }: CopyButtonProps) {
  const [isCopied, setIsCopied] = useState(false);
  return <button type="button" className={`pill tap${isTall ? ' wcopy' : ''}`} onClick={() => { copy(text); setIsCopied(true); setTimeout(() => setIsCopied(false), 1500); }}>{isCopied ? 'Copied' : 'Copy'}</button>;
}

interface CodeStepProps {
  title: string;
  detail?: string;
  code: string;
}

function CodeStep({ title, detail, code }: CodeStepProps) {
  return (
    <div className="wstep">
      <div className="wstep-head">
        <span className="wstep-title">{title}</span>
        <CopyButton text={code} />
      </div>
      {detail && <div className="wstep-detail">{detail}</div>}
      <pre className="wcode">{code}</pre>
    </div>
  );
}

interface SourceSettingsProps {
  source: WebhookSource;
  onChange: (source: WebhookSource) => void;
  onRemove: () => void;
}

function SourceSettings({ source, onChange, onRemove }: SourceSettingsProps) {
  const accounts = useStore(session, (state) => state.accounts);
  const [isRevealed, setIsRevealed] = useState(false);
  const set = (patch: Partial<WebhookSource>) => onChange({ ...source, ...patch });
  const renew = async () => {
    const isConfirmed = await confirmAction({ title: 'Make a new secret?', body: 'Senders using the old one are rejected after you save.', keepLabel: 'Keep the old secret', goLabel: 'Make a new secret' });
    if (isConfirmed) void automation.request('webhooks.secret', {}).then((secret) => set({ secret }));
  };
  return (
    <>
      <div className="fgroup wrise">
        <TextField label="Name" hint="How this sender appears in the list and the log." value={source.name} placeholder="TradingView strategy" onChange={(name) => set({ name })} />
        <SelectField label="Executes on account" hint="Orders from this source are placed here." value={source.accountId} options={[{ key: '', label: 'Choose an account' }, ...accounts.map((profile) => ({ key: profile.id, label: `${profile.label} (${profile.tradeMode})` }))]} onChange={(accountId) => set({ accountId })} />
        <SelectField label="Authentication" hint={source.auth === 'token' ? 'Bearer header, or "secret" in the JSON body for TradingView.' : 'Each request is signed and must be under 5 minutes old; replays are refused.'} value={source.auth} options={[{ key: 'token', label: 'Secret token' }, { key: 'hmac', label: 'HMAC signature' }]} onChange={(auth) => set({ auth })} />
        <FieldRow label="Secret" hint="Make a new one if it leaks.">
          <span className="fbox is-value is-mono" aria-label="Secret">{isRevealed ? source.secret : '•'.repeat(12)}</span>
          <button type="button" className="pill tap" onClick={() => setIsRevealed(!isRevealed)}>{isRevealed ? 'Hide' : 'Show'}</button>
          <button type="button" className="pill tap" onClick={() => copy(source.secret)}>Copy</button>
          <button type="button" className="pill tap" onClick={() => void renew()}>New</button>
        </FieldRow>
        <SelectField label="Position sizing" value={source.sizing.mode} options={sizingModes} hint={source.sizing.mode === 'signal' ? 'Uses volume, risk (%) or risk_money from each signal. Max lots still applies.' : 'Sizing fields in the signal are ignored; this source always sizes the same way.'} onChange={(mode) => set({ sizing: { ...source.sizing, mode } })} />
        {source.sizing.mode !== 'signal' && <NumberField label="Size" hint="Applied to every signal from this source." value={source.sizing.value} step={source.sizing.mode === 'lots' ? 0.01 : 0.1} suffix={riskModes.find((mode) => mode.key === source.sizing.mode)?.unit} onChange={(value) => set({ sizing: { ...source.sizing, value } })} />}
        <NumberField label="Max lots per signal" value={source.sizing.maxLots} step={0.1} hint="0 means only the symbol maximum." onChange={(maxLots) => set({ sizing: { ...source.sizing, maxLots } })} />
        <NumberField label="Rate limit" value={source.maxPerMinute} suffix="a min" hint="Extra signals in the same minute are rejected." onChange={(maxPerMinute) => set({ maxPerMinute: Math.round(maxPerMinute) })} />
        <FieldRow label="Default stop" hint="Used when a signal has no stop. 0 is none.">
          <input className="plain fbox is-number" type="number" aria-label="Default stop" min={0} value={source.defaultStop?.value ?? 0} onChange={(event) => { const value = Number(event.target.value); set({ defaultStop: value > 0 ? { unit: source.defaultStop?.unit ?? 'pips', value } : undefined }); }} />
          <select className="plain fbox is-select is-unit" aria-label="Default stop unit" value={source.defaultStop?.unit ?? 'pips'} onChange={(event) => set({ defaultStop: { unit: event.target.value as NonNullable<WebhookSource['defaultStop']>['unit'], value: source.defaultStop?.value ?? 0 } })}>
            {distanceUnits.filter((unit) => unit.key !== 'price').map((unit) => <option key={unit.key} value={unit.key}>{unit.label}</option>)}
          </select>
        </FieldRow>
        <TextField label="Allowed symbols" hint="Broker prefixes and suffixes are matched automatically. Empty allows every symbol." value={source.allowedSymbols.join(', ')} placeholder="All symbols" onChange={(value) => set({ allowedSymbols: value.split(',').map((item) => item.trim()).filter(Boolean) })} />
        <TextField label="Symbol suffix" value={source.symbolSuffix} placeholder=".m" hint="Optional. Set this only to force one, e.g. EURUSD becomes EURUSD.m." onChange={(symbolSuffix) => set({ symbolSuffix })} />
        <label className="frow is-stacked">
          <span className="frow-text">
            <span className="frow-label">Symbol map</span>
            <small className="frow-hint">Rename tickers the sender uses, one per line.</small>
          </span>
          <textarea className="plain fbox is-area is-mono" rows={3} placeholder={'XAUUSD=GOLD\nUS30=DJ30'} value={Object.entries(source.symbolMap).map(([from, to]) => `${from}=${to}`).join('\n')} onChange={(event) => set({ symbolMap: Object.fromEntries(event.target.value.split('\n').map((line) => line.split('=').map((part) => part.trim())).filter((parts) => parts.length === 2 && parts[0] && parts[1])) })} />
        </label>
        <div className="frow is-stacked" role="group" aria-label="Allowed actions">
          <span className="frow-text">
            <span className="frow-label">Allowed actions</span>
            <small className="frow-hint">A signal asking for anything else is rejected and logged.</small>
          </span>
          <div className="wchips">
            {signalActions.map((action) => {
              const isAllowed = !source.allowedActions.length || source.allowedActions.includes(action.key);
              return (
                <button key={action.key} type="button" className={`chip tap wchip${isAllowed ? ' is-on' : ''}`} aria-pressed={isAllowed} onClick={() => {
                  const current = source.allowedActions.length ? source.allowedActions : signalActions.map((item) => item.key);
                  const next = isAllowed ? current.filter((key) => key !== action.key) : [...current, action.key];
                  set({ allowedActions: next.length === signalActions.length ? [] : next });
                }}>{action.label}</button>
              );
            })}
          </div>
        </div>
        <Switch label="Enabled" hint="A disabled source answers every signal with a refusal." isOn={source.isEnabled} onChange={(isEnabled) => set({ isEnabled })} />
        <Switch label="Dry run" hint="Validate, size and log every signal without sending orders." isOn={source.isDryRun} onChange={(isDryRun) => set({ isDryRun })} />
        <Switch label="Require a stop loss" hint="Reject entries without sl, sl_points or sl_pips (unless a default stop is set)." isOn={source.isStopRequired} onChange={(isStopRequired) => set({ isStopRequired })} />
      </div>
      <div className="wsec-foot is-end">
        <button type="button" className="pill tap is-danger" onClick={onRemove}>Remove source</button>
      </div>
    </>
  );
}

interface SourceConnectProps {
  source: WebhookSource;
  baseUrl: string;
}

function SourceConnect({ source, baseUrl }: SourceConnectProps) {
  const [isRevealed, setIsRevealed] = useState(false);
  const secret = isRevealed ? source.secret : '<secret>';
  const hookUrl = `${baseUrl}/v1/hooks/${source.id}`;
  const tradingView = JSON.stringify({ secret: isRevealed ? source.secret : '<your secret>', id: '{{timenow}}-{{ticker}}', action: '{{strategy.order.action}}', symbol: '{{ticker}}', risk: 1, sl_pips: 20, tp_r: [1, 2], comment: '{{strategy.order.id}}' }, null, 2);
  const curl = source.auth === 'token'
    ? `curl -X POST '${baseUrl}/v1/signals?wait=1' \\\n  -H 'Authorization: Bearer ${secret}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"id":"order-1","action":"buy","symbol":"EURUSD","risk":1,"sl_pips":20,"tp_r":2}'`
    : `BODY='{"id":"order-1","action":"buy","symbol":"EURUSD","risk":1,"sl_pips":20,"tp_r":2}'\nTS=$(date +%s)\nSIG=sha256=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac '${secret}' -hex | sed 's/^.* //')\ncurl -X POST '${baseUrl}/v1/signals?wait=1' -H "X-OpenTerm-Source: ${source.id}" -H "X-OpenTerm-Timestamp: $TS" -H "X-OpenTerm-Signature: $SIG" -H 'Content-Type: application/json' -d "$BODY"`;
  return (
    <div className="fgroup is-padded wrise">
      <div className="wstep-row">
        <span className="wstep-detail">Examples show {isRevealed ? 'the real secret' : 'a placeholder for the secret'}.</span>
        <button type="button" className="pill tap" onClick={() => setIsRevealed(!isRevealed)}>{isRevealed ? 'Hide secret' : 'Show secret'}</button>
      </div>
      <CodeStep title="1. Paste the webhook address into your TradingView alert" detail="Alert, Notifications, Webhook URL. TradingView needs an address it can reach from the internet, so forward the port or use a tunnel." code={hookUrl} />
      <CodeStep title="2. Use this as the alert message" code={tradingView} />
      <CodeStep title={source.auth === 'token' ? 'Bots and scripts: curl with a bearer token' : 'Bots and scripts: a signed request (bash)'} detail="Bots can send the same JSON with the secret as a Bearer header, or sign the body with HMAC." code={curl} />
      <CodeStep title="Text form, for tools that cannot send JSON" code={`buy EURUSD risk=1 sl_pips=20 tp_r=1,2${source.auth === 'token' ? ` secret=${secret}` : ''}`} />
      <div className="wstep-detail">Entries carry only the comment the signal sends, like trades placed by hand. OpenTerm remembers which tickets this source opened; close, modify and cancel only touch those, unless a signal sends "scope": "symbol".</div>
      <details className="wfields">
        <summary>Signal fields</summary>
        <dl>
          {signalFields.map((field) => (
            <div key={field.name}>
              <dt className="wcode-inline">{field.name}</dt>
              <dd>{field.detail}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}

interface SourceTestProps {
  source: WebhookSource;
}

function SourceTest({ source }: SourceTestProps) {
  const [testBody, setTestBody] = useState('{"action":"buy","symbol":"EURUSD","risk":1,"sl_pips":20,"tp_r":[1,2]}');
  const [testError, setTestError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<SignalRecord | null>(null);
  return (
    <div className="fgroup is-padded wrise">
      <div className="wstep-detail">Sends a signal through every check (parsing, mapping, sizing, guards) as a dry run. Nothing is sent to the broker. Save the source first.</div>
      <textarea className="plain fbox is-area is-mono" rows={4} aria-label="Test signal" value={testBody} onChange={(event) => setTestBody(event.target.value)} />
      <div className="wstep-row is-end">
        <button type="button" className="pill is-primary tap" onClick={() => { setTestError(null); automation.request('webhooks.test', { sourceId: source.id, body: testBody }).then(setTestResult).catch((error: Error) => setTestError(error.message)); }}>Send test signal</button>
      </div>
      {testError && <Callout tone="bad" title="The test did not run.">{testError}</Callout>}
      {testResult && <Callout tone={testResult.status === 'rejected' || testResult.status === 'failed' ? 'bad' : 'good'} title={statusLabel(testResult.status)}>{testResult.message}</Callout>}
    </div>
  );
}

interface NotificationsEditorProps {
  targets: NotificationTarget[];
}

function NotificationsEditor({ targets: initial }: NotificationsEditorProps) {
  const [targets, setTargets] = useState(initial);
  const [message, setMessage] = useState<{ text: string; isBad: boolean } | null>(null);
  useEffect(() => setTargets(initial), [initial]);
  const update = (id: string, patch: Partial<NotificationTarget>) => setTargets(targets.map((target) => target.id === id ? { ...target, ...patch } : target));
  return (
    <div className="wstack wrise">
      <p className="wsec-lead">Signal results, copier failures, guard trips and trade-manager actions from every source go to these channels.</p>
      {message && <Callout tone={message.isBad ? 'bad' : 'good'} title={message.isBad ? 'Not sent.' : 'Done.'}>{message.text}</Callout>}
      {!targets.length && <div className="fgroup"><EmptyState title="No notification channels" detail="Add Discord, Slack, Telegram or any HTTPS address." /></div>}
      {targets.map((target) => (
        <div className="fgroup" key={target.id}>
          <Switch label={target.name || 'Channel'} hint={notificationKinds.find((kind) => kind.key === target.kind)?.label} isOn={target.isEnabled} onChange={(isEnabled) => update(target.id, { isEnabled })} />
          <TextField label="Name" value={target.name} onChange={(name) => update(target.id, { name })} />
          <SelectField label="Kind" value={target.kind} options={notificationKinds} onChange={(kind) => update(target.id, { kind })} />
          <TextField label={target.kind === 'telegram' ? 'Bot token' : 'Webhook URL'} value={target.url} isSecret={target.kind === 'telegram'} isMonospace placeholder={target.kind === 'telegram' ? '123456:ABC…' : 'https://'} onChange={(url) => update(target.id, { url: url.trim() })} />
          {target.kind === 'telegram' && <TextField label="Chat id" value={target.chatId} placeholder="-1001234567890" onChange={(chatId) => update(target.id, { chatId: chatId.trim() })} />}
          <div className="frow is-stacked" role="group" aria-label="Events">
            <span className="frow-text"><span className="frow-label">Events</span></span>
            <div className="wchips">
              {notificationEvents.map((event) => (
                <button key={event.key} type="button" className={`chip tap wchip${target.events.includes(event.key) ? ' is-on' : ''}`} aria-pressed={target.events.includes(event.key)} onClick={() => update(target.id, { events: target.events.includes(event.key) ? target.events.filter((item) => item !== event.key) : [...target.events, event.key] })}>{event.label}</button>
              ))}
            </div>
          </div>
          <div className="frow wrow-actions">
            <button type="button" className="pill tap" onClick={() => automation.request('notifications.test', target).then((isSent) => setMessage({ text: isSent ? `Test sent to ${target.name}` : `${target.name} did not accept the test`, isBad: !isSent })).catch((error: Error) => setMessage({ text: error.message, isBad: true }))}>Send test</button>
            <span className="wgrow" />
            <button type="button" className="pill tap is-danger" onClick={() => setTargets(targets.filter((item) => item.id !== target.id))}>Remove</button>
          </div>
        </div>
      ))}
      <div className="wsec-foot is-end">
        <button type="button" className="pill tap" onClick={() => setTargets([...targets, { id: crypto.randomUUID(), kind: 'discord', url: '', name: 'Discord', chatId: '', events: ['signal', 'copier', 'guard'], isEnabled: true }])}>Add channel</button>
        <button type="button" className="pill is-primary tap" onClick={() => automation.request('notifications.save', targets).then(() => setMessage({ text: 'Notification channels saved.', isBad: false })).catch((error: Error) => setMessage({ text: error.message, isBad: true }))}>Save channels</button>
      </div>
    </div>
  );
}

interface EndpointProps {
  url: string;
  draft: WebhookSettings;
  onChange: (draft: WebhookSettings) => void;
}

function Endpoint({ url, draft, onChange }: EndpointProps) {
  const [isEditing, setIsEditing] = useState(false);
  return (
    <div className="wcard is-wide">
      <div className="wcard-cap">Webhook address</div>
      <div className="wendpoint">
        <span className="wendpoint-url">{url}</span>
        <CopyButton text={url} isTall />
      </div>
      <div className="wendpoint-meta">
        <span>Listening on <b>{draft.host === '127.0.0.1' ? 'this computer only' : 'all network interfaces'}</b></span>
        <span>Port <b>{draft.port}</b></span>
        <button type="button" className="plain tap wlink" aria-expanded={isEditing} onClick={() => setIsEditing(!isEditing)}>{isEditing ? 'Done' : 'Change'}</button>
      </div>
      {isEditing && (
        <div className="wendpoint-edit wrise">
          <label>
            <span>Listen on</span>
            <select className="plain fbox is-select is-host" value={draft.host} onChange={(event) => onChange({ ...draft, host: event.target.value })}>
              <option value="127.0.0.1">This computer only (127.0.0.1)</option>
              <option value="0.0.0.0">All network interfaces (0.0.0.0)</option>
            </select>
          </label>
          <label>
            <span>Port</span>
            <input className="plain fbox is-number" type="number" min={1024} max={65535} value={draft.port} onChange={(event) => onChange({ ...draft, port: Math.round(Number(event.target.value)) })} />
          </label>
        </div>
      )}
    </div>
  );
}

export function SignalsPage() {
  const view = useStore(automationStore, (state) => state.webhooks);
  const links = useStore(automationStore, (state) => state.copier.links);
  const accounts = useStore(session, (state) => state.accounts);
  const [tab, setTab] = useState<SourceView>('settings');
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<WebhookSettings | null>(view?.settings ?? null);
  const [filter, setFilter] = useState<'all' | 'problems'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => { if (!draft && view) setDraft(structuredClone(view.settings)); }, [view, draft]);
  useEffect(() => { if (!view) void refreshAutomation(); }, [view]);

  if (!view || !draft) return <WorkPage><PageTitle title="Signals" detail="Loading signal settings." /></WorkPage>;
  const isDirty = JSON.stringify(view.settings) !== JSON.stringify(draft);
  const save = async (next = draft) => {
    setError(null);
    try {
      await automation.request('webhooks.save', next);
      await refreshAutomation();
      setDraft(structuredClone(next));
    } catch (reason) { setError((reason as Error).message); }
  };
  const addSource = async () => {
    const secret = await automation.request('webhooks.secret', {});
    const id = `src-${crypto.randomUUID().slice(0, 8)}`;
    setDraft({ ...draft, sources: [...draft.sources, {
      id, name: 'New source', auth: 'token', secret, accountId: accounts.find((profile) => profile.isActive)?.id ?? accounts[0]?.id ?? '',
      sizing: { mode: 'percentBalance', value: 0.5, maxLots: 1 }, symbolMap: {}, symbolSuffix: '', allowedSymbols: [], allowedActions: [],
      maxPerMinute: 30, createdAt: Date.now(), isEnabled: true, isDryRun: true, isStopRequired: true,
    }] });
    setSelectedId(id);
    setTab('settings');
  };
  const source = draft.sources.find((item) => item.id === selectedId) ?? draft.sources[0];
  const sourceLinks = links.filter((link) => draft.sources.some((item) => item.isEnabled && item.accountId === link.accountId));
  const records = view.records.filter((record) => filter === 'all' || ['rejected', 'failed'].includes(record.status));
  const today = view.records.filter((record) => isToday(record.time));
  const executed = today.filter((record) => record.status === 'executed').length;
  const rejected = today.filter((record) => record.status === 'rejected').length;
  const failed = today.filter((record) => record.status === 'failed').length;
  const isExposed = draft.host !== '127.0.0.1' && draft.host !== '::1' && draft.host !== 'localhost';
  const isLive = view.status.isRunning && !draft.isPaused;
  const sourceName = (id: string) => draft.sources.find((item) => item.id === id)?.name ?? id;
  const accountName = (id: string) => accounts.find((profile) => profile.id === id)?.label ?? 'no account yet';

  const serverState = view.status.error
    ? <span className="whead-state-text is-bad"><Dot tone="bad" />The server did not start: {view.status.error}</span>
    : isLive ? <><Dot tone="good" />Listening on port {draft.port}</>
      : view.status.isRunning ? <span className="whead-state-text is-warn"><Dot tone="warn" />Paused: signals are logged, not executed</span>
        : <><Dot tone="neutral" />Server is off</>;

  const list = (
    <>
      <ListHead title="Sources" action={<ListAdd label="Add source" onClick={() => void addSource()} />} />
      {draft.sources.map((item) => (
        <ListRow
          key={item.id}
          title={item.name || 'Signal source'}
          detail={`Executes on ${accountName(item.accountId)}${item.isDryRun ? ' · dry run' : ''}${item.isEnabled ? '' : ' · off'}`}
          trailing={<span className="wlist-count">{today.filter((record) => record.sourceId === item.id).length} today</span>}
          isSelected={item.id === source?.id}
          onClick={() => setSelectedId(item.id)}
        />
      ))}
      {!draft.sources.length && <p className="wlist-note">No sources yet.</p>}
      {sourceLinks.length > 0 && (
        <>
          <ListHead title="Connections" />
          {sourceLinks.map((link) => <UnlockRow key={link.accountId} accountId={link.accountId} state={link.state} error={link.error} />)}
        </>
      )}
    </>
  );

  return (
    <WorkPage list={list} listLabel="Signal sources">
      <PageTitle state={serverState} title="Signals" detail="TradingView alerts, bots and scripts send trades over HTTP. They execute while OpenTerm is running.">
        <div className="whead-actions">
          {isDirty && <button type="button" className="pill is-primary tap" onClick={() => void save()}>Save changes</button>}
          <button type="button" className={`pill tap ${draft.isPaused ? 'is-up-text' : 'is-down-text'}`} onClick={() => void save({ ...draft, isPaused: !draft.isPaused })}>{draft.isPaused ? 'Resume signals' : 'Pause all signals'}</button>
          <BigSwitch label="Run the signal server" size="large" isOn={draft.isEnabled} onChange={(isEnabled) => setDraft({ ...draft, isEnabled })} />
        </div>
      </PageTitle>

      {error && <Callout tone="bad" title="Not saved.">{error}</Callout>}

      <section className="wcards" aria-label="Endpoint">
        <Endpoint url={view.status.url} draft={draft} onChange={setDraft} />
        <div className="wcard is-narrow">
          <div className="wcard-cap">Today</div>
          <div className="wcard-figure">{today.length}</div>
          <div className="wcard-sub">signals received</div>
        </div>
        <div className="wcard is-narrow">
          <div className="wcard-cap">Executed</div>
          <div className="wcard-figure">{executed}</div>
          <div className="wcard-sub">{rejected} rejected, {failed} failed</div>
        </div>
      </section>

      {isExposed && <Callout tone="warn" title="Reachable from your network over plain HTTP.">For TradingView or other internet senders, keep 127.0.0.1 and publish it through an HTTPS tunnel (Cloudflare Tunnel, ngrok, Tailscale Funnel) or a TLS reverse proxy.</Callout>}
      {!view.canEncrypt && <Callout tone="warn" title="No secure keychain on this system.">Secrets are stored in a private file (mode 600) rather than encrypted.</Callout>}

      {source ? (
        <section className="wsec" aria-label={source.name || 'Signal source'}>
          <SectionHead title={source.name || 'Signal source'} detail={`Signals execute on ${accountName(source.accountId)}${source.isDryRun ? ' as dry runs' : ''}.`}>
            <div className="wsec-segs is-four">
              <Segments label="Source section" value={tab} height={32} options={sourceViews} onChange={setTab} />
            </div>
          </SectionHead>
          {tab === 'settings' && <SourceSettings key={source.id} source={source} onChange={(next) => setDraft({ ...draft, sources: draft.sources.map((item) => item.id === next.id ? next : item) })} onRemove={() => { setDraft({ ...draft, sources: draft.sources.filter((item) => item.id !== source.id) }); setSelectedId(null); }} />}
          {tab === 'connect' && <SourceConnect key={source.id} source={source} baseUrl={view.status.url} />}
          {tab === 'test' && <SourceTest key={source.id} source={source} />}
          {tab === 'notify' && <NotificationsEditor targets={view.notifications} />}
        </section>
      ) : (
        <>
          <div className="fgroup">
            <EmptyState title="No signal sources" detail="A source is one sender (a TradingView strategy, a bot) with its own secret, account, sizing rules and limits. New sources start in dry-run mode." action={<button type="button" className="pill is-primary tap" onClick={() => void addSource()}>Add a source</button>} />
          </div>
          <section className="wsec" aria-label="Notifications">
            <SectionHead title="Notifications" />
            <NotificationsEditor targets={view.notifications} />
          </section>
        </>
      )}

      <section className="wsec" aria-label="Recent signals">
        <SectionHead title="Recent signals" aside="From every source">
          <div className="wsec-segs is-two">
            <Segments label="Log filter" value={filter} height={32} options={[{ key: 'all', label: 'All' }, { key: 'problems', label: 'Problems' }]} onChange={setFilter} />
          </div>
        </SectionHead>
        {records.length ? (
          <ol className="fgroup wevents">
            {records.map((record) => (
              <EventRow
                key={record.id}
                time={shortTime(record.time)}
                timeTitle={formatTime(record.time)}
                tone={recordTone(record.status)}
                title={`${record.action.charAt(0).toUpperCase()}${record.action.slice(1)} ${record.symbol}`.trim()}
                detail={`from ${sourceName(record.sourceId)}: ${record.message}${record.latencyMs !== undefined ? ` · ${record.latencyMs} ms` : ''}`}
                state={statusLabel(record.status)}
                stateTone={recordTone(record.status) === 'good' ? 'neutral' : recordTone(record.status)}
                isOpen={expanded === record.id}
                onOpen={() => setExpanded(expanded === record.id ? null : record.id)}
              >
                {expanded === record.id && <pre className="wcode is-payload">{JSON.stringify({ payload: record.payload, results: record.results, from: record.remote }, null, 2)}</pre>}
              </EventRow>
            ))}
          </ol>
        ) : <div className="fgroup"><EmptyState title={filter === 'all' ? 'No signals received yet' : 'No problems'} detail={filter === 'all' ? 'Every signal is logged here with what it did.' : 'Rejected and failed signals appear here.'} /></div>}
      </section>
    </WorkPage>
  );
}
