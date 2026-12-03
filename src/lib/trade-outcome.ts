import { formatClock } from './format';
import { log, session, type FinishedTrade } from './session';
import { Store } from './store';

export interface UnknownRequest {
  readonly id: number;
  readonly label: string;
  readonly sentAt: number;
  readonly waitedMs: number;
}

// Requests whose answer never came. They stay until the person says they have checked; nothing
// here sends anything again.
export const unknownOutcomes = new Store<{ requests: readonly UnknownRequest[] }>({ requests: [] });

export function dismissUnknownOutcomes(): void {
  unknownOutcomes.set({ requests: [] });
}

function onFinished(trade: FinishedTrade): void {
  const { requests } = unknownOutcomes.get();
  const isListed = requests.some((request) => request.id === trade.id);
  if (trade.isUnknown && !isListed) {
    unknownOutcomes.set({ requests: [...requests, { id: trade.id, label: trade.label, sentAt: trade.startedAt, waitedMs: trade.elapsedMs }] });
    log(`"${trade.label}" sent at ${formatClock(trade.startedAt)}: no answer after ${(trade.elapsedMs / 1000).toFixed(1)} s. Its outcome is unknown and it was not sent again.`, 'Trades');
  } else if (!trade.isUnknown && isListed) {
    unknownOutcomes.set({ requests: requests.filter((request) => request.id !== trade.id) });
  }
}

let last: FinishedTrade | null = null;
session.subscribe(() => {
  const trade = session.get().lastTrade;
  if (!trade || trade === last) return;
  last = trade;
  onFinished(trade);
});
