import { useEffect, useState } from 'react';
import type { AccountGuard, BulkKind, PositionRule } from '../../../shared/automation';
import { bulkKinds, defaultGuard, guardActions } from '../../../shared/automation';
import type { NewsImpact } from '../../../shared/news';
import { meetsImpact, newsImpacts } from '../../../shared/news';
import { dayReference, lossBases, resetZones } from '../../../shared/trading-day';
import { accountLabel, automation, automationStore, runBulkTrades } from '../../lib/automation';
import { confirmAction } from '../../lib/confirm';
import { formatMoney, formatTime } from '../../lib/format';
import { log, session } from '../../lib/session';
import { useStore } from '../../lib/store';
import { confirmBulk } from '../../lib/trade-confirm';
import { openDialog } from '../../lib/workspace';
import type { Tone } from '../ui/Controls';
import { Callout, EmptyState, NumberField, SelectField } from '../ui/Controls';
import { Segments } from '../ui/Segments';
import { BigSwitch, Dot, DotWord, ListHead, ListRow, PageTitle, SectionHead, WorkPage } from './WorkPage';

const UPCOMING_NEWS = 6;

const ruleViews = [
  { key: 'limits', label: 'Limits' },
  { key: 'news', label: 'News blackout' },
  { key: 'management', label: 'Trade management' },
] as const;

type RuleView = (typeof ruleViews)[number]['key'];

const localTime = (time: number) => new Date(time).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });

const localClock = (time: number) => new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const percent = (value: number) => `${value.toFixed(2)}%`;

function guardSummary(guard: AccountGuard | undefined): string {
  if (!guard?.isEnabled) return guard ? 'Guard off' : 'No guard set up';
  const parts = [
    guard.dailyLossPercent && `daily loss ${guard.dailyLossPercent}%`,
    guard.dailyLossMoney && `daily loss ${guard.dailyLossMoney}`,
    guard.maxDrawdownPercent && `drawdown ${guard.maxDrawdownPercent}%`,
  ].filter(Boolean).join(', ');
  return parts ? `${parts.charAt(0).toUpperCase()}${parts.slice(1)}` : 'Guard on, no limits set';
}

interface GaugeProps {
  label: string;
  value: string;
  of: string;
  share: number | null;
  note: string;
}

// How much of a limit is used: the accent while there is room, orange past half, red past three quarters.
function Gauge({ label, value, of, share, note }: GaugeProps) {
  const tone = share === null ? '' : share > 75 ? ' is-bad' : share > 50 ? ' is-warn' : '';
  return (
    <div className="wcard is-gauge">
      <div className="wcard-cap">{label}</div>
      <div className="wgauge-figure">
        <span>{value}</span>
        {of && <span>{of}</span>}
      </div>
      <div className="wgauge-track"><div className={`wgauge-fill${tone}`} style={{ width: `${Math.min(100, Math.max(0, share ?? 0))}%` }} /></div>
      <div className="wgauge-note">{note}</div>
    </div>
  );
}

interface NewsScheduleProps {
  impact: NewsImpact;
  minutesAfter: number;
  minutesBefore: number;
}

function NewsSchedule({ impact, minutesAfter, minutesBefore }: NewsScheduleProps) {
  const news = useStore(automationStore, (state) => state.news);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const upcoming = news.events.filter((event) => meetsImpact(event.impact, impact)).slice(0, UPCOMING_NEWS);
  const hasWindow = minutesAfter > 0 || minutesBefore > 0;
  const refresh = () => {
    setIsRefreshing(true);
    void automation.request('news.refresh', {}).then((view) => automationStore.set({ news: view })).catch((error: Error) => log(error.message, 'News')).finally(() => setIsRefreshing(false));
  };
  return (
    <>
      <h3 className="wsec-sub">Upcoming {impact === 'high' ? 'high-impact' : `${newsImpacts.find((item) => item.key === impact)?.label.toLowerCase()} and higher`} news</h3>
      {!news.status.isCovering && (
        <Callout tone="warn" title="The blackout is not enforced." action={<button type="button" className="pill tap" disabled={isRefreshing} onClick={refresh}>Try again</button>}>
          The economic calendar does not cover this week{news.status.error ? ` (${news.status.error})` : ''}.
        </Callout>
      )}
      {upcoming.length ? (
        <ol className="fgroup wnews">
          {upcoming.map((event) => (
            <li key={`${event.time}-${event.currency}-${event.title}`} className="wnews-row">
              <span className="wnews-time">{localTime(event.time)}</span>
              <span className="wnews-ccy">{event.currency}</span>
              <span className="wnews-event">{event.title}</span>
              <span className={`wnews-window${hasWindow ? '' : ' is-plain'}`}>{hasWindow ? `Blackout ${localClock(event.time - minutesBefore * 60_000)} to ${localClock(event.time + minutesAfter * 60_000)}` : newsImpacts.find((item) => item.key === event.impact)?.label}</span>
            </li>
          ))}
        </ol>
      ) : news.status.isCovering && <div className="fgroup"><EmptyState title="No more releases this week" detail="Nothing of this impact is left on the calendar." /></div>}
      <p className="wsec-note">Calendar from ForexFactory{news.status.fetchedAt ? `, updated ${localTime(news.status.fetchedAt)}` : ''}. Pairs, metals and indices are matched by the currencies the broker lists for them.</p>
    </>
  );
}

