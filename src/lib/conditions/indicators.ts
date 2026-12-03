import type { Reader } from './expression';

// A step takes the next bar's value and gives the indicator at that bar; NaN in leaves the state as it
// was and gives NaN out, so a market shut for a bar does not reset an average.
type Step = (value: number) => number;

// Declaration order is the order they are named to the agent.
export const indicators = [
  { key: 'sma', example: 'sma(close, 20)', step: smaStep },
  { key: 'ema', example: 'ema(close, 50, h1)', step: emaStep },
  { key: 'rsi', example: 'rsi(close, 14)', step: rsiStep },
  { key: 'stdev', example: 'close > sma(close, 20) + 2 * stdev(close, 20)', step: stdevStep },
] as const;

export type IndicatorKey = (typeof indicators)[number]['key'];

// Worked out in bar order up to the bar asked for, once: every caller reads bars forwards.
export function indicatorReader(key: IndicatorKey, read: Reader, length: number): Reader {
  const step = indicators.find((indicator) => indicator.key === key)!.step(length);
  const values: number[] = [];
  return (index) => {
    if (index < 0) return Number.NaN;
    while (values.length <= index) values.push(step(read(values.length)));
    return values[index];
  };
}

function smaStep(length: number): Step {
  const window = new Float64Array(length);
  let sum = 0;
  let count = 0;
  return (value) => {
    if (!Number.isFinite(value)) return Number.NaN;
    const slot = count % length;
    if (count >= length) sum -= window[slot];
    window[slot] = value;
    sum += value;
    count++;
    return count >= length ? sum / length : Number.NaN;
  };
}

// Pine's ta.ema: seeded with the simple average of the first `length` values.
function emaStep(length: number): Step {
  const alpha = 2 / (length + 1);
  const seed = smaStep(length);
  let ema = Number.NaN;
  return (value) => {
    if (!Number.isFinite(value)) return Number.NaN;
    if (Number.isNaN(ema)) {
      ema = seed(value);
      return ema;
    }
    ema = alpha * value + (1 - alpha) * ema;
    return ema;
  };
}

// Wilder's RSI, as Pine's ta.rsi: gains and losses smoothed by 1/length, seeded with their simple average.
function rsiStep(length: number): Step {
  let previous = Number.NaN;
  let gains = 0;
  let losses = 0;
  let count = 0;
  return (value) => {
    if (!Number.isFinite(value)) return Number.NaN;
    const change = value - previous;
    previous = value;
    if (Number.isNaN(change)) return Number.NaN;
    count++;
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    if (count <= length) {
      gains += gain / length;
      losses += loss / length;
      if (count < length) return Number.NaN;
    } else {
      gains = (gains * (length - 1) + gain) / length;
      losses = (losses * (length - 1) + loss) / length;
    }
    if (losses === 0) return 100;
    return gains === 0 ? 0 : 100 - 100 / (1 + gains / losses);
  };
}

// The population standard deviation over the window, as Pine's ta.stdev. Sums are taken from the first
// value so squares of large prices do not swamp a small spread.
function stdevStep(length: number): Step {
  const window = new Float64Array(length);
  let origin = Number.NaN;
  let sum = 0;
  let squares = 0;
  let count = 0;
  return (value) => {
    if (!Number.isFinite(value)) return Number.NaN;
    if (Number.isNaN(origin)) origin = value;
    const shifted = value - origin;
    const slot = count % length;
    if (count >= length) {
      sum -= window[slot];
      squares -= window[slot] * window[slot];
    }
    window[slot] = shifted;
    sum += shifted;
    squares += shifted * shifted;
    count++;
    if (count < length) return Number.NaN;
    const mean = sum / length;
    return Math.sqrt(Math.max(0, squares / length - mean * mean));
  };
}
