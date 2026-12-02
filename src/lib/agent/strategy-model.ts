import { isChartTimeframe, timeframeSeconds, type ChartTimeframe } from '../mt5-timeframes';
import { formatChartTime, parseChartTime } from './chart-tools-model';

// The strategy card: a described or fetched strategy as rules, each part clear or open, approved by
// the user before any run; and the run setup the agent proposes for it.

// Declaration order is the order the card lists them in.
export const strategyParts = [
  { key: 'markets', label: 'Markets' },
  { key: 'timeframes', label: 'Timeframes' },
  { key: 'sessions', label: 'Sessions' },
  { key: 'bias', label: 'Bias' },
  { key: 'setup', label: 'Setup' },
  { key: 'trigger', label: 'Trigger' },
  { key: 'entry', label: 'Entry' },
  { key: 'stop', label: 'Stop' },
  { key: 'targets', label: 'Targets' },
  { key: 'management', label: 'Management' },
  { key: 'noTrade', label: 'No trade' },
  { key: 'risk', label: 'Risk' },
] as const;

export type StrategyPart = (typeof strategyParts)[number]['key'];

export class StrategyError extends Error {}

export interface StrategyRule {
  readonly part: StrategyPart;
  readonly rule: string;
  readonly when: string | null;
  // What the source leaves open; null once clear.
  readonly question: string | null;
  // The user rewrote it in the card, which settles any question.
  readonly isEdited: boolean;
}

export interface StrategyCard {
  readonly name: string;
  readonly rules: readonly StrategyRule[];
  readonly source: string | null;
  readonly savedAt: number;
  readonly isApproved: boolean;
}

export interface RunSetup {
  readonly to: number;
  readonly from: number;
  readonly focus: ChartTimeframe;
  readonly budget: number;
  readonly symbol: string;
  readonly context: readonly ChartTimeframe[];
  readonly riskPercent: number;
  readonly wakesPerDay: number;
}

// What a wake has cost in this app's live runs (about $0.08 to $0.26), for the setup card's estimate.
export const WAKE_COST = 0.15;

const DAY_MS = 86_400_000;
const WAKE_SECONDS = 20;
const CLEAR_BARS_PER_SECOND = 6;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const partOf = (value: unknown) => strategyParts.find((part) => part.key === text(value))?.key ?? null;
const partIndex = (part: StrategyPart) => strategyParts.findIndex((candidate) => candidate.key === part);

export const isOpen = (rule: StrategyRule) => rule.question !== null && !rule.isEdited;
export const openPoints = (card: StrategyCard) => card.rules.filter(isOpen);
export const partLabel = (part: StrategyPart) => strategyParts[partIndex(part)].label;

export function parseStrategy(args: Readonly<Record<string, unknown>>, savedAt: number): StrategyCard {
  const name = text(args.name) || (() => { throw new StrategyError('name is a short title for the strategy.'); })();
  const parts = Array.isArray(args.parts) ? args.parts : [];
  if (!parts.length) throw new StrategyError('parts lists the rules, each with part and rule.');
  const rules = parts.map((item, index): StrategyRule => {
    const fields = (item ?? {}) as Record<string, unknown>;
    const part = partOf(fields.part) ?? (() => { throw new StrategyError(`parts[${index}].part must be one of ${strategyParts.map((candidate) => candidate.key).join(', ')}.`); })();
    const rule = text(fields.rule) || (() => { throw new StrategyError(`parts[${index}].rule is the rule in words.`); })();
    return { part, rule, when: text(fields.when) || null, question: text(fields.question) || null, isEdited: false };
  });
  return { name, rules: [...rules].sort((first, second) => partIndex(first.part) - partIndex(second.part)), source: text(args.source) || null, savedAt, isApproved: false };
}

export function editRule(card: StrategyCard, index: number, rule: string): StrategyCard {
  const wording = rule.trim();
  if (!wording || !card.rules[index]) return card;
  return { ...card, isApproved: false, rules: card.rules.map((current, at) => (at === index ? { ...current, rule: wording, isEdited: true } : current)) };
}

export function approve(card: StrategyCard): StrategyCard {
  if (openPoints(card).length) throw new StrategyError('Every open point must be settled before the rules are approved.');
  return { ...card, isApproved: true };
}

// The approved rules as the agent receives them when the run is ready.
export function strategyText(card: StrategyCard): string {
  const lines = card.rules.map((rule) => `- ${partLabel(rule.part)}: ${rule.rule}${rule.when ? ` [${rule.when}]` : ''}${rule.isEdited ? ' (written by the user)' : ''}`);
  return `${card.name}${card.source ? ` (from ${card.source})` : ''}\n${lines.join('\n')}`;
}

export function parseSetup(args: Readonly<Record<string, unknown>>, chart: { symbol: string; timeframe: ChartTimeframe }): RunSetup {
  const from = parseChartTime(args.from) ?? (() => { throw new StrategyError('from is the first day of the run, "YYYY-MM-DD".'); })();
  const last = parseChartTime(args.to) ?? (() => { throw new StrategyError('to is the last day of the run, "YYYY-MM-DD".'); })();
  // A day without a time is the whole day: "to 2024-10-11" runs through Friday.
  const to = typeof args.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.to.trim()) ? last + DAY_MS : last;
  if (to <= from) throw new StrategyError('to must be after from.');
  const focus = args.focus === undefined ? chart.timeframe : isChartTimeframe(args.focus) ? args.focus : (() => { throw new StrategyError(`focus "${String(args.focus)}" is not a timeframe such as M15 or H1.`); })();
  const context = (Array.isArray(args.context) ? args.context : []).filter(isChartTimeframe).filter((timeframe) => timeframe !== focus).slice(0, 3);
  const number = (value: unknown, fallback: number, low: number, high: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);
  return {
    to,
    from,
    focus,
    budget: number(args.budget, 3, 0.1, 1000),
    symbol: text(args.symbol) || chart.symbol,
    context,
    riskPercent: number(args.riskPercent, 0.5, 0.01, 10),
    wakesPerDay: number(args.wakesPerDay, 1, 0.1, 20),
  };
}

// Monday to Friday from the day of from up to to.
export function tradingDays(from: number, to: number): number {
  let days = 0;
  for (let day = Math.floor(from / DAY_MS) * DAY_MS; day < to; day += DAY_MS) {
    const weekday = new Date(day).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days++;
  }
  return days;
}

export interface SetupEstimate {
  readonly cost: number;
  readonly wakes: number;
  readonly minutes: number;
  readonly tradingDays: number;
}

// What a run is likely to take: the agent's wakes a day over the trading days at the cost a wake has
// run at so far, and the replay at its waiting pace plus about 20 seconds a wake.
export function setupEstimate(setup: RunSetup, costPerWake: number): SetupEstimate {
  const days = tradingDays(setup.from, setup.to);
  const wakes = Math.max(1, Math.round(days * setup.wakesPerDay));
  const bars = days * DAY_MS / 1000 / timeframeSeconds(setup.focus);
  return { cost: wakes * costPerWake, wakes, minutes: Math.ceil((bars / CLEAR_BARS_PER_SECOND + wakes * WAKE_SECONDS) / 60), tradingDays: days };
}

export function periodLabel(setup: RunSetup): string {
  return `${formatChartTime(setup.from).slice(0, 10)} to ${formatChartTime(setup.to - 1).slice(0, 10)}`;
}
