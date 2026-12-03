import { namedZoneOffsetMs } from '../../../shared/trading-day';

// Demo trading: a strategy card's run traded live on a demo account by the same wake engine as a
// backtest, within limits the user sets. Real accounts are refused outright, at the start and at every
// order. Stops never widen, nothing new opens late on Friday, everything is flat before the weekend,
// and every order, change, close and refusal is journaled. Carried over from the earlier agent
// trader's guard (.docs/research/removed/electron_agent-trader.ts.txt).

// Declaration order is the order the limits are shown in.
export const demoLimits = [
  { key: 'riskPercent', label: 'Risk per trade', unit: '% of balance', min: 0.05, max: 2, step: 0.05 },
  { key: 'maxTrades', label: 'Trades a day', unit: '', min: 1, max: 10, step: 1 },
  { key: 'maxOpen', label: 'Open at once', unit: '', min: 1, max: 5, step: 1 },
  { key: 'dailyLossPercent', label: 'Daily loss limit', unit: '% of balance', min: 0.25, max: 5, step: 0.25 },
] as const;

export type DemoLimit = (typeof demoLimits)[number]['key'];
export type DemoLimits = Readonly<Record<DemoLimit, number>>;

export const defaultDemoLimits: DemoLimits = { riskPercent: 0.5, maxTrades: 3, maxOpen: 1, dailyLossPercent: 1.5 };

// Declaration order is the order a journal reads in when two lines share a time.
export const demoEntryKinds = [
  { key: 'decision', label: 'Decision' },
  { key: 'order', label: 'Order' },
  { key: 'change', label: 'Change' },
  { key: 'close', label: 'Close' },
  { key: 'refused', label: 'Refused' },
  { key: 'error', label: 'Error' },
] as const;

export type DemoEntryKind = (typeof demoEntryKinds)[number]['key'];

export interface DemoEntry {
  readonly time: number;
  readonly kind: DemoEntryKind;
  readonly text: string;
}

// The demo day: the New York trading day, its starting balance, the trades opened, and whether the
// loss limit stopped it or the weekend flattened it.
export interface DemoDay {
  readonly day: string;
  readonly trades: number;
  readonly startBalance: number | null;
  readonly isFlat: boolean;
  readonly isHalted: boolean;
}

// Orders the agent sends carry this comment, so its trades are told from the user's own.
export const DEMO_COMMENT = 'OT5 agent';

const MINUTE_MS = 60_000;
const FRIDAY = 5;
// No new trade after 15:30 New York on Friday; everything flat from 16:45.
const LAST_ENTRY = 15 * 60 + 30;
const WEEKEND_CLOSE = 16 * 60 + 45;

export const newDemoDay = (day: string): DemoDay => ({ day, trades: 0, startBalance: null, isFlat: false, isHalted: false });

export function normalizeLimits(value: Partial<Record<DemoLimit, unknown>> | null | undefined): DemoLimits {
  return Object.fromEntries(demoLimits.map((limit) => {
    const raw = Number(value?.[limit.key]);
    const clamped = Math.min(limit.max, Math.max(limit.min, Number.isFinite(raw) ? raw : defaultDemoLimits[limit.key]));
    return [limit.key, limit.step >= 1 ? Math.round(clamped) : clamped];
  })) as DemoLimits;
}

// Where a moment falls: the trading day (the New York date of a day that starts at 17:00 New York the
// evening before), its weekday (0 and 6 are the weekend) and the minute of the New York clock.
export interface NewYorkClock {
  readonly day: string;
  readonly weekday: number;
  readonly minutes: number;
}

export function newYorkClock(now: number): NewYorkClock {
  const offset = namedZoneOffsetMs('America/New_York', now);
  const wall = new Date(now + offset);
  const day = new Date(now + offset + 7 * 60 * MINUTE_MS);
  return { day: day.toISOString().slice(0, 10), weekday: day.getUTCDay(), minutes: wall.getUTCHours() * 60 + wall.getUTCMinutes() };
}

export const isTradingDay = (clock: NewYorkClock) => clock.weekday >= 1 && clock.weekday <= FRIDAY;
export const isWeekendClose = (clock: NewYorkClock) => clock.weekday === FRIDAY && clock.minutes >= WEEKEND_CLOSE;

// Why an account cannot be traded by the agent, or null: signed in, and a demo account by the broker's
// own word. Asked before every order, not only at the start.
export function accountProblem(account: { readonly tradeMode: string; readonly login: number } | null, boundLogin: number | null): string | null {
  if (!account) return 'No account is signed in; sign in to a demo account in Accounts.';
  if (account.tradeMode !== 'demo') return 'The account signed in is not a demo account, and the agent trades demo accounts only.';
  if (boundLogin !== null && account.login !== boundLogin) return `The app is now signed in to another account (${account.login}); the run trades only the demo account it started on (${boundLogin}).`;
  return null;
}

// Whether the day's loss has reached the limit: equity against the day's starting balance.
export function isOverLoss(day: DemoDay, equity: number, limits: DemoLimits): boolean {
  return day.isHalted || (day.startBalance !== null && equity - day.startBalance <= -(limits.dailyLossPercent / 100) * day.startBalance);
}

export interface OpenCheck {
  readonly day: DemoDay;
  readonly clock: NewYorkClock;
  readonly equity: number;
  readonly limits: DemoLimits;
  // The agent's positions and pending orders open now.
  readonly openCount: number;
}

// Why a new trade may not open now, or null: inside the week's hours, under the day's trade count and
// the open count, and not past the daily loss.
export function openProblem(check: OpenCheck): string | null {
  const { clock, day, limits } = check;
  if (!isTradingDay(clock) || (clock.weekday === FRIDAY && clock.minutes >= LAST_ENTRY)) return 'Nothing new opens on Friday after 15:30 New York or over the weekend: every trade is closed before the weekend.';
  if (isOverLoss(day, check.equity, limits)) return 'The daily loss limit is reached; nothing new opens today.';
  if (day.trades >= limits.maxTrades) return `${limits.maxTrades} trade${limits.maxTrades === 1 ? ' has' : 's have'} opened today, the most allowed.`;
  if (check.openCount >= limits.maxOpen) return `${check.openCount} trade${check.openCount === 1 ? ' or order is' : 's and orders are'} open, the most allowed at once.`;
  return null;
}

// A stop below a long's entry and above a short's, and a target the other way.
export function levelProblem(isLong: boolean, at: number, stop: number, target: number | null): string | null {
  const side = isLong ? 'long' : 'short';
  if (isLong ? stop >= at : stop <= at) return `A ${side} stop goes ${isLong ? 'below' : 'above'} ${at}.`;
  if (target !== null && (isLong ? target <= at : target >= at)) return `A ${side} target goes ${isLong ? 'above' : 'below'} ${at}.`;
  return null;
}

// A stop only ever moves toward profit: tightened or to break-even, never widened. Taking a stop away
// (0, as the broker writes no stop) is the widest move of all.
export const isWiderStop = (isLong: boolean, current: number, next: number) => current > 0 && (!(next > 0) || (isLong ? next < current : next > current));
