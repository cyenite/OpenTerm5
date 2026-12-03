import { useEffect, useMemo, useState } from 'react';
import type { CopierConfig, CopierStatus, FollowerConfig, TradingWindow } from '../../../shared/automation';
import { copierRiskTypes, defaultEquityProtection, guardActions } from '../../../shared/automation';
import { isListedSymbol, matchSymbol } from '../../../shared/symbol-match';
import { lossBases, resetZones } from '../../../shared/trading-day';
import { accountLabel, automation, automationStore } from '../../lib/automation';
import { confirmAction } from '../../lib/confirm';
import { openMenuAt } from '../../lib/context-menu';
import { formatTime } from '../../lib/format';
import { session } from '../../lib/session';
import { useStore } from '../../lib/store';
import type { Tone } from '../ui/Controls';
import { Callout, EmptyState, FieldRow, NumberField, SelectField, Switch, TextField, statusLabel, toneOf } from '../ui/Controls';
import { Glyph } from '../ui/Glyph';
import { Segments } from '../ui/Segments';
import { UnlockRow } from '../ui/UnlockRow';
import { Dot, DotWord, EventRow, ListAdd, ListHead, ListRow, PageTitle, SectionHead, Stat, WorkPage, shortTime } from './WorkPage';

const statusOptions = [
  { key: 'enabled', label: 'Enabled', tone: 'good', hint: 'Copying every new master trade and every change to copied trades.' },
  { key: 'monitorExisting', label: 'Monitor existing', tone: 'warn', hint: 'New master trades are ignored. Open copies still follow the master and close with it.' },
  { key: 'disabled', label: 'Disabled', tone: 'neutral', hint: 'Nothing is copied or managed. Copies already open stay as they are.' },
] as const satisfies readonly { key: CopierStatus; label: string; tone: Tone; hint: string }[];

const followerTabs = [
  { key: 'risk', label: 'Risk' },
  { key: 'stops', label: 'Stops' },
  { key: 'filters', label: 'Filters' },
  { key: 'symbols', label: 'Symbols' },
  { key: 'schedule', label: 'Hours' },
  { key: 'protection', label: 'Protection' },
] as const;

type FollowerTab = (typeof followerTabs)[number]['key'];

const filterModes = [
  { key: 'off', label: 'Off' },
  { key: 'copy', label: 'Copy only' },
  { key: 'ignore', label: 'Ignore' },
] as const;

const tradeModes = { demo: 'Demo', contest: 'Contest', real: 'Real' } as const;

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const newId = () => crypto.randomUUID();

function newFollower(accountId: string): FollowerConfig {
  return {
    id: newId(), accountId, status: 'enabled', riskType: 'lotMultiplier', comment: 'copy', customComment: '', side: 'all',
    symbolMap: {}, magicFilter: { mode: 'off', values: [] }, commentFilter: { mode: 'off', values: [] }, symbolFilter: { mode: 'off', values: [] },
    tradingHours: [], delay: { minMs: 0, maxMs: 0 }, lotFilter: { min: 0, max: 0 }, equityProtection: defaultEquityProtection,
    stopMode: 'price', riskValue: 100, lotRefiner: 0, fixedStopPips: 0, fixedTargetPips: 0, stopRefinePips: 0, targetRefinePips: 0, fixedMasterBalance: 0,
    maxOpenTrades: 0, isReversed: false, isStopCopied: true, isTargetCopied: true, isPendingCopied: false, isExpiryCopied: true, isStrictClose: false,
    isExistingCopied: false, isMinimumForced: false, isMaximumForced: false, isContractAligned: true, isSuffixAutoMapped: true,
  };
}

const parseList = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);

const riskText = (follower: FollowerConfig) => `${copierRiskTypes.find((type) => type.key === follower.riskType)?.label} · ${follower.riskValue}${follower.riskType === 'fixedLot' ? ' lots' : '%'}`;

const copyTone = (status: string): Tone => (status === 'open' ? 'good' : toneOf(status));

interface SymbolMapEditorProps {
  follower: FollowerConfig;
  onChange: (follower: FollowerConfig) => void;
}