interface BulkActionsProps {
  name: string;
  accountId: string;
  isActive: boolean;
}

function BulkActions({ name, accountId, isActive }: BulkActionsProps) {
  const orders = useStore(session, (state) => state.orders);
  const currency = useStore(session, (state) => state.account?.currency ?? '');
  const positions = useStore(session, (state) => state.positions);
  const [symbol, setSymbol] = useState('');
  const [result, setResult] = useState<{ text: string; isBad: boolean } | null>(null);
  const ask = (kind: BulkKind, label: string) => {
    const where = name;
    if (isActive && (kind === 'closeAll' || kind === 'closeLosing' || kind === 'deletePending')) return confirmBulk(kind, positions, orders, currency, where);
    const target = `${label}${kind === 'closeSymbol' ? ` ${symbol}` : ''}`;
    return confirmAction({ title: `${target} on ${where}?`, body: 'Each trade is sent separately and reported here.', keepLabel: 'Keep them as they are', goLabel: target, isDanger: kind.startsWith('close') || kind === 'deletePending' });
  };
  const run = async (kind: BulkKind, label: string) => {
    if (!(await ask(kind, label))) return;
    runBulkTrades(`${label}${kind === 'closeSymbol' ? ` ${symbol}` : ''}`, { kind, accountId, ...(kind === 'closeSymbol' ? { symbol } : {}) })
      .then((outcomes) => setResult({ text: `${label}: ${outcomes.filter((outcome) => outcome.result.isSuccess).length} of ${outcomes.length} succeeded${outcomes.some((outcome) => !outcome.result.isSuccess) ? ` (${outcomes.find((outcome) => !outcome.result.isSuccess)!.result.comment})` : ''}`, isBad: outcomes.some((outcome) => !outcome.result.isSuccess) }))
      .catch((error: Error) => setResult({ text: error.message, isBad: true }));
  };
  return (
    <>
      <h3 className="wsec-sub">One-click actions</h3>
      <div className="fgroup is-padded">
        <div className="wstep-detail">Run against {name}. Each trade is sent separately and reported.</div>
        {result && <Callout tone={result.isBad ? 'bad' : 'good'} title={result.isBad ? 'Not every trade went through.' : 'Done.'}>{result.text}</Callout>}
        <div className="wchips">
          {bulkKinds.filter((kind) => kind.key !== 'reverse' && kind.key !== 'closeSymbol').map((kind) => (
            <button key={kind.key} type="button" className={`pill tap${kind.key.startsWith('close') || kind.key === 'deletePending' ? ' is-down-text' : ''}`} onClick={() => void run(kind.key, kind.label)}>{kind.label}</button>
          ))}
        </div>
        <div className="wstep-row">
          <input className="plain fbox is-text is-symbol" aria-label="Symbol to close" placeholder="Symbol" value={symbol} onChange={(event) => setSymbol(event.target.value.trim())} />
          <button type="button" className="pill tap is-down-text" disabled={!symbol} onClick={() => void run('closeSymbol', 'Close positions on')}>Close symbol</button>
        </div>
      </div>
    </>
  );
}

interface RuleRowProps {
  rule: PositionRule;
  isActive: boolean;
  accountId: string;
}

