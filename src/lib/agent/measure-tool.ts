import { terminal } from '../session';
import { MAX_HOLD_DAYS } from '../../../shared/study';
import type { MeasureRequest } from '../study/measure';
import { MAX_MODIFIERS } from '../study/modifiers';
import { isNameable, namedSymbols } from '../study/peers';
import { archivedRef, pairRefs, symbolSpec } from './archive-tape';
import { studySymbol, studyTimeframe } from './profile-tool';
import { runStudy } from './study-client';
import { fail, type Args } from './tool-support';

const MAX_MINED_PEERS = 4;
const MAX_POOLED = 12;

// Spread and commission per trade, in price. A floating spread reads 0 in the symbol's details, so
// the live quote is used unless the agent passes the account's own cost.
export async function tradeCost(symbol: string, costPoints: unknown): Promise<{ cost: number; note: string }> {
  const spec = await symbolSpec(symbol);
  const point = spec ? spec.point || 10 ** -spec.digits : 0;
  if (costPoints !== undefined) {
    if (typeof costPoints !== 'number' || !(costPoints >= 0)) fail('costPoints must be a number of points, 0 or more.');
    return { cost: costPoints * point, note: `${costPoints} points per trade, as given` };
  }
  const quote = await terminal.request('symbols.quote', { symbol }).catch(() => null);
  const spread = quote && point ? Math.max(0, Math.round((quote.ask - quote.bid) / point)) : (spec?.spread ?? 0);
  return { cost: spread * point, note: `${spread} points per trade, the ${quote ? 'live' : 'listed'} spread; commission is not included unless passed as costPoints` };
}

const optionalText = (value: unknown, name: string): string | null => {
  if (value === undefined || value === null || value === '') return null;
  return typeof value === 'string' ? value : fail(`${name} must be text.`);
};

// A day trade's question keeps the form it had before trades could be held, so its earlier tests still count.
const questionOf = (timeframe: string, request: MeasureRequest) => JSON.stringify([timeframe, request.when, request.then, request.side, request.stop, request.target, ...(request.holdDays ? [request.holdDays] : [])]);

export function holdDaysOf(args: Args): number {
  if (args.holdDays === undefined) return 0;
  const days = args.holdDays;
  return typeof days === 'number' && Number.isInteger(days) && days >= 0 && days <= MAX_HOLD_DAYS ? days : fail(`holdDays is a whole number of trading days a trade may be held after the day it enters, from 0 (a day trade, the default) to ${MAX_HOLD_DAYS}.`);
}

// The request, the series it names (other markets, and the major pairs when it asks for strength) and
// where its tests are logged.
export async function measureJob(args: Args, extra: readonly string[]) {
  const symbol = studySymbol(args);
  const timeframe = studyTimeframe(args);
  const when = optionalText(args.when, 'when') ?? fail('when is required: a condition known at the bar, such as "phase == london and low < asia.low".');
  const side = args.side === undefined ? null : args.side === 'long' || args.side === 'short' ? args.side : fail('side must be "long" or "short".');
  const { cost, note } = side ? await tradeCost(symbol, args.costPoints) : { cost: 0, note: '' };
  const request: MeasureRequest = { when, then: optionalText(args.then, 'then'), side, stop: optionalText(args.stop, 'stop'), target: optionalText(args.target, 'target'), cost, holdDays: holdDaysOf(args) };
  const { server, ref, refs } = await archivedRef(symbol, timeframe);
  const sources = [request.when, request.then, request.stop, request.target, ...extra];
  const named = namedSymbols(sources, refs.filter((candidate) => candidate.symbol !== symbol && isNameable(candidate.symbol)).map((candidate) => candidate.symbol));
  const peers = refs.filter((candidate) => named.includes(candidate.symbol));
  const pairs = sources.some((source) => source?.includes('strength.')) ? await pairRefs(refs) : [];
  return { symbol, timeframe, server, note, request, job: { base: ref, market: `${server}|${symbol}`, question: questionOf(timeframe, request), request, peers, pairs } };
}

