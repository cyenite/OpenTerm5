import { useEffect, useRef } from 'react';
import { answerConfirm, confirmStore } from '../../lib/confirm';
import { useStore } from '../../lib/store';

// Asked before an action that sends several orders at once or removes something for good. The
// safe answer has the focus and Escape gives it; focus goes back to where it was.
export function ConfirmHost() {
  const request = useStore(confirmStore, (state) => state.queue[0] ?? null);
  const keep = useRef<HTMLButtonElement>(null);
  const id = request?.id;

  useEffect(() => {
    if (id === undefined) return;
    const previous = document.activeElement as HTMLElement | null;
    keep.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      answerConfirm(id, false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, [id]);

  if (!request) return null;
  return (
    <div className="scrim confirm-scrim">
      <div className="glass sheetc pop" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
        <h2 id="confirm-title">{request.title}</h2>
        <p id="confirm-body">{request.body}</p>
        {!!request.rows?.length && (
          <div className="list scroll">
            {request.rows.map((row, index) => <div key={index} className="kv"><span>{row.label}</span><span className={row.tone ? `is-${row.tone}` : undefined}>{row.value}</span></div>)}
          </div>
        )}
        <div className="acts">
          <button ref={keep} type="button" className="pill tap" onClick={() => answerConfirm(request.id, false)}>{request.keepLabel}</button>
          <button type="button" className={`tap ${request.isDanger ? 'is-danger' : 'is-go'}`} onClick={() => answerConfirm(request.id, true)}>{request.goLabel}</button>
        </div>
      </div>
    </div>
  );
}