function RuleRow({ rule, isActive, accountId }: RuleRowProps) {
  const parts = [
    rule.breakEven && `BE at ${rule.breakEven.triggerPoints} pts${rule.breakEven.isDone ? ' (done)' : ''}`,
    rule.trailing && `trail ${rule.trailing.distancePoints} pts from +${rule.trailing.startPoints}`,
    rule.partials.length && `partials ${rule.partials.map((partial) => `${partial.percent}%@${partial.points}${partial.isDone ? '✓' : ''}`).join(', ')}`,
    rule.virtualStop && `hidden SL ${rule.virtualStop}`,
    rule.virtualTarget && `hidden TP ${rule.virtualTarget}`,
    rule.closeAt && `exit ${formatTime(rule.closeAt, false)}`,
  ].filter(Boolean);
  return (
    <div className="frow">
      <span className="frow-text">
        <span className="frow-label"><span className={`wside is-${rule.side}`}>{rule.side === 'buy' ? 'Buy' : 'Sell'}</span> {rule.symbol} <span className="wmuted">#{rule.ticket}</span></span>
        <small className="frow-hint">{parts.join(' · ') || 'No actions'}</small>
      </span>
      {rule.isPaused ? <DotWord tone="warn" word={rule.error ?? 'Paused'} /> : <DotWord tone="good" word="Active" />}
      {isActive && <button type="button" className="pill tap" onClick={() => openDialog({ kind: 'manage', ticket: rule.ticket })}>Edit</button>}
      <button type="button" className="pill tap" onClick={() => automation.request('manager.removeRule', { accountId, ticket: rule.ticket }).catch((error: Error) => log(error.message, 'Automation'))}>Stop managing</button>
    </div>
  );
}

interface GuardPageProps {
  accountId: string;
  isActive: boolean;
}