function SymbolMapEditor({ follower, onChange }: SymbolMapEditorProps) {
  const [to, setTo] = useState('');
  const [from, setFrom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [symbols, setSymbols] = useState<string[]>([]);
  useEffect(() => {
    automation.request('copier.symbols', { accountId: follower.accountId }).then(setSymbols).catch((reason: Error) => setError(reason.message));
  }, [follower.accountId]);
  const entries = Object.entries(follower.symbolMap);
  return (
    <>
      <Switch label="Auto-map broker prefixes and suffixes" hint="EURUSD on the master finds EURUSD.m, EURUSDpro, mEURUSD or #EURUSD on the follower, and GOLD finds XAUUSD. Explicit mappings below win; one written plainly (DE40) covers every decoration of it on the master." isOn={follower.isSuffixAutoMapped} onChange={(isSuffixAutoMapped) => onChange({ ...follower, isSuffixAutoMapped })} />
      <FieldRow label="Add a mapping" hint="A master symbol and the follower symbol it should trade." isWide>
        <div className="wmap-add">
          <input className="plain fbox is-text" aria-label="Master symbol" placeholder="Master (DE40)" value={from} onChange={(event) => setFrom(event.target.value.trim())} />
          <Glyph name="chevronRight" size={13} />
          <input className="plain fbox is-text" aria-label="Follower symbol" list="follower-symbols" placeholder="Follower (GER40)" value={to} onChange={(event) => setTo(event.target.value.trim())} />
          <datalist id="follower-symbols">{symbols.map((name) => <option key={name} value={name} />)}</datalist>
          <button type="button" className="pill tap" disabled={!from || !to} onClick={() => { onChange({ ...follower, symbolMap: { ...follower.symbolMap, [from]: to } }); setFrom(''); setTo(''); }}>Add</button>
        </div>
      </FieldRow>
      {to && symbols.length > 0 && !symbols.includes(to) && <p className="wnote is-bad">The follower broker has no symbol named {to}.</p>}
      {from && !to && symbols.length > 0 && <MappingPreview master={from} follower={follower} symbols={symbols} />}
      {error && <p className="wnote is-bad">Follower symbols unavailable: {error}</p>}
      {entries.length ? entries.map(([master, target]) => (
        <div className="frow" key={master}>
          <span className="frow-text"><span className="frow-label">{master} <span className="wmap-arrow">to</span> {target}</span></span>
          <button type="button" className="row tap wlist-add" aria-label={`Remove the mapping for ${master}`} title="Remove" onClick={() => { const { [master]: _removed, ...rest } = follower.symbolMap; onChange({ ...follower, symbolMap: rest }); }}><Glyph name="close" size={12} /></button>
        </div>
      )) : <p className="wnote">No explicit mappings. Matching names copy automatically.</p>}
    </>
  );
}

interface MappingPreviewProps {
  master: string;
  follower: FollowerConfig;
  symbols: string[];
}

function MappingPreview({ master, follower, symbols }: MappingPreviewProps) {
  const isMapped = Object.keys(follower.symbolMap).some((entry) => isListedSymbol(entry, master));
  const automatic = symbols.includes(master) ? master : follower.isSuffixAutoMapped ? matchSymbol(master, symbols) : null;
  if (isMapped) return <p className="wnote">An existing mapping already covers {master}.</p>;
  return <p className={`wnote${automatic ? '' : ' is-warn'}`}>{automatic ? `Without a mapping, ${master} copies as ${automatic}.` : `Without a mapping, ${master} is not copied: the follower has no matching symbol.`}</p>;
}

interface HoursEditorProps {
  windows: TradingWindow[];
  onChange: (windows: TradingWindow[]) => void;
}

function HoursEditor({ windows, onChange }: HoursEditorProps) {
  const put = (index: number, patch: Partial<TradingWindow>) => onChange(windows.map((item, position) => position === index ? { ...item, ...patch } : item));
  return (
    <>
      <p className="wnote is-first">New trades are copied only inside these local-time windows. Existing copies keep being managed and closed outside them. No windows means always on.</p>
      {windows.map((window, index) => (
        <div className="frow" key={index}>
          <div className="whours">
            <select className="plain fbox is-select is-day" aria-label="Day" value={window.day} onChange={(event) => put(index, { day: Number(event.target.value) })}>
              {weekdays.map((day, value) => <option key={day} value={value}>{day}</option>)}
            </select>
            <input className="plain fbox is-time" aria-label="Start" type="time" value={window.start} onChange={(event) => put(index, { start: event.target.value })} />
            <span>to</span>
            <input className="plain fbox is-time" aria-label="End" type="time" value={window.end} onChange={(event) => put(index, { end: event.target.value })} />
          </div>
          <button type="button" className="row tap wlist-add" aria-label="Remove this window" title="Remove" onClick={() => onChange(windows.filter((_, position) => position !== index))}><Glyph name="close" size={12} /></button>
        </div>
      ))}
      <div className="frow wrow-actions">
        <button type="button" className="pill tap" onClick={() => onChange([...windows, { day: 1, start: '08:00', end: '17:00' }])}>Add window</button>
        <button type="button" className="pill tap" onClick={() => onChange([1, 2, 3, 4, 5].map((day) => ({ day, start: '08:00', end: '17:00' })))}>Weekdays 08-17</button>
      </div>
    </>
  );
}

interface FilterFieldProps {
  label: string;
  hint: string;
  mode: FollowerConfig['magicFilter']['mode'];
  list: string;
  placeholder: string;
  onMode: (mode: FollowerConfig['magicFilter']['mode']) => void;
  onList: (value: string) => void;
}

function FilterField({ label, hint, mode, list, placeholder, onMode, onList }: FilterFieldProps) {
  return (
    <FieldRow label={label} hint={hint}>
      <div className="wfilter">
        <select className="plain fbox is-select is-mode" aria-label={`${label} filter`} value={mode} onChange={(event) => onMode(event.target.value as typeof mode)}>
          {filterModes.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
        </select>
        <input className="plain fbox is-text is-list" aria-label={`${label} list`} placeholder={placeholder} value={list} disabled={mode === 'off'} onChange={(event) => onList(event.target.value)} />
      </div>
    </FieldRow>
  );
}

interface FollowerEditorProps {
  tab: FollowerTab;
  follower: FollowerConfig;
  onChange: (follower: FollowerConfig) => void;
}

function FollowerEditor({ tab, follower, onChange }: FollowerEditorProps) {
  const set = (patch: Partial<FollowerConfig>) => onChange({ ...follower, ...patch });
  const riskType = copierRiskTypes.find((type) => type.key === follower.riskType)!;
  const isPercent = follower.riskType !== 'fixedLot';
  const guard = follower.equityProtection;
  const setGuard = (patch: Partial<FollowerConfig['equityProtection']>) => set({ equityProtection: { ...guard, ...patch } });
  return (
    <div className="fgroup wrise" key={tab}>
      {tab === 'risk' && (
        <>
          <SelectField label="Risk type" value={follower.riskType} hint={riskType.hint} options={copierRiskTypes} onChange={(value) => set({ riskType: value })} />
          <NumberField label={follower.riskType === 'fixedRisk' ? 'Risk per trade' : isPercent ? 'Risk setting' : 'Lots'} value={follower.riskValue} step={isPercent ? 1 : 0.01} suffix={isPercent ? '%' : 'lots'} hint={follower.riskType === 'fixedRisk' ? 'Share of follower balance lost if the stop is hit.' : isPercent ? '100% is a 1:1 copy.' : 'Every copy opens this many lots.'} onChange={(riskValue) => set({ riskValue })} />
          {follower.riskType === 'fixedBalance' && <NumberField label="Fixed master balance" value={follower.fixedMasterBalance} step={1000} hint="The master balance copies are scaled against." onChange={(fixedMasterBalance) => set({ fixedMasterBalance })} />}
          <NumberField label="Lot refiner" value={follower.lotRefiner} step={0.01} min={-100} suffix="lots" hint="Added to every calculated volume; can be negative." onChange={(lotRefiner) => set({ lotRefiner })} />
          <NumberField label="Max open copies" value={follower.maxOpenTrades} hint="0 means no limit." onChange={(maxOpenTrades) => set({ maxOpenTrades })} />
          <Switch label="Force minimum lot" hint="Trade the symbol minimum instead of skipping a too-small copy." isOn={follower.isMinimumForced} onChange={(isMinimumForced) => set({ isMinimumForced })} />
          <Switch label="Force maximum lot" hint="Cap at the symbol maximum instead of failing." isOn={follower.isMaximumForced} onChange={(isMaximumForced) => set({ isMaximumForced })} />
          <Switch label="Contract alignment" hint="Adjust for different contract sizes per lot between brokers." isOn={follower.isContractAligned} onChange={(isContractAligned) => set({ isContractAligned })} />
          <Switch label="Reverse trades" hint="Buys become sells. Master stops are not copied when reversed." isOn={follower.isReversed} onChange={(isReversed) => set({ isReversed })} />
        </>
      )}
      {tab === 'stops' && (
        <>
          <Switch label="Copy stop loss" hint="Mirror the master stop and move it when the master moves it." isOn={follower.isStopCopied} onChange={(isStopCopied) => set({ isStopCopied })} />
          <Switch label="Copy take profit" hint="Mirror the master target." isOn={follower.isTargetCopied} onChange={(isTargetCopied) => set({ isTargetCopied })} />
          <SelectField label="Stop placement" value={follower.stopMode} hint="Distance keeps the master's pip distance from the follower's own fill, which survives price differences between brokers." options={[{ key: 'price', label: 'Same price' }, { key: 'distance', label: 'Same distance' }]} onChange={(stopMode) => set({ stopMode })} />
          <NumberField label="Fixed stop loss" value={follower.fixedStopPips} suffix="pips" hint="Applied to every copy; 0 is off." onChange={(fixedStopPips) => set({ fixedStopPips })} />
          <NumberField label="Fixed take profit" value={follower.fixedTargetPips} suffix="pips" hint="Applied to every copy; 0 is off." onChange={(fixedTargetPips) => set({ fixedTargetPips })} />
          <NumberField label="Stop refinement" value={follower.stopRefinePips} min={-1000} suffix="pips" hint="Moves the copied stop further away (negative brings it closer)." onChange={(stopRefinePips) => set({ stopRefinePips })} />
          <NumberField label="Target refinement" value={follower.targetRefinePips} min={-1000} suffix="pips" hint="Moves the copied target further away (negative brings it closer)." onChange={(targetRefinePips) => set({ targetRefinePips })} />
          <Switch label="Copy expiry time" hint="Pending copies expire when the master order does." isOn={follower.isExpiryCopied} onChange={(isExpiryCopied) => set({ isExpiryCopied })} />
          <Switch label="Strict close" hint="Ignore master closes: copies only close at their own stops. Requires stops." isOn={follower.isStrictClose} onChange={(isStrictClose) => set({ isStrictClose })} />
          <SelectField label="Trade comment" value={follower.comment} hint="What the copy carries as its comment on the follower." options={[{ key: 'copy', label: 'Master comment' }, { key: 'none', label: 'No comment' }, { key: 'custom', label: 'Custom' }]} onChange={(comment) => set({ comment })} />
          {follower.comment === 'custom' && <TextField label="Custom comment" hint="Up to 31 characters." value={follower.customComment} onChange={(customComment) => set({ customComment: customComment.slice(0, 31) })} />}
          <NumberField label="Delay from" value={follower.delay.minMs} step={50} suffix="ms" hint="A random delay in this range is added to every action." onChange={(minMs) => set({ delay: { ...follower.delay, minMs } })} />
          <NumberField label="Delay to" value={follower.delay.maxMs} step={50} suffix="ms" hint="Leave both at 0 to copy at once." onChange={(maxMs) => set({ delay: { ...follower.delay, maxMs } })} />
        </>
      )}
      {tab === 'filters' && (
        <>
          <Switch label="Copy existing trades" hint="Also copy positions already open on the master when this follower starts." isOn={follower.isExistingCopied} onChange={(isExistingCopied) => set({ isExistingCopied })} />
          <Switch label="Copy pending orders" hint="Limits and stops are placed on the follower too. Otherwise a filled master order is copied at market." isOn={follower.isPendingCopied} onChange={(isPendingCopied) => set({ isPendingCopied })} />
          <SelectField label="Trade side" value={follower.side} hint="Which master trades this follower copies." options={[{ key: 'all', label: 'Buy and sell' }, { key: 'buy', label: 'Buys only' }, { key: 'sell', label: 'Sells only' }]} onChange={(side) => set({ side })} />
          <NumberField label="Minimum master volume" value={follower.lotFilter.min} step={0.01} suffix="lots" hint="Smaller master trades are skipped. 0 means no lower bound." onChange={(min) => set({ lotFilter: { ...follower.lotFilter, min } })} />
          <NumberField label="Maximum master volume" value={follower.lotFilter.max} step={0.01} suffix="lots" hint="Larger master trades are skipped. 0 means no upper bound." onChange={(max) => set({ lotFilter: { ...follower.lotFilter, max } })} />
          <FilterField label="Magic numbers" hint="Copy only, or ignore, trades with these magic numbers." mode={follower.magicFilter.mode} list={follower.magicFilter.values.join(', ')} placeholder="10, 20" onMode={(mode) => set({ magicFilter: { ...follower.magicFilter, mode } })} onList={(value) => set({ magicFilter: { ...follower.magicFilter, values: parseList(value).map(Number).filter(Number.isInteger) } })} />
          <FilterField label="Comments" hint="Copy only, or ignore, trades whose comment matches." mode={follower.commentFilter.mode} list={follower.commentFilter.values.join(', ')} placeholder="robot 1, robot 2" onMode={(mode) => set({ commentFilter: { ...follower.commentFilter, mode } })} onList={(value) => set({ commentFilter: { ...follower.commentFilter, values: parseList(value) } })} />
          <FilterField label="Symbols" hint="Copy only, or ignore, these master symbols." mode={follower.symbolFilter.mode} list={follower.symbolFilter.values.join(', ')} placeholder="EURUSD, XAUUSD" onMode={(mode) => set({ symbolFilter: { ...follower.symbolFilter, mode } })} onList={(value) => set({ symbolFilter: { ...follower.symbolFilter, values: parseList(value) } })} />
        </>
      )}
      {tab === 'symbols' && <SymbolMapEditor follower={follower} onChange={onChange} />}
      {tab === 'schedule' && <HoursEditor windows={follower.tradingHours} onChange={(tradingHours) => set({ tradingHours })} />}
      {tab === 'protection' && (
        <>
          <NumberField label="Minimum equity" value={guard.minEquity} step={100} hint="Stop copying when follower equity falls below this. 0 is off." onChange={(minEquity) => setGuard({ minEquity })} />
          <NumberField label="Daily loss limit" value={guard.maxDailyLossPercent} step={0.5} suffix="%" hint="Of the day's starting value, measured as set below. 0 is off." onChange={(maxDailyLossPercent) => setGuard({ maxDailyLossPercent })} />
          <SelectField label="When a limit is hit" value={guard.action} hint="Blocking keeps open copies; closing ends them too." options={guardActions} onChange={(action) => setGuard({ action })} />
          <SelectField label="Day resets on" value={guard.resetZone} options={resetZones} hint="Use the clock your firm's rules name." onChange={(resetZone) => setGuard({ resetZone })} />
          <NumberField label="Day starts at" value={guard.resetHour} min={0} max={23} suffix=":00" hint="The hour the daily loss starts again." onChange={(resetHour) => setGuard({ resetHour: Math.min(23, Math.max(0, Math.round(resetHour))) })} />
          <SelectField label="Daily loss measured from" value={guard.lossBasis} options={lossBases} hint={lossBases.find((item) => item.key === guard.lossBasis)?.hint} onChange={(lossBasis) => setGuard({ lossBasis })} />
        </>
      )}
    </div>
  );
}

interface CopierEditorProps {
  draft: CopierConfig;
  isSaved: boolean;
  onChange: (config: CopierConfig) => void;
  onSaved: (config: CopierConfig) => void;
  onDeleted: () => void;
}

function CopierEditor({ draft, isSaved, onChange, onSaved, onDeleted }: CopierEditorProps) {
  const view = useStore(automationStore, (state) => state.copier);
  const accounts = useStore(session, (state) => state.accounts);
  const [tab, setTab] = useState<FollowerTab>('risk');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(draft.followers[0]?.id ?? null);
  const stored = view.configs.find((config) => config.id === draft.id);
  const isDirty = !stored || JSON.stringify(stored) !== JSON.stringify(draft);
  const status = statusOptions.find((option) => option.key === draft.status)!;
  const follower = draft.followers.find((item) => item.id === selected);
  const linkState = (accountId: string) => view.links.find((link) => link.accountId === accountId)?.state ?? 'idle';
  const openCopies = (followerId: string) => view.mappings.filter((mapping) => mapping.copierId === draft.id && mapping.followerId === followerId && mapping.status === 'open').length;
  const lastCopy = (followerId: string) => view.logs.filter((entry) => entry.copierId === draft.id && entry.followerId === followerId && entry.status === 'ok').reduce((latest, entry) => Math.max(latest, entry.time), 0);
  const candidates = accounts.filter((profile) => profile.id !== draft.masterId && !draft.followers.some((item) => item.accountId === profile.id));
  const nameOf = (id: string) => accounts.find((profile) => profile.id === id)?.label ?? accountLabel(id);
  const master = accounts.find((profile) => profile.id === draft.masterId);
  const tripped = view.protections.filter((item) => item.trippedAt && draft.followers.some((entry) => entry.id === item.followerId));
  const setFollower = (next: FollowerConfig) => onChange({ ...draft, followers: draft.followers.map((item) => item.id === next.id ? next : item) });

  const save = async () => {
    setIsBusy(true);
    setError(null);
    try { onSaved(await automation.request('copier.save', draft)); }
    catch (reason) { setError((reason as Error).message); }
    finally { setIsBusy(false); }
  };

  const exportAudit = async () => {
    setError(null);
    setNotice(null);
    try {
      const result = await automation.request('copier.exportAudit', { copierId: draft.id });
      if (result.path) setNotice(`Saved ${result.entries} log entries to ${result.path}`);
    } catch (reason) { setError((reason as Error).message); }
  };

  const remove = async () => {
    const isConfirmed = await confirmAction({ title: `Delete ${draft.name}?`, body: 'Open copies stay open on the follower accounts. The copier stops managing them.', keepLabel: 'Keep the copier', goLabel: 'Delete copier', isDanger: true });
    if (isConfirmed) void automation.request('copier.remove', { id: draft.id }).then(onDeleted);
  };

  const addFollower = (accountId: string) => {
    const item = newFollower(accountId);
    onChange({ ...draft, followers: [...draft.followers, item] });
    setSelected(item.id);
  };

  const openAddMenu = (anchor: HTMLElement) => {
    const box = anchor.getBoundingClientRect();
    openMenuAt(box.left, box.bottom + 4, candidates.length
      ? candidates.map((profile) => ({ label: `${profile.label} · ${profile.server}`, action: () => addFollower(profile.id) }))
      : [{ label: 'No other saved accounts. Log in to one from Accounts first.', isDisabled: true }]);
  };

  const openMore = (anchor: HTMLElement) => {
    const box = anchor.getBoundingClientRect();
    openMenuAt(box.left, box.bottom + 4, [
      { label: 'Export audit', action: () => void exportAudit() },
      { label: 'Delete copier', action: () => void remove() },
    ]);
  };

  const savedState = !isSaved ? <><Dot tone="warn" />Not saved yet</> : isDirty ? <><Dot tone="warn" />Unsaved changes</> : <><span className="whead-check"><Glyph name="check" size={13} isBold /></span>Saved</>;

  return (
    <>
      <PageTitle
        state={savedState}
        title={<input className="plain whead-input" aria-label="Copier name" placeholder="Prop firm copier" value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} />}
        detail={status.hint}
      >
        <div className="whead-actions">
          {isDirty && <button type="button" className="pill is-primary tap" disabled={isBusy} onClick={save}>{isSaved ? 'Save changes' : 'Save copier'}</button>}
          {isSaved && <button type="button" className="row tap fill-button whead-more" aria-label="More copier actions" title="Export audit, delete" onClick={(event) => openMore(event.currentTarget)}><Glyph name="more" /></button>}
          <div className="whead-status">
            <Segments label="Copier status" value={draft.status} height={34} options={statusOptions} onChange={(value) => onChange({ ...draft, status: value })} />
          </div>
        </div>
      </PageTitle>

      {error && <Callout tone="bad" title="The copier was not saved.">{error}</Callout>}
      {notice && <Callout tone="good" title="Audit exported.">{notice}</Callout>}

      <section className="wcards" aria-label="Accounts">
        <div className="wcard is-master">
          <div className="wcard-cap">Master</div>
          <span className="wcard-pick">
            <select className="plain" aria-label="Master account" value={draft.masterId} onChange={(event) => onChange({ ...draft, masterId: event.target.value })}>
              <option value="">Choose an account</option>
              {accounts.map((profile) => <option key={profile.id} value={profile.id}>{profile.label} ({profile.tradeMode})</option>)}
            </select>
            <Glyph name="upDown" size={12} />
          </span>
          <div className="wcard-sub">Investor (read-only) passwords are enough for a master.</div>
          <div className="wcard-stats">
            <Stat label="Open copies" value={view.mappings.filter((mapping) => mapping.copierId === draft.id && mapping.status === 'open').length} />
            {master && <Stat label="Account" value={tradeModes[master.tradeMode]} />}
          </div>
        </div>
        <div className="wcards-arrow" aria-hidden="true">
          <svg className="ic" width="22" height="16" viewBox="0 0 22 16"><path d="M2 8h17M14 3l5 5-5 5" /></svg>
        </div>
        {draft.followers.map((item) => {
          const last = lastCopy(item.id);
          const link = linkState(item.accountId);
          const itemStatus = statusOptions.find((option) => option.key === item.status)!;
          return (
            <button key={item.id} type="button" className={`tap wcard is-follower${item.id === selected ? ' is-sel' : ''}`} aria-pressed={item.id === selected} onClick={() => setSelected(item.id)}>
              <span className="wcard-top">
                <span className="wcard-cap">Follower</span>
                <DotWord tone={toneOf(link)} word={statusLabel(link)} />
              </span>
              <span className="wcard-name">{nameOf(item.accountId)}</span>
              <span className="wcard-sub">{riskText(item)}</span>
              <span className="wcard-stats">
                <Stat label="Copies" value={openCopies(item.id)} />
                <Stat label="Status" value={itemStatus.label} />
                {last > 0 && <Stat label="Last copy" value={shortTime(last)} />}
              </span>
            </button>
          );
        })}
        {!draft.followers.length && (
          <div className="wcard is-follower is-empty">
            <div className="wcard-cap">Follower</div>
            <div className="wcard-name">No followers yet</div>
            <div className="wcard-sub">Add an account that should receive the master's trades. Log in to it once so OpenTerm knows it.</div>
          </div>
        )}
        <button type="button" className="row tap wcards-add" aria-label="Add follower" title="Add follower" onClick={(event) => openAddMenu(event.currentTarget)}>
          <Glyph name="plus" size={18} />
        </button>
      </section>

      {tripped.map((item) => (
        <Callout key={item.followerId} tone="bad" title={`Protection tripped for ${nameOf(draft.followers.find((entry) => entry.id === item.followerId)!.accountId)}.`} action={<button type="button" className="pill tap" onClick={() => void automation.request('copier.resetProtection', { followerId: item.followerId })}>Reset</button>}>
          {item.reason}. Copying to this follower is stopped until you reset it.
        </Callout>
      ))}

      {follower && (
        <section className="wsec" aria-label={`Settings for ${nameOf(follower.accountId)}`}>
          <SectionHead title={nameOf(follower.accountId)}>
            <div className="wsec-segs is-six">
              <Segments label="Settings section" value={tab} height={32} options={followerTabs} onChange={setTab} />
            </div>
          </SectionHead>
          <FollowerEditor tab={tab} follower={follower} onChange={setFollower} />
          <div className="wsec-foot">
            <label className="wsec-foot-field">
              <span>Copy to this follower</span>
              <select className="plain fbox is-select" value={follower.status} onChange={(event) => setFollower({ ...follower, status: event.target.value as CopierStatus })}>
                {statusOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
              </select>
            </label>
            <button type="button" className="pill tap is-danger" onClick={() => { onChange({ ...draft, followers: draft.followers.filter((entry) => entry.id !== follower.id) }); setSelected(draft.followers.find((entry) => entry.id !== follower.id)?.id ?? null); }}>Remove follower</button>
          </div>
        </section>
      )}

      {isSaved && <CopierActivity copierId={draft.id} nameOf={(followerId) => nameOf(draft.followers.find((item) => item.id === followerId)?.accountId ?? followerId)} />}
    </>
  );
}

interface CopierActivityProps {
  copierId: string;
  nameOf: (followerId: string) => string;
}

function CopierActivity({ copierId, nameOf }: CopierActivityProps) {
  const view = useStore(automationStore, (state) => state.copier);
  const [tab, setTab] = useState<'log' | 'copies'>('log');
  const mappings = view.mappings.filter((mapping) => mapping.copierId === copierId);
  const logs = view.logs.filter((entry) => entry.copierId === copierId || entry.copierId === '');
  const openCount = mappings.filter((mapping) => mapping.status === 'open').length;
  return (
    <section className="wsec" aria-label="Activity">
      <SectionHead title="Activity" aside={`${mappings.length} copies · ${openCount} open`}>
        <div className="wsec-segs is-two">
          <Segments label="Activity view" value={tab} height={32} options={[{ key: 'log', label: 'Log' }, { key: 'copies', label: 'Copies' }]} onChange={setTab} />
        </div>
      </SectionHead>
      {tab === 'copies' ? (
        mappings.length ? (
          <ol className="fgroup wevents">
            {mappings.map((mapping) => (
              <EventRow
                key={mapping.id}
                time={mapping.kind === 'order' ? 'Order' : ''}
                tone={copyTone(mapping.status)}
                title={`${mapping.symbol} ${mapping.masterVolume} lots`}
                detail={`copied to ${nameOf(mapping.followerId)} as ${mapping.followerVolume || '-'} lots · master #${mapping.masterTicket}${mapping.followerTicket ? `, copy #${mapping.followerTicket}` : ''}${mapping.reason ? ` · ${mapping.reason}` : ''}`}
                state={statusLabel(mapping.status)}
                stateTone={toneOf(mapping.status) === 'good' ? 'neutral' : toneOf(mapping.status)}
              />
            ))}
          </ol>
        ) : <div className="fgroup"><EmptyState title="Nothing copied yet" detail="New master trades appear here as soon as they are copied." /></div>
      ) : (
        logs.length ? (
          <ol className="fgroup wevents">
            {logs.map((entry) => (
              <EventRow
                key={entry.id}
                time={shortTime(entry.time)}
                timeTitle={formatTime(entry.time)}
                tone={toneOf(entry.status)}
                title={`${entry.event}${entry.symbol ? ` ${entry.symbol}` : ''}`}
                detail={`${entry.followerId ? `${nameOf(entry.followerId)}: ` : ''}${entry.message}${entry.latencyMs !== undefined ? ` · ${entry.latencyMs} ms` : ''}`}
                state={statusLabel(entry.status)}
                stateTone={toneOf(entry.status) === 'good' ? 'neutral' : toneOf(entry.status)}
              />
            ))}
          </ol>
        ) : <div className="fgroup"><EmptyState title="No log entries yet" detail="Every copy, skip and failure is written here with its latency." /></div>
      )}
    </section>
  );
}

export function TradeCopierPage() {
  const view = useStore(automationStore, (state) => state.copier);
  const accounts = useStore(session, (state) => state.accounts);
  const [draft, setDraft] = useState<CopierConfig | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(view.configs[0]?.id ?? null);
  const selected = useMemo(() => view.configs.find((config) => config.id === selectedId) ?? null, [view.configs, selectedId]);

  useEffect(() => {
    if (!draft || draft.id !== selectedId) setDraft(selected ? structuredClone(selected) : null);
  }, [selected, selectedId, draft]);

  // The copiers load after the page opens: with nothing chosen yet, the first one is shown.
  const firstId = view.configs[0]?.id ?? null;
  useEffect(() => {
    if (selectedId === null && firstId !== null) setSelectedId(firstId);
  }, [selectedId, firstId]);

  const create = () => {
    const config: CopierConfig = { id: newId(), name: 'New copier', status: 'disabled', masterId: accounts.find((profile) => profile.isActive)?.id ?? '', followers: [], createdAt: Date.now() };
    setSelectedId(config.id);
    setDraft(config);
  };

  const list = (
    <>
      <ListHead title="Copiers" action={<ListAdd label="New copier" onClick={create} />} />
      {view.configs.map((config) => {
        const open = view.mappings.filter((mapping) => mapping.copierId === config.id && mapping.status === 'open').length;
        const tone = statusOptions.find((option) => option.key === config.status)?.tone ?? 'neutral';
        return (
          <ListRow
            key={config.id}
            title={config.name}
            detail={`${config.followers.length} follower${config.followers.length === 1 ? '' : 's'} · ${open} open ${open === 1 ? 'copy' : 'copies'}`}
            trailing={<Dot tone={tone} />}
            isSelected={config.id === selectedId}
            onClick={() => setSelectedId(config.id)}
          />
        );
      })}
      {draft && !view.configs.some((config) => config.id === draft.id) && <ListRow title={draft.name || 'New copier'} detail="Not saved yet" trailing={<Dot tone="warn" />} isSelected />}
      {!view.configs.length && !draft && <p className="wlist-note">No copiers yet.</p>}
      <ListHead title="Connections" />
      {view.links.length ? view.links.map((link) => <UnlockRow key={link.accountId} accountId={link.accountId} state={link.state} error={link.error} />) : <p className="wlist-note">Accounts connect when a copier is enabled.</p>}
    </>
  );

  return (
    <WorkPage list={list} listLabel="Copiers and connections">
      {draft ? (
        <CopierEditor key={draft.id} draft={draft} isSaved={view.configs.some((config) => config.id === draft.id)} onChange={setDraft} onSaved={(config) => { setDraft(structuredClone(config)); setSelectedId(config.id); }} onDeleted={() => { setSelectedId(null); setDraft(null); }} />
      ) : (
        <>
          <PageTitle title="Trade Copier" detail="Copies every trade from one master account to any number of followers while OpenTerm is open." />
          <div className="fgroup">
            <EmptyState title="Copy trades between your accounts" detail="Create a copier, choose a master account and add followers. Risk, symbol mapping, filters, trading hours and equity protection are set per follower." action={<button type="button" className="pill is-primary tap" onClick={create}>Create a copier</button>} />
          </div>
        </>
      )}
    </WorkPage>
  );
}
