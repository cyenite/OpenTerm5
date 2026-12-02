import { useState } from 'react';
import { useStore } from '../../lib/store';
import { removeWatch, watchStore } from '../../lib/watch/run-watches';
import { Icon } from '../ui/Icon';

// The watches the agent set on the running backtest: what each waits for, on which closes, until
// when. The user can take one off; the agent hears of it when it next wakes.
export function WatchList() {
  const watches = useStore(watchStore, (state) => state.watches);
  const [isOpen, setIsOpen] = useState(true);
  if (!watches.length) return null;
  return (
    <section className={`agent-watches${isOpen ? ' is-open' : ''}`} aria-label="Watches">
      <button type="button" className="agent-watches-head" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <span className="agent-watches-pulse" aria-hidden />
        <span>Watching</span>
        <span className="agent-watches-count">{watches.length}</span>
        <Icon name="chevron" size={12} />
      </button>
      {isOpen && (
        <ul>
          {watches.map((watch) => (
            <li key={watch.id}>
              <div className="agent-watch-text">
                <span className="agent-watch-name"><b>{watch.id}</b> {watch.name}</span>
                <code>{watch.when}</code>
                <span className="agent-watch-meta">{watch.on} closes{watch.expires ? ` · until ${watch.expires}` : ''}{watch.isRepeating ? ' · repeats' : ''}</span>
              </div>
              <button type="button" className="agent-icon-button" aria-label={`Stop watching ${watch.name}`} title="Stop watching" onClick={() => removeWatch(watch.id)}><Icon name="close" size={13} /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