function GuardPage({ accountId, isActive }: GuardPageProps) {
  const rules = useStore(automationStore, (state) => state.manager.rules);
  const stored = useStore(automationStore, (state) => state.manager.guards.find((guard) => guard.accountId === accountId));
  const status = useStore(automationStore, (state) => state.manager.guardStates.find((item) => item.accountId === accountId));
  const equity = useStore(session, (state) => state.profileId === accountId ? state.account?.equity : undefined);
  const requests = useStore(automationStore, (state) => state.manager.requestCounts.find((item) => item.accountId === accountId));
  const [view, setView] = useState<RuleView>('limits');
  const [guard, setGuard] = useState<AccountGuard>(stored ?? defaultGuard(accountId));
  const [message, setMessage] = useState<{ text: string; isBad: boolean } | null>(null);
  useEffect(() => setGuard(stored ?? defaultGuard(accountId)), [stored, accountId]);
  const set = (patch: Partial<AccountGuard>) => setGuard({ ...guard, ...patch });
  const optional = (value: number) => (value > 0 ? value : undefined);
  const whole = (value: number) => optional(Math.round(value));
  const isDirty = JSON.stringify(stored ?? defaultGuard(accountId)) !== JSON.stringify(guard);
  const requestsToday = requests && requests.dayKey === status?.dayKey ? requests.count : 0;
  const name = useStore(session, (state) => state.accounts.find((profile) => profile.id === accountId)?.label) ?? accountLabel(accountId);
  const accountRules = rules.filter((rule) => rule.accountId === accountId);
  const hasEquity = equity !== undefined && Number.isFinite(equity);
  const reference = status ? dayReference(guard.lossBasis, status.dayStartBalance, status.dayStartEquity) : 0;
  const lossShare = status && hasEquity && reference > 0 ? Math.max(0, (reference - equity!) / reference * 100) : null;
  const drawdownShare = status && hasEquity && status.peakEquity > 0 ? Math.max(0, (status.peakEquity - equity!) / status.peakEquity * 100) : null;

  const save = () => automation.request('manager.setGuard', guard).then(() => setMessage({ text: 'The guard is saved.', isBad: false })).catch((error: Error) => setMessage({ text: error.message, isBad: true }));

  const guardState = status?.trippedAt
    ? <span className="whead-state-text is-bad"><Dot tone="bad" />Tripped on {name} at {formatTime(status.trippedAt, false)}</span>
    : stored?.isEnabled ? <><Dot tone="good" />Armed on {name}, nothing tripped today</> : <><Dot tone="neutral" />Off for {name}</>;

  return (
    <>
      <PageTitle state={guardState} title="Equity guard" detail="Prop-firm style limits. When one trips, new trades from every source are blocked: manual, risk ticket, signals and the copier.">
        <div className="whead-actions">
          {isDirty && <button type="button" className="pill is-primary tap" onClick={() => void save()}>Save guard</button>}
          <BigSwitch label="Guard enabled" size="large" isOn={guard.isEnabled} onChange={(isEnabled) => set({ isEnabled })} />
        </div>
      </PageTitle>

      <p className="wwarn">Guards, trade management and hidden stops run inside OpenTerm, only while it is open and connected. Keep a broker-side stop on every position you cannot watch.</p>

      {status?.trippedAt && <Callout tone="bad" title={`Tripped ${formatTime(status.trippedAt)}.`} action={<button type="button" className="pill tap" onClick={() => void automation.request('manager.resetGuard', { accountId })}>Reset and allow trading</button>}>{status.reason}. New trades are blocked.</Callout>}
      {message && <Callout tone={message.isBad ? 'bad' : 'good'} title={message.isBad ? 'Not saved.' : 'Saved.'}>{message.text}</Callout>}

      <section className="wcards" aria-label="Today">
        <Gauge
          label="Daily loss"
          value={lossShare === null ? '-' : percent(lossShare)}
          of={guard.dailyLossPercent ? `of ${guard.dailyLossPercent}% allowed` : guard.dailyLossMoney ? `limit ${formatMoney(guard.dailyLossMoney)}` : 'no limit set'}
          share={lossShare !== null && guard.dailyLossPercent ? lossShare / guard.dailyLossPercent * 100 : null}
          note={status ? `Day start balance ${formatMoney(status.dayStartBalance)}, equity ${hasEquity ? `now ${formatMoney(equity!)}` : `at day start ${formatMoney(status.dayStartEquity)}`}` : 'Recorded from the first update after the reset.'}
        />
        <Gauge
          label="Drawdown from peak"
          value={drawdownShare === null ? '-' : percent(drawdownShare)}
          of={guard.maxDrawdownPercent ? `of ${guard.maxDrawdownPercent}% allowed` : 'no limit set'}
          share={drawdownShare !== null && guard.maxDrawdownPercent ? drawdownShare / guard.maxDrawdownPercent * 100 : null}
          note={status ? `Peak equity ${formatMoney(status.peakEquity)}` : 'Recorded while OpenTerm is open.'}
        />
        <Gauge
          label="Trade requests today"
          value={status ? String(requestsToday) : '-'}
          of={guard.maxDailyRequests ? `of ${guard.maxDailyRequests}` : 'no limit set'}
          share={status && guard.maxDailyRequests ? requestsToday / guard.maxDailyRequests * 100 : null}
          note={status?.dayStartedAt ? `Day recorded from ${localTime(status.dayStartedAt)}` : 'Every order, change, close and delete counts.'}
        />
      </section>
      {!hasEquity && <p className="wsec-note is-tight">Equity now is known for the account you are logged in to. Log in to {name} to see its daily loss and drawdown.</p>}

      <section className="wsec" aria-label={`Rules for ${name}`}>
        <SectionHead title={name}>
          <div className="wsec-segs is-three-wide">
            <Segments label="Rules section" value={view} height={32} options={ruleViews} onChange={setView} />
          </div>
        </SectionHead>
        {view === 'limits' && (
          <div className="fgroup wrise">
            <SelectField label="When tripped" hint="What happens the moment a limit is reached." value={guard.action} options={guardActions} onChange={(action) => set({ action })} />
            <NumberField label="Daily loss" value={guard.dailyLossPercent ?? 0} step={0.5} suffix="%" hint="Of the day's starting value, measured as set below. 0 is off." onChange={(value) => set({ dailyLossPercent: optional(value) })} />
            <NumberField label="Daily loss in money" value={guard.dailyLossMoney ?? 0} step={50} hint="Account currency. 0 is off." onChange={(value) => set({ dailyLossMoney: optional(value) })} />
            <NumberField label="Max drawdown" value={guard.maxDrawdownPercent ?? 0} step={0.5} suffix="%" hint="From the equity peak. Needs a manual reset." onChange={(value) => set({ maxDrawdownPercent: optional(value) })} />
            <NumberField label="Daily profit lock" value={guard.dailyProfitMoney ?? 0} step={50} hint="Stop for the day once this profit is reached. 0 is off." onChange={(value) => set({ dailyProfitMoney: optional(value) })} />
            <NumberField label="Max open positions" value={guard.maxOpenPositions ?? 0} hint="New trades are refused past this count. 0 is off." onChange={(value) => set({ maxOpenPositions: optional(Math.round(value)) })} />
            <NumberField label="Max lots per symbol" value={guard.maxLotsPerSymbol ?? 0} step={0.1} suffix="lots" hint="0 is off." onChange={(value) => set({ maxLotsPerSymbol: optional(value) })} />
            <NumberField label="Max trade requests a day" value={guard.maxDailyRequests ?? 0} step={100} hint="Every order, change, close and delete counts. Closes and deletes still go through past the limit. 0 is off." onChange={(value) => set({ maxDailyRequests: whole(value) })} />
            <SelectField label="Day resets on" value={guard.resetZone} options={resetZones} hint="Use the clock your firm's rules name. Most reset at broker server midnight." onChange={(resetZone) => set({ resetZone })} />
            <NumberField label="Day starts at" value={guard.resetHour} min={0} max={23} suffix=":00" hint="In the clock chosen above." onChange={(resetHour) => set({ resetHour: Math.min(23, Math.max(0, Math.round(resetHour))) })} />
            <SelectField label="Daily loss measured from" value={guard.lossBasis} options={lossBases} hint={lossBases.find((item) => item.key === guard.lossBasis)?.hint} onChange={(lossBasis) => set({ lossBasis })} />
            <p className="wnote">The day's starting values are recorded from the first update after the reset. If OpenTerm was closed at the reset, losses taken before it opened are not counted, so open it before the day starts.</p>
          </div>
        )}
        {view === 'news' && (
          <>
            <div className="fgroup wrise">
              <NumberField label="No new trades before news" value={guard.newsMinutesBefore ?? 0} max={240} suffix="min" hint="0 with 0 after turns the blackout off." onChange={(value) => set({ newsMinutesBefore: whole(value) })} />
              <NumberField label="No new trades after news" value={guard.newsMinutesAfter ?? 0} max={240} suffix="min" hint="Counted from the release time." onChange={(value) => set({ newsMinutesAfter: whole(value) })} />
              <SelectField label="News impact" hint="Which calendar events start a blackout." value={guard.newsImpact} options={newsImpacts.map((item) => ({ key: item.key, label: item.key === 'high' ? 'High only' : `${item.label} and above` }))} onChange={(newsImpact) => set({ newsImpact })} />
            </div>
            <NewsSchedule impact={guard.newsImpact} minutesAfter={guard.newsMinutesAfter ?? 0} minutesBefore={guard.newsMinutesBefore ?? 0} />
          </>
        )}
        {view === 'management' && (
          <>
            <div className="fgroup wrise">
              {accountRules.length ? accountRules.map((rule) => <RuleRow key={rule.ticket} rule={rule} isActive={isActive} accountId={accountId} />) : <EmptyState title="No managed positions" detail="Break-even, trailing stops, partial targets, hidden stops and time exits. Add them from a position's menu (Manage) or from the risk ticket." />}
            </div>
            {accountRules.length > 0 && !isActive && <p className="wsec-note">Log in to {name} to edit a position's management.</p>}
            <BulkActions name={name} accountId={accountId} isActive={isActive} />
          </>
        )}
      </section>
    </>
  );
}

export function AutomationPage() {
  const guards = useStore(automationStore, (state) => state.manager.guards);
  const states = useStore(automationStore, (state) => state.manager.guardStates);
  const accounts = useStore(session, (state) => state.accounts);
  const activeId = useStore(session, (state) => state.profileId);
  const [accountId, setAccountId] = useState(activeId ?? accounts[0]?.id ?? '');
  useEffect(() => { if (!accountId && activeId) setAccountId(activeId); }, [activeId, accountId]);

  const toneOf = (id: string): Tone => states.find((item) => item.accountId === id)?.trippedAt ? 'bad' : guards.find((guard) => guard.accountId === id)?.isEnabled ? 'good' : 'neutral';
  const list = (
    <>
      <ListHead title="Guards by account" />
      {accounts.map((profile) => (
        <ListRow
          key={profile.id}
          title={profile.label}
          detail={`${profile.id === activeId ? 'Logged in · ' : ''}${states.find((item) => item.accountId === profile.id)?.trippedAt ? 'Tripped' : guardSummary(guards.find((guard) => guard.accountId === profile.id))}`}
          trailing={<Dot tone={toneOf(profile.id)} />}
          isSelected={profile.id === accountId}
          onClick={() => setAccountId(profile.id)}
        />
      ))}
    </>
  );

  if (!accounts.length) {
    return (
      <WorkPage>
        <PageTitle title="Equity guard" detail="Prop-firm style limits, a news blackout and trade management for each account." />
        <div className="fgroup"><EmptyState title="No accounts yet" detail="Log in to an account to set up guards and trade management." /></div>
      </WorkPage>
    );
  }

  return (
    <WorkPage list={list} listLabel="Guards by account">
      <GuardPage key={accountId} accountId={accountId} isActive={accountId === activeId} />
    </WorkPage>
  );
}
