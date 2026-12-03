import type { OrderTypeKey } from '../../../shared/protocol';

export const maxSweep = 40;

// A buy below the ask waits as a limit, above it as a stop; a sell mirrors that around the bid.
export function pendingType(side: 'buy' | 'sell', entry: number, quote: { readonly bid: number; readonly ask: number }): OrderTypeKey {
  if (side === 'buy') return entry < quote.ask ? 'buyLimit' : 'buyStop';
  return entry > quote.bid ? 'sellLimit' : 'sellStop';
}

// Every combination of the swept values, capped so a sweep stays a few seconds long.
export function combinations(sweep: Readonly<Record<string, readonly unknown[]>>): Record<string, unknown>[] {
  let combos: Record<string, unknown>[] = [{}];
  for (const [key, values] of Object.entries(sweep)) {
    if (!values.length) continue;
    combos = combos.flatMap((combo) => values.map((value) => ({ ...combo, [key]: value })));
    if (combos.length > maxSweep) throw new Error(`The sweep has more than ${maxSweep} combinations; test fewer values.`);
  }
  return combos;
}
