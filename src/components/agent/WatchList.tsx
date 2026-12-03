import { useStore } from '../../lib/store';
import { removeWatch, watchStore } from '../../lib/watch/run-watches';
import { Glyph } from '../ui/Glyph';

// The watches the agent set on the running backtest: what each waits for, on which closes, until
// when. The user can take one off; the agent hears of it when it next wakes.
export function WatchList() {
  const watches = useStore(watchStore, (state) => state.watches);
  return (
    <section className="agent-view" aria-label="Watches">
      {!watches.length && <p className="agent-view-empty">No watches yet. During a run the agent sets conditions here, and the app wakes it only when one comes true.</p>}
      {watches.map((watch) => (
        <div key={watch.id} className="row agent-watch">
          <span className="agent-watch-text">
            <span className="agent-watch-name"><b>{watch.id}</b> {watch.name}</span>
            <code>{watch.when}</code>
            <span className="agent-watch-meta">{watch.on} closes{watch.expires ? ` · until ${watch.expires}` : ''}{watch.isRepeating ? ' · repeats' : ''}</span>
          </span>
          <button type="button" className="tbtn tap agent-watch-stop" aria-label={`Stop watching ${watch.name}`} title="Stop watching. The agent hears of it at its next wake." onClick={() => removeWatch(watch.id)}><Glyph name="close" size={12} /></button>
        </div>
      ))}
    </section>
  );
}
