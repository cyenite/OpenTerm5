import { dismissNotices, journalingStore, reviewClosedTrade } from '../../lib/journaling';
import { formatPnl } from '../../lib/journaling-model';
import { useStore } from '../../lib/store';
import { Glyph } from '../ui/Glyph';

// Shown when a sync reports trades that just closed, like the price alert notice: it never takes
// focus or blocks the terminal.
export function JournalingNotice() {
  const notices = useStore(journalingStore, (state) => state.notices);
  const [latest] = notices;
  if (!latest) return null;
  const more = notices.length - 1;
  return (
    <aside className="glass-s notice-chip pop toast-chip is-journal" role="status" aria-live="polite">
      <Glyph name="journal" size={13} />
      <span>Trade closed{more > 0 ? `, ${more} more to review on the Journal page` : ''}</span>
      <button type="button" className="pill is-primary tap" onClick={() => reviewClosedTrade(latest)}>Review {latest.symbol} {formatPnl(latest.netPnl)}</button>
      <button type="button" className="tbtn tap icon-button" aria-label="Dismiss closed trade notice" title="Dismiss" onClick={dismissNotices}><Glyph name="close" size={12} /></button>
    </aside>
  );
}
