import { dismissNotice, notice } from '../../lib/notice';
import { useStore } from '../../lib/store';
import { Icon } from '../ui/Icon';

// A confirmation that offers Undo for the things that do not ask first.
export function NoticeChip() {
  const current = useStore(notice, (state) => state.current);
  if (!current) return null;
  return (
    <div key={current.id} className="glass-s notice-chip pop" role="status">
      <Icon name="check" size={13} />
      <span>{current.text}</span>
      {current.undo && <button type="button" className="pill tap" onClick={() => { current.undo?.(); dismissNotice(); }}>Undo</button>}
      <button type="button" className="tbtn tap icon-button" aria-label="Dismiss" onClick={dismissNotice}><Icon name="close" size={12} /></button>
    </div>
  );
}
