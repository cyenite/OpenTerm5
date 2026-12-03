import { cursor } from '../lib/cursor';
import { formatPrice, formatTime } from '../lib/format';
import { useStore } from '../lib/store';
import { Panel } from './Panel';

export function DataWindow() {
  const state = useStore(cursor, (current) => current);
  const { bar, digits } = state;
  const rows: [string, string][] = bar
    ? [
        ['Date', formatTime(bar.time * 1000, state.hasSeconds).split(' ')[0]],
        ['Time', formatTime(bar.time * 1000, state.hasSeconds).split(' ')[1]],
        ['Open', formatPrice(bar.open, digits)],
        ['High', formatPrice(bar.high, digits)],
        ['Low', formatPrice(bar.low, digits)],
        ['Close', formatPrice(bar.close, digits)],
        ['Tick Volume', String(bar.volume)],
        ...state.values.map((value): [string, string] => [value.label, value.text]),
      ]
    : [];

  return (
    <Panel title="Data Window">
      <div className="scroll data-window">
        {state.symbol && <div className="cap popover-cap">{state.symbol}</div>}
        {rows.map(([label, value]) => <div key={label} className="kv"><span>{label}</span><span>{value}</span></div>)}
        {!bar && <p className="empty">Move the pointer over a chart to read the bar under it: date, open, high, low, close, volume and every indicator value.</p>}
      </div>
    </Panel>
  );
}
