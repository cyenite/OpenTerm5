import { useEffect, useRef, useState } from 'react';
import type { JournalTradeDetail, Playbook } from '../../../shared/journaling';
import { journaling, openInJournal } from '../../lib/journaling';
import { formatPnl, splitList } from '../../lib/journaling-model';
import { Callout } from '../ui/Controls';
import { Glyph } from '../ui/Glyph';
import { BigSwitch } from '../pages/WorkPage';
import { VerifiedBadge } from './VerifiedBadge';

const ratings = [1, 2, 3, 4, 5] as const;

interface StarProps {
  isOn: boolean;
}

function Star({ isOn }: StarProps) {
  return (
    <svg className="wstar-icon" width="20" height="20" viewBox="0 0 16 16" aria-hidden="true" style={{ fill: isOn ? 'currentColor' : 'none' }}>
      <path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" />
    </svg>
  );
}

interface RatingFieldProps {
  value: number | null;
  onChange: (value: number | null) => void;
}

function RatingField({ value, onChange }: RatingFieldProps) {
  return (
    <>
      <div className="wreview-label" id="journal-rating-label">How well did you follow your plan?</div>
      <div className="wstars" role="radiogroup" aria-labelledby="journal-rating-label" title="Choose the selected rating again to clear it.">
        {ratings.map((rating) => (
          <button key={rating} type="button" role="radio" aria-checked={value === rating} aria-label={`${rating} of 5`} className={`tap wstar${value !== null && value >= rating ? ' is-on' : ''}`} onClick={() => onChange(value === rating ? null : rating)}>
            <Star isOn={value !== null && value >= rating} />
          </button>
        ))}
      </div>
    </>
  );
}

interface Draft {
  tags: string;
  notes: string;
  mistakes: string;
  playbookId: string;
  rating: number | null;
  isReviewed: boolean;
}

const draftOf = (trade: JournalTradeDetail): Draft => ({
  tags: trade.tags.join(', '),
  notes: trade.notes,
  mistakes: trade.mistakes.join(', '),
  playbookId: trade.playbookId ?? '',
  rating: trade.rating,
  isReviewed: true,
});

interface TradeReviewFormProps {
  tradeKey: string;
  playbooks: readonly Playbook[];
  onSaved: (trade: JournalTradeDetail) => void;
  onClose: () => void;
}

export function TradeReviewForm({ tradeKey, playbooks, onSaved, onClose }: TradeReviewFormProps) {
  const [trade, setTrade] = useState<JournalTradeDetail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const isLoaded = !!trade;

  useEffect(() => {
    if (isLoaded) formRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isLoaded]);

  useEffect(() => {
    let isCurrent = true;
    setTrade(null);
    setDraft(null);
    setError(null);
    setMessage(null);
    journaling.request('journaling.trade', { key: tradeKey })
      .then((detail) => { if (isCurrent) { setTrade(detail); setDraft(draftOf(detail)); } })
      .catch((reason: Error) => { if (isCurrent) setError(reason.message); });
    return () => { isCurrent = false; };
  }, [tradeKey]);

  if (!trade || !draft) {
    return (
      <div className="wreview" aria-busy={!error}>
        <div className="wcard-cap">Review</div>
        {error ? <Callout tone="bad" title="The trade did not load.">{error}</Callout> : <p className="wstep-detail">Loading the trade…</p>}
      </div>
    );
  }
  const set = (patch: Partial<Draft>) => { setDraft({ ...draft, ...patch }); setMessage(null); };
  const save = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await journaling.request('journaling.review', {
        key: trade.key,
        etag: trade.etag,
        review: { rating: draft.rating, tags: splitList(draft.tags), mistakes: splitList(draft.mistakes), playbookId: draft.playbookId || null, notes: draft.notes, reviewed: draft.isReviewed },
      });
      setTrade(saved);
      setMessage('Saved to Tradescribe');
      onSaved(saved);
    } catch (reason) { setError((reason as Error).message); }
    finally { setIsSaving(false); }
  };
  const isDirty = JSON.stringify(draftOf(trade)) !== JSON.stringify(draft);

  return (
    <form ref={formRef} className="wreview wrise" aria-label={`Review ${trade.symbol}`} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="wreview-top">
        <div className="wcard-cap">Review</div>
        {trade.url && <button type="button" className="plain tap wlink" onClick={() => openInJournal({ kind: 'trade', url: trade.url! })}>Open in Tradescribe</button>}
        <button type="button" className="row tap wlist-add" aria-label="Close review" title="Close review" onClick={onClose}><Glyph name="close" size={12} /></button>
      </div>
      <div className="wreview-name">
        {trade.symbol} {trade.direction} {trade.quantity}
        <VerifiedBadge source={trade.verifiedBy} />
        {trade.netPnl !== null && <span className={trade.netPnl < 0 ? 'is-down' : 'is-up'}>{formatPnl(trade.netPnl)}</span>}
      </div>
      <RatingField value={draft.rating} onChange={(rating) => set({ rating })} />
      <label className="wreview-label" htmlFor="journal-review-tags">Tags</label>
      <input id="journal-review-tags" className="plain fbox is-text is-full" value={draft.tags} placeholder="A+ setup, followed plan" onChange={(event) => set({ tags: event.target.value })} />
      <label className="wreview-label" htmlFor="journal-review-mistakes">Mistakes</label>
      <input id="journal-review-mistakes" className="plain fbox is-text is-full" value={draft.mistakes} placeholder="Early exit, moved stop" onChange={(event) => set({ mistakes: event.target.value })} />
      <label className="wreview-label" htmlFor="journal-review-playbook">Playbook</label>
      <select id="journal-review-playbook" className="plain fbox is-select is-full" value={draft.playbookId} onChange={(event) => set({ playbookId: event.target.value })}>
        <option value="">None</option>
        {playbooks.map((playbook) => <option key={playbook.id} value={playbook.id}>{playbook.name}</option>)}
        {draft.playbookId && !playbooks.some((playbook) => playbook.id === draft.playbookId) && <option value={draft.playbookId}>{draft.playbookId}</option>}
      </select>
      <label className="wreview-label" htmlFor="journal-review-note">Note</label>
      <textarea id="journal-review-note" className="plain wreview-note" value={draft.notes} placeholder="What would you do again, and what would you change?" onChange={(event) => set({ notes: event.target.value })} />
      <div className="wreview-check">
        <span>Mark as reviewed</span>
        <BigSwitch label="Mark as reviewed" size="small" isOn={draft.isReviewed} onChange={(isReviewed) => set({ isReviewed })} />
      </div>
      {error && <Callout tone="bad" title="Not saved.">{error}</Callout>}
      <div className="wreview-foot">
        <span className={`wreview-state${isDirty && !message ? ' is-warn' : ''}`} role="status">{message ?? (isDirty ? 'Not saved yet' : '')}</span>
        <button type="submit" className="pill is-primary tap" aria-disabled={isSaving}>{isSaving ? 'Saving…' : 'Save review'}</button>
      </div>
    </form>
  );
}
