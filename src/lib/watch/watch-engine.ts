import { compileExpression, ExpressionError, type CompiledExpression, type ExpressionScope, type Reader } from '../conditions/expression';
import type { Tape } from '../conditions/model';
import { parseExpiry, watchFrameOf, WatchError, type Watch, type WatchExpiry, type WatchFrame, type WatchInput } from './watch-model';

// Checks the AI's watches on closed bars, from the bar after each was set: a clock that jumps many
// bars checks every close it passed, so a condition that held for one bar in between still fires,
// at that bar. Conditions read only what was known at the bar they are checked on (the condition
// kit's rule), so nothing after the clock is ever used.

export interface WatchTape {
  readonly tape: Tape;
  readonly scope: ExpressionScope;
}

// Names a condition can use beside the tape's: the AI's labelled drawings (Z3.top) and the account
// (flat, positions, orders). They hold their current value at every bar.
export type LiveNames = () => Readonly<Record<string, number>>;

export interface Fired {
  readonly watch: Watch;
  // The end of the bar it fired on (epoch ms, the chart's clock).
  readonly time: number;
  readonly values: Readonly<Record<string, number>>;
}

export interface WatchCheck {
  readonly fired: readonly Fired[];
  readonly expired: readonly Watch[];
}

interface Running {
  readonly watch: Watch;
  when: CompiledExpression;
  readonly expiry: WatchExpiry | null;
  cancel: CompiledExpression | null;
  // Bars are checked from the first that opens at or after nextTime, and counted (for an expiry in
  // bars) from the first at or after firstTime; both are bar open times in seconds, so they hold when
  // a live tape is rebuilt with new bars.
  nextTime: number;
  readonly firstTime: number;
}

const ID_PREFIX = 'W';

export class WatchEngine {
  private running: Running[] = [];
  private count = 0;

  constructor(private readonly tapeOf: (frame: WatchFrame) => WatchTape, private readonly live: LiveNames, private readonly fallback: WatchFrame) {}

  list(): Watch[] {
    return this.running.map((item) => item.watch);
  }

  // A watch saved with a run, back with its id and the time it was set, checked from the bar after.
  restore(watch: Watch): Watch {
    const restored = this.add({ name: watch.name, when: watch.when, note: watch.note, on: watch.on, ...(watch.expires ? { expires: watch.expires } : {}), isRepeating: watch.isRepeating }, watch.createdAt, watch.id);
    this.count = Math.max(this.count, Number(watch.id.slice(ID_PREFIX.length)) || 0);
    return restored;
  }

  // Compiles and adds a watch at `clock` (epoch ms); throws WatchError with what to fix.
  add(input: WatchInput, clock: number, id?: string): Watch {
    const name = input.name?.trim() || `watch ${this.count + 1}`;
    const note = input.note?.trim();
    if (!note) throw new WatchError('note is what to do when it fires; you get it back then.');
    const on = watchFrameOf(input.on, this.fallback);
    const { tape, scope } = this.tapeOf(on);
    const live = this.scopeWith(scope);
    const when = compileCondition(input.when, live, 'when');
    const expiry = parseExpiry(input.expires);
    const cancel = expiry?.kind === 'condition' ? compileCondition(expiry.when, live, 'expires') : null;
    const last = lastClosed(tape, clock);
    const after = last < 0 ? -Infinity : tape.time[last] + 1;
    const watch: Watch = { id: id ?? `${ID_PREFIX}${++this.count}`, on, name, note, when: input.when.trim(), expires: input.expires?.trim() || null, createdAt: clock, isRepeating: input.isRepeating === true };
    this.running = [...this.running, { watch, when, expiry, cancel, nextTime: after, firstTime: after }];
    return watch;
  }

  // After a timeframe's tape is rebuilt (a live feed's new bars), conditions are compiled again against
  // it; where each watch has got to is kept by time, so no close is checked twice or missed.
  rebind(): void {
    for (const item of this.running) {
      const live = this.scopeWith(this.tapeOf(item.watch.on).scope);
      item.when = compileCondition(item.watch.when, live, 'when');
      if (item.expiry?.kind === 'condition') item.cancel = compileCondition(item.expiry.when, live, 'expires');
    }
  }

  remove(id: string): Watch | null {
    const found = this.running.find((item) => item.watch.id === id) ?? null;
    if (found) this.running = this.running.filter((item) => item !== found);
    return found?.watch ?? null;
  }

  // Every close from each watch's next bar to the last bar ended by `clock`.
  check(clock: number): WatchCheck {
    const fired: Fired[] = [];
    const expired: Watch[] = [];
    for (const item of [...this.running]) {
      const { tape } = this.tapeOf(item.watch.on);
      const last = lastClosed(tape, clock);
      for (let index = firstAtOrAfter(tape, item.nextTime); index <= last; index++) {
        item.nextTime = tape.time[index] + 1;
        if (this.isExpired(item, tape, index)) {
          expired.push(item.watch);
          this.running = this.running.filter((candidate) => candidate !== item);
          break;
        }
        if (item.when.evaluate(index) !== 1) continue;
        fired.push({ watch: item.watch, time: barEnd(tape, index), values: this.valuesAt(item, index) });
        if (!item.watch.isRepeating) this.running = this.running.filter((candidate) => candidate !== item);
        break;
      }
    }
    return { fired, expired };
  }

  private isExpired(item: Running, tape: Tape, index: number): boolean {
    const expiry = item.expiry;
    if (!expiry) return false;
    if (expiry.kind === 'time') return barEnd(tape, index) > item.watch.createdAt + expiry.ms;
    if (expiry.kind === 'bars') return index - firstAtOrAfter(tape, item.firstTime) >= expiry.count;
    return item.cancel?.evaluate(index) === 1;
  }

  private valuesAt(item: Running, index: number): Record<string, number> {
    const { scope } = this.tapeOf(item.watch.on);
    const live = this.live();
    const values: Record<string, number> = {};
    for (const name of item.when.names) {
      const value = name in live ? live[name] : scope.values[name]?.(index);
      if (typeof value === 'number' && Number.isFinite(value)) values[name] = value;
    }
    return values;
  }

  private scopeWith(scope: ExpressionScope): ExpressionScope {
    const names = Object.keys(this.live());
    const readers: Record<string, Reader> = Object.fromEntries(names.map((name) => [name, () => this.live()[name] ?? Number.NaN]));
    return { ...scope, values: { ...scope.values, ...readers } };
  }
}

function compileCondition(source: string | undefined, scope: ExpressionScope, field: string): CompiledExpression {
  const text = source?.trim() ?? '';
  if (!text) throw new WatchError(`${field} is a condition, such as "touches(Z3.bottom, Z3.top) and rsi(close, 14) < 30".`);
  try {
    const compiled = compileExpression(text, scope);
    if (compiled.type !== 'boolean') throw new WatchError(`${field} must be true or false, such as "close > L1", not a number.`);
    return compiled;
  } catch (error) {
    if (error instanceof ExpressionError) throw new WatchError(`${field}: ${error.message}`);
    throw error;
  }
}

const barEnd = (tape: Tape, index: number) => (tape.time[index] + tape.period) * 1000;

// The first bar opening at or after `time` (seconds), or the length when none does.
function firstAtOrAfter(tape: Tape, time: number): number {
  let low = 0;
  let high = tape.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (tape.time[middle] < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

// The last bar that had ended by `clock` (epoch ms), -1 before the first.
export function lastClosed(tape: Tape, clock: number): number {
  let low = 0;
  let high = tape.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (barEnd(tape, middle) <= clock) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

