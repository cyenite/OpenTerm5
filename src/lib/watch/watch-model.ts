// A watch: a condition the AI asks to be woken for, checked by the app on every close of a timeframe
// without calling the AI, with a note handed back when it fires. Durations and bar counts are read
// here; conditions are compiled by the watch engine.

// Declaration order is the order the timeframes are listed in; tapes hold bars of an hour or less,
// and higher timeframes enter a condition as frames (ema(close, 50, h4)).
export const watchFrames = [
  { key: 'M1', seconds: 60 },
  { key: 'M5', seconds: 300 },
  { key: 'M15', seconds: 900 },
  { key: 'M30', seconds: 1800 },
  { key: 'H1', seconds: 3600 },
] as const;

export type WatchFrame = (typeof watchFrames)[number]['key'];

export type WatchExpiry =
  | { readonly kind: 'time'; readonly ms: number }
  | { readonly kind: 'bars'; readonly count: number }
  | { readonly kind: 'condition'; readonly when: string };

export interface WatchInput {
  readonly name: string;
  readonly when: string;
  readonly note: string;
  readonly on?: string;
  readonly expires?: string;
  readonly isRepeating?: boolean;
}

export interface Watch {
  readonly id: string;
  readonly on: WatchFrame;
  readonly name: string;
  readonly note: string;
  readonly when: string;
  readonly expires: string | null;
  readonly createdAt: number;
  readonly isRepeating: boolean;
}

export class WatchError extends Error {}

const UNITS: Readonly<Record<string, number>> = { m: 60_000, min: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const MAX_EXPIRY_MS = 90 * 86_400_000;

export const frameSeconds = (frame: WatchFrame) => watchFrames.find((candidate) => candidate.key === frame)!.seconds;

export function watchFrameOf(value: string | undefined, fallback: WatchFrame): WatchFrame {
  if (value === undefined || value === '') return fallback;
  const key = value.trim().toUpperCase();
  const frame = watchFrames.find((candidate) => candidate.key === key);
  if (!frame) throw new WatchError(`on is one of ${watchFrames.map((candidate) => candidate.key).join(', ')}; check higher timeframes inside the condition, as ema(close, 50, h4).`);
  return frame.key;
}

// "3d", "12h", "90m", "2w", "40 bars", or a condition that ends the watch when it holds.
export function parseExpiry(text: string | undefined): WatchExpiry | null {
  const value = text?.trim();
  if (!value) return null;
  const duration = /^(\d+(?:\.\d+)?)\s*(m|min|h|d|w)$/i.exec(value);
  if (duration) {
    const ms = Number(duration[1]) * UNITS[duration[2].toLowerCase()];
    if (!(ms > 0) || ms > MAX_EXPIRY_MS) throw new WatchError('expires as a time is from 1m to 90d.');
    return { kind: 'time', ms };
  }
  const bars = /^(\d+)\s*bars?$/i.exec(value);
  if (bars) {
    const count = Number(bars[1]);
    if (count < 1 || count > 10_000) throw new WatchError('expires as bars is from 1 to 10000 bars.');
    return { kind: 'bars', count };
  }
  return { kind: 'condition', when: value };
}

// A drawing's label as a name a condition can use: a letter, then letters, digits or underscores.
export function drawingName(text: string | undefined): string | null {
  const name = text?.trim();
  return name && /^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(name) ? name : null;
}
