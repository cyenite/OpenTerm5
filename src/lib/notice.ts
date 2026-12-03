import { Store } from './store';

export interface Notice {
  readonly id: number;
  readonly text: string;
  readonly undo?: () => void;
}

// One short confirmation over the chart, with Undo where the action can be taken back.
export const notice = new Store<{ current: Notice | null }>({ current: null });

const shownMs = 8000;
let count = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function showNotice(text: string, undo?: () => void): void {
  const current = { id: ++count, text, undo };
  clearTimeout(timer);
  notice.set({ current });
  timer = setTimeout(() => { if (notice.get().current?.id === current.id) notice.set({ current: null }); }, shownMs);
}

export function dismissNotice(): void {
  clearTimeout(timer);
  notice.set({ current: null });
}
