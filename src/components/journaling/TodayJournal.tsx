import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { JournalDay, JournalingView, JournalToday, JournalTrade, Playbook } from '../../../shared/journaling';
import { syncState } from '../../../shared/journaling';
import { journaling, journalingStore, openInJournal } from '../../lib/journaling';
import { formatPnl, relativeTime } from '../../lib/journaling-model';
import { useStore } from '../../lib/store';
import { Callout, EmptyState } from '../ui/Controls';
import { Dot, PageTitle, SectionHead } from '../pages/WorkPage';
import { useNow, useSyncNow } from './SyncAccounts';
import { TradeReviewForm } from './TradeReviewForm';
import { VerifiedBadge } from './VerifiedBadge';

const clock = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '';

const longDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

interface TradeCardProps {
  trade: JournalTrade;
  isSelected: boolean;
  onSelect: () => void;
}

function TradeCard({ trade, isSelected, onSelect }: TradeCardProps) {
  const isOpen = trade.status === 'open';
  const review = trade.reviewed ? `Reviewed${trade.rating ? `, ${trade.rating} of 5` : ''}${trade.tags.length ? ` · ${trade.tags.join(', ')}` : ''}` : 'Not reviewed';
  return (
    <button type="button" className={`tap wtrade${isSelected ? ' is-sel' : ''}`} aria-pressed={isSelected} onClick={onSelect}>
      <span className="wtrade-time">{clock(trade.openedAt)}{trade.closedAt ? ` to ${clock(trade.closedAt)}` : isOpen ? ', open' : ''}</span>
      <span className="wtrade-text">
        <span className="wtrade-head">
          <span className="wtrade-symbol">{trade.symbol}</span>
          <span className={`wtrade-side is-${trade.direction}`}>{trade.direction === 'long' ? 'Long' : 'Short'} {trade.quantity}</span>
          <VerifiedBadge source={trade.verifiedBy} />
        </span>
        <span className="wtrade-review">{review}</span>
      </span>
      <span className={`wtrade-pnl${isOpen || trade.netPnl === null ? '' : trade.netPnl < 0 ? ' is-down' : ' is-up'}`}>{isOpen ? 'Open' : formatPnl(trade.netPnl)}</span>
    </button>
  );
}

interface DayNoteProps {
  day: JournalDay;
  onSaved: (day: JournalDay) => void;
}

function DayNote({ day, onSaved }: DayNoteProps) {
  const [note, setNote] = useState(day.note);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  useEffect(() => setNote(day.note), [day.note, day.date]);
  const isDirty = note !== day.note;
  const save = async () => {
    if (!isDirty || isSaving) return;
    setIsSaving(true);
    setError(null);
    try { onSaved(await journaling.request('journaling.saveNote', { date: day.date, note, etag: day.etag })); }
    catch (reason) { setError((reason as Error).message); }
    finally { setIsSaving(false); }
  };
  const state = isDirty ? 'Not saved yet' : day.updatedAt ? `Saved ${new Date(day.updatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}` : 'Plans, rules and how the session went.';
  return (
    <section className="wsec" aria-label="Day note">
      <SectionHead title="Day note" aside={state}>
        {isDirty && <button type="button" className="pill is-primary tap" aria-disabled={isSaving} onClick={save}>{isSaving ? 'Saving…' : 'Save note'}</button>}
      </SectionHead>
      <textarea className="plain wday-note" aria-label={`Note for ${day.date}`} value={note} placeholder="Markdown works. For example: ## Plan" onChange={(event) => setNote(event.target.value)} />
      {error && <Callout tone="bad" title="The note was not saved.">{error}</Callout>}
    </section>
  );
}

interface TodayJournalProps {
  view: JournalingView;
  // Changes whenever a sync finishes, so the list follows new trades.
  revision: number | null;
  notices?: ReactNode;
}

