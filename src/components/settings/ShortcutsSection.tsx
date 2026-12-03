import { Fragment, useMemo, useState } from 'react';
import { pages } from '../../lib/workspace';
import { useMenus, type MenuItem } from '../MenuBar';

interface Shortcut {
  readonly keys: readonly string[];
  readonly action: string;
}

interface ShortcutGroup {
  readonly name: string;
  readonly items: readonly Shortcut[];
}

// Keys a focused chart handles itself, which no menu lists (docs/user-guide/keyboard-shortcuts.md).
const chartKeys: readonly Shortcut[] = [
  { keys: ['Ctrl+Z', 'Ctrl+Y'], action: 'Undo and redo changes to drawings and indicators' },
  { keys: ['Ctrl+C', 'Ctrl+V'], action: 'Copy and paste the selected drawings' },
  { keys: ['Delete'], action: 'Remove the selected drawings' },
  { keys: ['Ctrl+Up', 'Ctrl+Down'], action: 'Zoom the chart in and out' },
  { keys: ['Left', 'Right'], action: 'Scroll one bar; with Ctrl or Alt, ten bars' },
  { keys: ['Shift+Left', 'Shift+Right'], action: 'Scroll to the first loaded bar, or back to the latest' },
  { keys: ['Home'], action: 'Scroll to the first loaded bar' },
  { keys: ['Escape'], action: 'Cancel the current tool or drawing' },
  { keys: ['Alt+T', 'Alt+H', 'Alt+J'], action: 'Trend line, horizontal line, horizontal ray' },
  { keys: ['Alt+V', 'Alt+C', 'Alt+F'], action: 'Vertical line, cross line, Fibonacci retracement' },
  { keys: ['Alt+R'], action: 'Reset the chart view' },
  { keys: ['Alt+I'], action: 'Invert the price scale' },
  { keys: ['Alt+L', 'Alt+P'], action: 'Logarithmic and percent price scale' },
  { keys: ['Shift+Right'], action: 'Bar replay: step forward' },
  { keys: ['Shift+Down'], action: 'Bar replay: play or pause' },
  { keys: ['15, 4h, 1D', 'Enter'], action: 'Type a timeframe, then Enter, to switch the chart to it' },
  { keys: ['A to Z'], action: 'Type a letter to search for a symbol for the chart' },
];

// Every menu command that has a shortcut, read from the same list the command palette uses, so
// this sheet cannot drift from what the keys do.
function withShortcuts(items: readonly MenuItem[], path: readonly string[]): Shortcut[] {
  return items.flatMap((item): Shortcut[] => {
    if (item.isSeparator) return [];
    const label = item.label.replace(/(\.\.\.|…)$/, '');
    if (item.items) return withShortcuts(item.items, [...path, label]);
    return item.shortcut ? [{ keys: [item.shortcut], action: [...path, label].join(': ') }] : [];
  });
}

interface KeyChordProps {
  chord: string;
}

function KeyChord({ chord }: KeyChordProps) {
  const parts = chord === '+' ? ['+'] : chord.split('+');
  return <span className="st-chord">{parts.map((part, index) => <kbd key={index} className="kbd">{part}</kbd>)}</span>;
}

export function ShortcutsSection() {
  const menus = useMenus();
  const [query, setQuery] = useState('');
  const groups = useMemo<ShortcutGroup[]>(() => [
    { name: 'Pages', items: pages.map((page) => ({ keys: [page.shortcut], action: page.label })) },
    ...menus.map((menu) => ({ name: menu.label, items: withShortcuts(menu.items, []) })),
    { name: 'On a chart (click it first)', items: chartKeys },
  ], [menus]);
  const needle = query.trim().toLowerCase();
  const shown = groups
    .map((group) => ({ ...group, items: needle ? group.items.filter((item) => `${group.name} ${item.action} ${item.keys.join(' ')}`.toLowerCase().includes(needle)) : group.items }))
    .filter((group) => group.items.length > 0);
  return (
    <>
      <h2 className="settings-title">Shortcuts</h2>
      <p className="settings-lead">Every keyboard shortcut. On macOS, use Cmd where this says Ctrl. Shortcuts wait while you type in a text field. Ctrl K finds any command by name.</p>
      <div className="settings-stack">
        <input className="st-inp plain" type="search" aria-label="Filter shortcuts" placeholder="Filter by action or key" value={query} onChange={(event) => setQuery(event.target.value)} />
        {shown.map((group) => (
          <section key={group.name} className="card st-pad" aria-label={group.name}>
            <div className="st-ttl">{group.name}</div>
            <div className="st-keys">
              {group.items.map((item) => (
                <div key={`${item.action} ${item.keys.join(' ')}`} className="st-key-row">
                  <span>{item.action}</span>
                  <span>{item.keys.map((chord, index) => <Fragment key={chord}>{index > 0 && <i>,</i>}<KeyChord chord={chord} /></Fragment>)}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
        {!shown.length && <p className="st-hint">No shortcut matches "{query.trim()}".</p>}
      </div>
    </>
  );
}
