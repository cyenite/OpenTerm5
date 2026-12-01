import { archivedRef } from './archive-tape';
import { studySymbol, studyTimeframe } from './profile-tool';
import { runStudy } from './study-client';
import type { Args } from './tool-support';

// day_shapes: the kinds of day a market has, and how well the day's kind can be called early.
export async function dayShapesTool(args: Args) {
  const symbol = studySymbol(args);
  const timeframe = studyTimeframe(args);
  const { server, ref } = await archivedRef(symbol, timeframe);
  return { symbol, timeframe, server, ...(await runStudy({ kind: 'shapes', base: ref })) };
}
