import { Store } from './store';

// What each row of a list shows, chosen by the person and kept per kind of list on this computer.
// The name and the one number a row exists for are always shown and have no switch here.
export const listOptions = {
  positions: [
    { key: 'bar', label: 'Progress from stop to target', isOn: true },
    { key: 'levels', label: 'Stop and target prices', isOn: true },
    { key: 'prices', label: 'Entry and current price', isOn: true },
    { key: 'pips', label: 'Result in pips', isOn: false },
    { key: 'r', label: 'Result in R', isOn: true },
    { key: 'ticket', label: 'Ticket and open time', isOn: false },
    { key: 'swap', label: 'Swap', isOn: false },
    { key: 'comment', label: 'Comment', isOn: false },
  ],
  history: [
    { key: 'ticket', label: 'Deal and order numbers', isOn: false },
    { key: 'costs', label: 'Commission and swap', isOn: true },
    { key: 'comment', label: 'Comment', isOn: false },
  ],
  watch: [
    { key: 'name', label: 'Name under the symbol', isOn: true },
    { key: 'spark', label: 'Sparkline', isOn: true },
    { key: 'change', label: 'Change today', isOn: true },
    { key: 'spread', label: 'Spread', isOn: false },
    { key: 'ask', label: 'Ask', isOn: false },
    { key: 'time', label: 'Time of the last quote', isOn: false },
    { key: 'range', label: "Place in today's range", isOn: false },
    { key: 'compact', label: 'Compact rows', isOn: false },
  ],
} as const;

export type ListKind = keyof typeof listOptions;
export type ListOptionKey<K extends ListKind> = (typeof listOptions)[K][number]['key'];
type Choices = { readonly [K in ListKind]: Readonly<Record<string, boolean>> };

const storageKey = 'openterm.list-options.v1';

const defaults = (): Choices => Object.fromEntries(Object.entries(listOptions).map(([kind, options]) => [kind, Object.fromEntries(options.map((option) => [option.key, option.isOn]))])) as Choices;

function load(): Choices {
  const base = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<Record<ListKind, Record<string, unknown>>> | null;
    if (!saved) return base;
    return Object.fromEntries(Object.entries(base).map(([kind, choices]) => [kind, Object.fromEntries(Object.entries(choices).map(([key, isOn]) => [key, typeof saved[kind as ListKind]?.[key] === 'boolean' ? saved[kind as ListKind]![key] as boolean : isOn]))])) as Choices;
  } catch {
    return base;
  }
}

export const listChoices = new Store<Choices>(load());

listChoices.subscribe(() => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(listChoices.get()));
  } catch {
    // The choices are a convenience; the lists work without storage.
  }
});

export function setListOption<K extends ListKind>(kind: K, key: ListOptionKey<K>, isOn: boolean): void {
  listChoices.set((state) => ({ [kind]: { ...state[kind], [key]: isOn } }) as Partial<Choices>);
}

export function resetListOptions(kind: ListKind): void {
  listChoices.set({ [kind]: defaults()[kind] } as Partial<Choices>);
}
