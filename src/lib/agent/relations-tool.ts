import { archivedRef, pairRefs, symbolSpec } from './archive-tape';
import { studySymbol, studyTimeframe } from './profile-tool';
import { runStudy } from './study-client';
import type { Args } from './tool-support';

// market_relations: how a market moves with every other market in the bar archive.
export async function marketRelationsTool(args: Args) {
  const symbol = studySymbol(args);
  const timeframe = studyTimeframe(args);
  const { server, ref, refs } = await archivedRef(symbol, timeframe);
  const spec = await symbolSpec(symbol);
  const others = refs.filter((candidate) => candidate.symbol !== symbol);
  const currencies = spec ? { base: spec.currencyBase, quote: spec.currencyProfit } : null;
  return { symbol, timeframe, server, ...(await runStudy({ kind: 'relations', base: ref, others, pairs: currencies ? await pairRefs(refs) : [], currencies })) };
}