export function TodayJournal({ view, revision, notices }: TodayJournalProps) {
  const focusKey = useStore(journalingStore, (state) => state.focusKey);
  const now = useNow();
  const sync = useSyncNow(view);
  const [today, setToday] = useState<JournalToday | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [playbooks, setPlaybooks] = useState<readonly Playbook[]>([]);

  useEffect(() => {
    let isCurrent = true;
    journaling.request('journaling.today', {})
      .then((result) => { if (isCurrent) { setToday(result); setError(null); } })
      .catch((reason: Error) => { if (isCurrent) setError(reason.message); });
    return () => { isCurrent = false; };
  }, [revision]);

  useEffect(() => {
    journaling.request('journaling.playbooks', {}).then(setPlaybooks).catch(() => setPlaybooks([]));
  }, []);

  useEffect(() => {
    if (!focusKey) return;
    setSelected(focusKey);
    journalingStore.set({ focusKey: null });
  }, [focusKey]);

  const replaceTrade = (trade: JournalTrade) => setToday((current) => current && { ...current, trades: current.trades.map((item) => item.key === trade.key ? trade : item) });
  const trades = today?.trades ?? [];
  const closed = trades.filter((trade) => trade.status !== 'open' && trade.netPnl !== null);
  const result = closed.reduce((sum, trade) => sum + (trade.netPnl ?? 0), 0);
  const winners = closed.filter((trade) => trade.netPnl! > 0).length;
  const losers = closed.filter((trade) => trade.netPnl! < 0).length;
  const reviewed = trades.filter((trade) => trade.reviewed).length;
  const active = view.accounts.find((account) => account.isActive);
  const activeState = active ? syncState(active.isEnabled ? active.state : 'off') : null;
  const syncLine = !active || !activeState ? <><Dot tone="neutral" />{sync.hint}</>
    : active.state === 'synced' && active.isEnabled && active.lastSyncAt ? <><Dot tone="good" />Synced {relativeTime(active.lastSyncAt, now)}</>
      : <span className={`whead-state-text is-${activeState.tone}`}><Dot tone={activeState.tone} />{activeState.label}</span>;

  return (
    <>
      <PageTitle state={syncLine} title={today ? longDate(today.date) : 'Today'} detail="Every trade syncs to Tradescribe, verified from your broker. Review each one here in a few seconds.">
        <div className="whead-actions">
          <button type="button" className="pill tap" aria-disabled={!sync.canSync} title={sync.hint} onClick={sync.syncNow}>Sync now</button>
          {today && <button type="button" className="pill tap" onClick={() => openInJournal({ kind: 'day', date: today.day.date })}>Open day in Tradescribe</button>}
        </div>
      </PageTitle>
      {notices}
      {sync.error && <Callout tone="bad" title="Sync did not start.">{sync.error}</Callout>}
      {error && <Callout tone="bad" title="Today's trades did not load.">{error}</Callout>}

      {today && (
        <section className="wcards" aria-label="Today">
          <div className="wcard is-stat">
            <div className="wcard-cap">Closed P/L</div>
            <div className={`wcard-figure${result > 0 ? ' is-up' : result < 0 ? ' is-down' : ''}`}>{closed.length ? formatPnl(result) || '0.00' : '0.00'}</div>
            <div className="wcard-sub">{winners} winner{winners === 1 ? '' : 's'}, {losers} loser{losers === 1 ? '' : 's'}</div>
          </div>
          <div className="wcard is-stat">
            <div className="wcard-cap">Trades</div>
            <div className="wcard-figure">{trades.length}</div>
            <div className="wcard-sub">{trades.length - closed.length} still open</div>
          </div>
          <div className="wcard is-stat">
            <div className="wcard-cap">Reviewed</div>
            <div className="wcard-figure">{reviewed} of {trades.length}</div>
            <div className="wgauge-track is-tight"><div className="wgauge-fill" style={{ width: `${trades.length ? reviewed / trades.length * 100 : 0}%` }} /></div>
          </div>
        </section>
      )}

      <section className="wdesk" aria-label="Trades and review">
        <div className="wdesk-list">
          <h2 className="wdesk-title">Trades</h2>
          {!today && !error && <p className="wstep-detail">Loading today's trades…</p>}
          {today && (trades.length ? (
            <div className="wtrades">
              {trades.map((trade) => <TradeCard key={trade.key} trade={trade} isSelected={selected === trade.key} onSelect={() => setSelected(trade.key)} />)}
            </div>
          ) : <div className="fgroup"><EmptyState title="No trades today yet" detail={`Closed MT5 trades appear here a few seconds after they close. Today runs in your journal's time zone (${today.timeZone}).`} /></div>)}
        </div>
        {selected
          ? <TradeReviewForm key={selected} tradeKey={selected} playbooks={playbooks} onSaved={replaceTrade} onClose={() => setSelected(null)} />
          : trades.length > 0 && <div className="wreview is-empty"><div className="wcard-cap">Review</div><p className="wstep-detail">Choose a trade to rate it, tag it and write what you would repeat.</p></div>}
      </section>

      {today && <DayNote day={today.day} onSaved={(day) => setToday((current) => current && { ...current, day })} />}
    </>
  );
}
