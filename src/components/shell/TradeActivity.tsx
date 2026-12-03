import { useEffect, useState } from 'react';
import { session, type FinishedTrade } from '../../lib/session';
import { useStore } from '../../lib/store';
import { unknownOutcomes } from '../../lib/trade-outcome';
import { Glyph } from '../ui/Glyph';

const resultMs = 6000;

function formatElapsed(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

// Words first, code in brackets. A single request that was refused changed nothing; a batch may
// have done part of its work, so it only quotes the first refusal.
function describeResult(trade: FinishedTrade): string {
  const words = trade.comment || (trade.isSuccess ? 'done' : 'refused');
  const quoted = trade.retcode ? `${words} (${trade.retcode})` : words;
  return trade.isSuccess || trade.retcode === undefined ? quoted : `${quoted}. Nothing changed`;
}

// One line saying what was just sent to the broker and what came back. It shows in the same frame
// as the press and never reports an outcome the broker has not given.
export function TradeActivity() {
  const pending = useStore(session, (state) => state.pendingTrades);
  const last = useStore(session, (state) => state.lastTrade);
  const isAwaitingCheck = useStore(unknownOutcomes, (state) => !!last && state.requests.some((request) => request.id === last.id));
  const [, setTick] = useState(0);
  const isResultShown = !!last && (isAwaitingCheck || Date.now() - last.finishedAt < resultMs);
  const isActive = pending.length > 0 || isResultShown;

  useEffect(() => {
    if (!isActive) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 100);
    return () => clearInterval(timer);
  }, [isActive]);

  if (pending.length) {
    const [first] = pending;
    return (
      <div className="glass-s act trade-activity pop" role="status" aria-live="polite">
        <span className="busy" aria-hidden />
        <span>{first.label}{pending.length > 1 ? ` +${pending.length - 1}` : ''}</span>
        <span>awaiting broker · {formatElapsed(performance.now() - first.startedAt)}</span>
      </div>
    );
  }
  if (!last || !isResultShown) return null;
  if (last.isUnknown) {
    return (
      <div className="glass-s act trade-activity is-unknown" role="status" aria-live="polite" title={last.comment}>
        <span className="act-mark is-unknown"><Glyph name="warning" size={13} /></span>
        <span>{last.label}</span>
        <span>no answer after {formatElapsed(last.elapsedMs)}</span>
      </div>
    );
  }
  return (
    <div className="glass-s act trade-activity" role="status" aria-live="polite" title={last.comment}>
      <span className={`act-mark ${last.isSuccess ? 'is-done' : 'is-failed'}`}><Glyph name={last.isSuccess ? 'check' : 'close'} size={13} /></span>
      <span>{last.label}</span>
      <span>{describeResult(last)} · {formatElapsed(last.elapsedMs)}</span>
    </div>
  );
}
