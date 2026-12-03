import { Store } from './store';

export interface ConfirmRow {
  readonly label: string;
  readonly value: string;
  readonly tone?: 'profit' | 'loss';
}

export interface ConfirmRequest {
  // The action with its count: "Close 5 positions?".
  readonly title: string;
  // What is sent, and what stays as it is.
  readonly body: string;
  // Every item the action touches, with its own figure.
  readonly rows?: readonly ConfirmRow[];
  // The safe button names the outcome ("Keep them open") and has the focus.
  readonly keepLabel: string;
  // The other repeats the verb ("Close 5 positions").
  readonly goLabel: string;
  readonly isDanger?: boolean;
}

interface Pending extends ConfirmRequest {
  readonly id: number;
  readonly resolve: (isConfirmed: boolean) => void;
}

// The question asked before an action that sends several orders at once or removes something
// that cannot be brought back. One at a time; a second request waits for the first.
export const confirmStore = new Store<{ queue: readonly Pending[] }>({ queue: [] });

let count = 0;

export function confirmAction(request: ConfirmRequest): Promise<boolean> {
  return new Promise((resolve) => confirmStore.set((state) => ({ queue: [...state.queue, { ...request, id: ++count, resolve }] })));
}

export function answerConfirm(id: number, isConfirmed: boolean): void {
  const pending = confirmStore.get().queue.find((item) => item.id === id);
  if (!pending) return;
  confirmStore.set((state) => ({ queue: state.queue.filter((item) => item.id !== id) }));
  pending.resolve(isConfirmed);
}
