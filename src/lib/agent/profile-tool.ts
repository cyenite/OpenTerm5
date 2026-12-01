import { intradayArchiveTimeframes } from '../../../shared/bar-archive';
import { archivedRef } from './archive-tape';
import { runStudy } from './study-client';
import { chartFor, fail, type Args } from './tool-support';

export function studySymbol(args: Args): string {
  if (args.symbol === undefined) return chartFor(args).symbol;
  return typeof args.symbol === 'string' && args.symbol.trim() ? args.symbol.trim() : fail('symbol must be a symbol name.');
}

export function studyTimeframe(args: Args) {
  if (args.timeframe === undefined) return 'M5';
  return intradayArchiveTimeframes.find((candidate) => candidate === args.timeframe) ?? fail(`timeframe must be one of ${intradayArchiveTimeframes.join(', ')}.`);
}

// pair_profile: how a market has behaved over the broker history the bar archive keeps.
export async function pairProfileTool(args: Args) {
  const symbol = studySymbol(args);
  const timeframe = studyTimeframe(args);
  const { server, ref } = await archivedRef(symbol, timeframe);
  return { symbol, timeframe, server, ...(await runStudy({ kind: 'profile', base: ref })) };
}