// study_measure: how often a condition happens on the archived history, what follows it and how a
// trade on it would have done.
export async function studyMeasureTool(args: Args) {
  const { symbol, timeframe, server, note, request, job } = await measureJob(args, []);
  return { symbol, timeframe, server, ...(await runStudy({ kind: 'measure', ...job })), ...(request.side ? { cost: note } : {}) };
}

// study_modifiers: one setup against many filters (other markets, structure, strength, time), each
// with and without, judged among every test on the market.
export async function studyModifiersTool(args: Args) {
  const modifiers = Array.isArray(args.modifiers) && args.modifiers.length && args.modifiers.every((modifier) => typeof modifier === 'string' && modifier.trim()) ? args.modifiers.map((modifier: string) => modifier.trim()) : fail(`modifiers must be a list of conditions, up to ${MAX_MODIFIERS}.`);
  const { symbol, timeframe, server, note, request, job } = await measureJob(args, modifiers);
  return { symbol, timeframe, server, ...(await runStudy({ kind: 'modifiers', ...job, modifiers })), ...(request.side ? { cost: note } : {}) };
}

// study_mine: searches scaled features of this market, its currencies' strength and the related markets
// named for filters that change a setup's outcome, counting every split it tries as a test.
export async function studyMineTool(args: Args) {
  const named = args.peers === undefined ? [] : Array.isArray(args.peers) && args.peers.every((peer) => typeof peer === 'string' && isNameable(peer)) ? args.peers as string[] : fail('peers must be a list of symbols, such as ["GBPUSD", "USDCHF"].');
  if (named.length > MAX_MINED_PEERS) fail(`Name up to ${MAX_MINED_PEERS} related markets.`);
  const { symbol, timeframe, server, note, request, job } = await measureJob(args, []);
  const { refs } = await archivedRef(symbol, timeframe);
  const peers = refs.filter((candidate) => named.includes(candidate.symbol) && candidate.symbol !== symbol);
  const missing = named.filter((peer) => !peers.some((candidate) => candidate.symbol === peer));
  if (missing.length) fail(`${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not in the bar archive at ${timeframe}.`);
  const spec = await symbolSpec(symbol);
  const pairs = spec?.currencyBase && spec.currencyProfit ? await pairRefs(refs) : [];
  const currencies = spec && pairs.length >= 3 ? [spec.currencyBase, spec.currencyProfit] : [];
  return { symbol, timeframe, server, ...(await runStudy({ kind: 'mine', ...job, peers, pairs, currencies })), ...(request.side ? { cost: note } : {}) };
}

// study_pool: the same setup on a family of markets, each with its own value and its value pulled toward
// the family's when they do not differ beyond chance.
export async function studyPoolTool(args: Args) {
  const symbols = Array.isArray(args.symbols) && args.symbols.length >= 2 && args.symbols.length <= MAX_POOLED && args.symbols.every((symbol) => typeof symbol === 'string' && symbol.trim()) ? [...new Set((args.symbols as string[]).map((symbol) => symbol.trim()))] : fail(`symbols must list 2 to ${MAX_POOLED} markets in the bar archive.`);
  const timeframe = studyTimeframe(args);
  const when = optionalText(args.when, 'when') ?? fail('when is required.');
  const side = args.side === undefined ? null : args.side === 'long' || args.side === 'short' ? args.side : fail('side must be "long" or "short".');
  const request: MeasureRequest = { when, then: optionalText(args.then, 'then'), side, stop: optionalText(args.stop, 'stop'), target: optionalText(args.target, 'target'), cost: 0, holdDays: holdDaysOf(args) };
  const items = [];
  for (const symbol of symbols) {
    const { server, ref } = await archivedRef(symbol, timeframe);
    const { cost } = side ? await tradeCost(symbol, args.costPoints) : { cost: 0 };
    items.push({ base: ref, cost, market: `${server}|${symbol}`, question: questionOf(timeframe, request) });
  }
  return { symbols, timeframe, ...(await runStudy({ kind: 'pool', request, items })) };
}

