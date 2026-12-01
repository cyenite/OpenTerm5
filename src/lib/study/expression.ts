import { indicatorReader, indicators, type IndicatorKey } from './indicators';

export type ExpressionType = 'number' | 'boolean';

// Reads a value at a bar index; NaN means unknown at that bar.
export type Reader = (index: number) => number;

export interface ExpressionScope {
  // Every name the language knows, to its reader. Names may contain dots: "asia.low", "prev.high".
  readonly values: Readonly<Record<string, Reader>>;
  // Names that may be read some bars back with name[n]; a subset of values' keys.
  readonly series: ReadonlySet<string>;
  // Bare words that stand for numbers, such as phase and weekday names: { asia: 0, london: 1, mon: 1 }.
  readonly constants: Readonly<Record<string, number>>;
  // Higher timeframes an indicator can be read on ("ema(close, 50, h1)"), each built when first asked
  // for; null when it is not above the tape's own.
  readonly frames?: Readonly<Record<string, () => ExpressionFrame | null>>;
}

export interface ExpressionFrame {
  // open, high, low, close, volume and range per bar of the higher timeframe.
  readonly values: Readonly<Record<string, Reader>>;
  // For each bar of the tape, the latest bar of the higher timeframe that had closed by its end; -1 before one has.
  readonly latest: (index: number) => number;
}

export interface CompiledExpression {
  readonly type: ExpressionType;
  // Booleans come back as 1 or 0; numbers as numbers, NaN when unknown.
  readonly evaluate: Reader;
  // The names the source used, each once, in order of first use (for callers that check causality).
  readonly names: readonly string[];
}

export class ExpressionError extends Error {}

interface Token {
  readonly kind: 'end' | 'name' | 'number' | 'op' | 'time';
  readonly text: string;
  readonly word: string;
  readonly end: number;
  readonly start: number;
  readonly value: number;
}

interface Node {
  readonly name?: string;
  readonly type: ExpressionType;
  readonly run: Reader;
  readonly end: number;
  readonly start: number;
  readonly isGrouped?: boolean;
  readonly literal?: number;
}

type FunctionSpec = {
  readonly shape: 'numbers' | 'window';
  readonly type: ExpressionType;
  readonly example: string;
  readonly arity: number;
  // `values` is the scope's, for functions that read the bar itself (its high, low and close).
  readonly build: (readers: readonly Reader[], values: Readonly<Record<string, Reader>>) => Reader;
} | {
  readonly shape: 'indicator';
  readonly type: 'number';
  readonly example: string;
  readonly arity: 2;
};

const MAX_LISTED = 60;
const MAX_LOOKBACK = 500;
const MAX_PERIOD = 1000;
const CONDITION_END = 'the end of the condition';
const COMPARISONS = new Set(['<', '<=', '>', '>=', '==', '!=']);
const KEYWORDS = new Set(['and', 'or', 'not']);
const ALIASES: Readonly<Record<string, string>> = { '&&': 'and', '||': 'or', '!': 'not' };
const OPERATORS = ['<=', '>=', '==', '!=', '&&', '||', '<', '>', '!', '+', '-', '*', '/', '(', ')', '[', ']', ','];
const HINTS: Readonly<Record<string, string>> = {
  '=': 'Use "==" to compare.',
  '&': 'Use "and" or "&&" to join conditions.',
  '|': 'Use "or" or "||" to join conditions.',
};
const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const TIME = /^(\d+):(\d*)/;
const WORD = /^[A-Za-z][A-Za-z0-9_.]*/;
const GLUED = /^[A-Za-z0-9_.]*/;

const crossing = (above: boolean): ((readers: readonly Reader[]) => Reader) => ([a, b]) => (index) => {
  if (index < 1) return 0;
  const nowA = a(index);
  const nowB = b(index);
  const priorA = a(index - 1);
  const priorB = b(index - 1);
  return (above ? nowA > nowB && priorA <= priorB : nowA < nowB && priorA >= priorB) ? 1 : 0;
};

const windowOf = (pick: (a: number, b: number) => number): ((readers: readonly Reader[]) => Reader) => ([read, count]) => {
  const size = count(0);
  return (index) => {
    const from = index - size + 1;
    if (from < 0) return NaN;
    let best = read(from);
    for (let at = from + 1; at <= index; at++) best = pick(best, read(at));
    return best;
  };
};

const FUNCTIONS: Readonly<Record<string, FunctionSpec>> = {
  abs: { shape: 'numbers', type: 'number', example: 'abs(close - open)', arity: 1, build: ([a]) => (index) => Math.abs(a(index)) },
  min: { shape: 'numbers', type: 'number', example: 'min(open, close)', arity: 2, build: ([a, b]) => (index) => Math.min(a(index), b(index)) },
  max: { shape: 'numbers', type: 'number', example: 'max(open, close)', arity: 2, build: ([a, b]) => (index) => Math.max(a(index), b(index)) },
  highest: { shape: 'window', type: 'number', example: 'highest(high, 20)', arity: 2, build: windowOf(Math.max) },
  lowest: { shape: 'window', type: 'number', example: 'lowest(low, 20)', arity: 2, build: windowOf(Math.min) },
  crossesAbove: { shape: 'numbers', type: 'boolean', example: 'crossesAbove(close, asia.high)', arity: 2, build: crossing(true) },
  crossesBelow: { shape: 'numbers', type: 'boolean', example: 'crossesBelow(close, asia.low)', arity: 2, build: crossing(false) },
  sweptAbove: { shape: 'numbers', type: 'boolean', example: 'sweptAbove(asia.high)', arity: 1, build: ([level], values) => (index) => (values.high(index) > level(index) && values.close(index) < level(index) ? 1 : 0) },
  sweptBelow: { shape: 'numbers', type: 'boolean', example: 'sweptBelow(asia.low)', arity: 1, build: ([level], values) => (index) => (values.low(index) < level(index) && values.close(index) > level(index) ? 1 : 0) },
  touches: { shape: 'numbers', type: 'boolean', example: 'touches(minor.demandBottom, minor.demandTop)', arity: 2, build: ([a, b], values) => (index) => (values.low(index) <= Math.max(a(index), b(index)) && values.high(index) >= Math.min(a(index), b(index)) ? 1 : 0) },
  ...Object.fromEntries(indicators.map((indicator): [string, FunctionSpec] => [indicator.key, { shape: 'indicator', type: 'number', example: indicator.example, arity: 2 }])),
};

const has = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

function listed(names: Iterable<string>): string {
  const sorted = [...new Set(names)].sort();
  return sorted.length > MAX_LISTED ? `${sorted.slice(0, MAX_LISTED).join(', ')}, ...` : sorted.join(', ');
}

const found = (token: Token) => (token.kind === 'end' ? CONDITION_END : `"${token.text}" at ${token.start + 1}`);

function compare(word: string, a: Reader, b: Reader): Reader {
  switch (word) {
    case '<':
      return (index) => (a(index) < b(index) ? 1 : 0);
    case '<=':
      return (index) => (a(index) <= b(index) ? 1 : 0);
    case '>':
      return (index) => (a(index) > b(index) ? 1 : 0);
    case '>=':
      return (index) => (a(index) >= b(index) ? 1 : 0);
    case '==':
      return (index) => (a(index) === b(index) ? 1 : 0);
    default:
      return (index) => {
        const x = a(index);
        const y = b(index);
        return x !== y && x === x && y === y ? 1 : 0;
      };
  }
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  const push = (kind: Token['kind'], text: string, word = text, value = NaN) => {
    tokens.push({ kind, text, word, end: at + text.length, start: at, value });
    at += text.length;
  };
  const refuseGlued = (length: number) => {
    const glued = GLUED.exec(source.slice(at + length))![0];
    if (/^[A-Za-z_]/.test(glued)) {
      throw new ExpressionError(`Bad number "${source.slice(at, at + length)}${glued}" at ${at + 1}. A number cannot run into letters; names start with a letter.`);
    }
  };

  while (at < source.length) {
    const rest = source.slice(at);
    if (/^\s/.test(rest)) {
      at += 1;
      continue;
    }
    const time = TIME.exec(rest);
    if (time) {
      const [text, hours, minutes] = time;
      if (hours.length > 2 || minutes.length !== 2 || Number(hours) > 23 || Number(minutes) > 59) {
        throw new ExpressionError(`Bad time "${text}" at ${at + 1}. Write times as HH:MM with hours 0 to 23 and minutes 00 to 59, such as 09:30.`);
      }
      refuseGlued(text.length);
      push('time', text, text, Number(hours) * 60 + Number(minutes));
      continue;
    }
    const number = NUMBER.exec(rest);
    if (number) {
      refuseGlued(number[0].length);
      push('number', number[0], number[0], Number(number[0]));
      continue;
    }
    const word = WORD.exec(rest);
    if (word) {
      push(KEYWORDS.has(word[0]) ? 'op' : 'name', word[0]);
      continue;
    }
    const operator = OPERATORS.find((candidate) => rest.startsWith(candidate));
    if (operator) {
      push('op', operator, ALIASES[operator] ?? operator);
      continue;
    }
    const hint = HINTS[rest[0]];
    throw new ExpressionError(`Unexpected character "${rest[0]}" at ${at + 1}.${hint ? ` ${hint}` : ''}`);
  }
  tokens.push({ kind: 'end', text: '', word: '', end: source.length, start: source.length, value: NaN });
  return tokens;
}

class Parser {
  private at = 0;
  private readonly seen = new Set<string>();
  private readonly scope: ExpressionScope;
  private readonly source: string;
  private readonly tokens: readonly Token[];

  constructor(scope: ExpressionScope, source: string, tokens: readonly Token[]) {
    this.scope = scope;
    this.source = source;
    this.tokens = tokens;
  }

  get names(): string[] {
    return [...this.seen];
  }

  parse(): Node {
    const root = this.or();
    const next = this.peek();
    if (next.kind === 'end') return root;
    if (next.word === ')') throw new ExpressionError(`Unexpected ")" at ${next.start + 1} with no "(" before it.`);
    if (next.kind === 'name' && KEYWORDS.has(next.text.toLowerCase())) {
      throw new ExpressionError(`Unexpected "${next.text}" at ${next.start + 1}: keywords are lowercase, so write "${next.text.toLowerCase()}".`);
    }
    throw new ExpressionError(`Unexpected "${next.text}" at ${next.start + 1} after a complete expression. Join conditions with "and" or "or".`);
  }

  private peek(): Token {
    return this.tokens[this.at];
  }

  private take(): Token {
    const token = this.tokens[this.at];
    if (token.kind !== 'end') this.at += 1;
    return token;
  }

  private isOp(word: string): boolean {
    const token = this.peek();
    return token.kind === 'op' && token.word === word;
  }

  private isComparison(): boolean {
    const token = this.peek();
    return token.kind === 'op' && COMPARISONS.has(token.word);
  }

  private raw(node: Node): string {
    return this.source.slice(node.start, node.end);
  }

  private excerpt(node: Node): string {
    return node.isGrouped ? this.source.slice(node.start + 1, node.end - 1).trim() : this.raw(node);
  }

  private require(type: ExpressionType, lead: string, ...nodes: readonly Node[]): void {
    for (const node of nodes) {
      if (node.type === type) continue;
      throw new ExpressionError(`${lead}; "${this.excerpt(node)}" is ${node.type === 'number' ? 'a number' : 'true or false'}.`);
    }
  }

  private isSeries(name: string): boolean {
    return this.scope.series.has(name) && has(this.scope.values, name);
  }

  private or(): Node {
    return this.logical('or', () => this.and());
  }

  private and(): Node {
    return this.logical('and', () => this.not());
  }

  private logical(word: 'and' | 'or', operand: () => Node): Node {
    let left = operand();
    while (this.isOp(word)) {
      const op = this.take();
      const right = operand();
      this.require('boolean', `"${op.text}" needs true or false on both sides`, left, right);
      const a = left.run;
      const b = right.run;
      const run: Reader = word === 'and' ? (index) => (a(index) === 0 ? 0 : b(index)) : (index) => (a(index) !== 0 ? 1 : b(index));
      left = { type: 'boolean', run, end: right.end, start: left.start };
    }
    return left;
  }

  private not(): Node {
    if (!this.isOp('not')) return this.comparison();
    const op = this.take();
    const operand = this.not();
    this.require('boolean', `"${op.text}" needs true or false`, operand);
    const read = operand.run;
    return { type: 'boolean', run: (index) => (read(index) === 0 ? 1 : 0), end: operand.end, start: op.start };
  }

  private comparison(): Node {
    const left = this.additive();
    if (!this.isComparison()) return left;
    const op = this.take();
    const right = this.additive();
    this.require('number', `"${op.text}" compares numbers`, left, right);
    if (this.isComparison()) {
      const next = this.peek();
      throw new ExpressionError(`Cannot chain comparisons: "${next.text}" at ${next.start + 1} follows "${this.source.slice(left.start, right.end)}". Use "and", such as "a < b and b < c".`);
    }
    return { type: 'boolean', run: compare(op.word, left.run, right.run), end: right.end, start: left.start };
  }

  private additive(): Node {
    let left = this.multiplicative();
    while (this.isOp('+') || this.isOp('-')) {
      const op = this.take();
      const right = this.multiplicative();
      this.require('number', `"${op.text}" needs numbers on both sides`, left, right);
      const a = left.run;
      const b = right.run;
      const run: Reader = op.word === '+' ? (index) => a(index) + b(index) : (index) => a(index) - b(index);
      left = { type: 'number', run, end: right.end, start: left.start };
    }
    return left;
  }

  private multiplicative(): Node {
    let left = this.unary();
    while (this.isOp('*') || this.isOp('/')) {
      const op = this.take();
      const right = this.unary();
      this.require('number', `"${op.text}" needs numbers on both sides`, left, right);
      const a = left.run;
      const b = right.run;
      const run: Reader =
        op.word === '*'
          ? (index) => a(index) * b(index)
          : (index) => {
              const top = a(index);
              const bottom = b(index);
              return bottom === 0 ? NaN : top / bottom;
            };
      left = { type: 'number', run, end: right.end, start: left.start };
    }
    return left;
  }

  private unary(): Node {
    if (!this.isOp('-')) return this.atom();
    const op = this.take();
    const operand = this.unary();
    this.require('number', `"${op.text}" needs a number`, operand);
    const read = operand.run;
    return { type: 'number', run: (index) => -read(index), end: operand.end, start: op.start };
  }

  private atom(): Node {
    const token = this.peek();
    switch (token.kind) {
      case 'number':
        this.take();
        return { type: 'number', run: () => token.value, end: token.end, start: token.start, literal: token.value };
      case 'time':
        this.take();
        return { type: 'number', run: () => token.value, end: token.end, start: token.start };
      case 'name':
        this.take();
        return this.name(token);
      case 'op':
        if (token.word === '(') return this.group();
    }
    if (token.kind === 'end') {
      const previous = this.tokens[this.at - 1];
      throw new ExpressionError(`Expected a value after "${previous.text}" at ${previous.start + 1}, but the condition ended.`);
    }
    throw new ExpressionError(`Expected a value (a number, name, function call or "(") but found "${token.text}" at ${token.start + 1}.`);
  }

  private group(): Node {
    const open = this.take();
    const inner = this.or();
    const close = this.peek();
    if (!this.isOp(')')) {
      throw new ExpressionError(
        close.kind === 'end' ? `Missing ")" to close the "(" at ${open.start + 1}.` : `Expected ")" to close the "(" at ${open.start + 1}, found ${found(close)}.`,
      );
    }
    this.take();
    return { type: inner.type, run: inner.run, end: close.end, start: open.start, isGrouped: true };
  }

  private name(token: Token): Node {
    const { constants, values } = this.scope;
    const text = token.text;
    if (this.isOp('(')) return this.call(token);
    if (text === 'true' || text === 'false') {
      const value = text === 'true' ? 1 : 0;
      return { type: 'boolean', run: () => value, end: token.end, start: token.start };
    }
    const isValue = has(values, text);
    if (!isValue && !has(constants, text)) {
      throw new ExpressionError(`Unknown name "${text}" at ${token.start + 1}. Names: ${listed([...Object.keys(values), ...Object.keys(constants)])}`);
    }
    if (this.isOp('[')) return this.lookback(token, isValue);
    if (!isValue) {
      const value = constants[text];
      return { name: text, type: 'number', run: () => value, end: token.end, start: token.start };
    }
    this.seen.add(text);
    return { name: text, type: 'number', run: values[text], end: token.end, start: token.start };
  }

  private lookback(token: Token, isValue: boolean): Node {
    const text = token.text;
    const open = this.take();
    if (!isValue) {
      throw new ExpressionError(`"${text}" at ${token.start + 1} is a constant, so it cannot be read bars back with [n].`);
    }
    if (!this.isSeries(text)) {
      throw new ExpressionError(`"${text}" at ${token.start + 1} is not a series, so it cannot be read bars back with [n]. Series: ${listed(this.scope.series)}`);
    }
    const amount = this.peek();
    if (amount.kind !== 'number' || !Number.isInteger(amount.value) || amount.value > MAX_LOOKBACK) {
      throw new ExpressionError(`Lookback needs a whole number from 0 to ${MAX_LOOKBACK}, such as ${text}[1]; found ${found(amount)}.`);
    }
    this.take();
    const close = this.peek();
    if (!this.isOp(']')) throw new ExpressionError(`Expected "]" to close the "[" at ${open.start + 1}, found ${found(close)}.`);
    this.take();
    this.seen.add(text);
    const read = this.scope.values[text];
    const back = amount.value;
    const run: Reader = back === 0 ? read : (index) => (index < back ? NaN : read(index - back));
    return { type: 'number', run, end: close.end, start: token.start };
  }

  private call(token: Token): Node {
    const text = token.text;
    if (!has(FUNCTIONS, text)) {
      throw new ExpressionError(`Unknown function "${text}" at ${token.start + 1}. Functions: ${Object.keys(FUNCTIONS).join(', ')}.`);
    }
    const spec = FUNCTIONS[text];
    this.take();
    const args: Node[] = [];
    let frame: Token | null = null;
    if (!this.isOp(')')) {
      args.push(this.or());
      while (this.isOp(',')) {
        this.take();
        // An indicator's third argument names a timeframe, which is not a value of its own.
        if (spec.shape === 'indicator' && args.length === spec.arity && this.peek().kind === 'name') {
          frame = this.take();
          break;
        }
        args.push(this.or());
      }
    }
    const close = this.peek();
    if (!this.isOp(')')) {
      throw new ExpressionError(
        close.kind === 'end'
          ? `Missing ")" to close the call to "${text}" at ${token.start + 1}.`
          : `Expected "," or ")" in the call to "${text}" at ${token.start + 1}, found ${found(close)}.`,
      );
    }
    this.take();
    if (args.length !== spec.arity) {
      throw new ExpressionError(`"${text}" at ${token.start + 1} takes ${spec.arity} argument${spec.arity === 1 ? '' : 's'}${spec.shape === 'indicator' ? ' and an optional timeframe' : ''}, such as ${spec.example}; found ${args.length}.`);
    }
    if (spec.shape === 'indicator') return this.indicator(token, text as IndicatorKey, args, frame, close);
    if (spec.shape === 'window') {
      const [series, count] = args;
      if (series.name === undefined || !this.isSeries(series.name)) {
        throw new ExpressionError(`"${text}" needs a series name as its first argument, such as ${spec.example}; "${this.raw(series)}" is not one. Series: ${listed(this.scope.series)}`);
      }
      if (count.literal === undefined || !Number.isInteger(count.literal) || count.literal < 1 || count.literal > MAX_LOOKBACK) {
        throw new ExpressionError(`"${text}" needs a whole number from 1 to ${MAX_LOOKBACK} as its second argument, such as ${spec.example}; found "${this.raw(count)}".`);
      }
    } else {
      this.require('number', `"${text}" needs ${spec.arity === 1 ? 'a number' : 'numbers'}`, ...args);
    }
    return { type: spec.type, run: spec.build(args.map((arg) => arg.run), this.scope.values), end: close.end, start: token.start };
  }

  private indicator(token: Token, key: IndicatorKey, [series, length]: readonly Node[], frameToken: Token | null, close: Token): Node {
    const example = FUNCTIONS[key].example;
    this.require('number', `"${key}" reads a number`, series);
    if (length.literal === undefined || !Number.isInteger(length.literal) || length.literal < 1 || length.literal > MAX_PERIOD) {
      throw new ExpressionError(`"${key}" needs a whole number from 1 to ${MAX_PERIOD} as its length, such as ${example}; found "${this.raw(length)}".`);
    }
    if (!frameToken) return { type: 'number', run: indicatorReader(key, series.run, length.literal), end: close.end, start: token.start };
    const frames = this.scope.frames ?? {};
    const timeframes = Object.keys(frames).join(', ');
    if (!has(frames, frameToken.text)) {
      throw new ExpressionError(`"${key}" takes a timeframe as its third argument (${timeframes || 'none here'}); found "${frameToken.text}" at ${frameToken.start + 1}.`);
    }
    const frame = frames[frameToken.text]();
    if (!frame) throw new ExpressionError(`"${frameToken.text}" at ${frameToken.start + 1} is not above this market's own timeframe, so leave the timeframe out.`);
    if (series.name === undefined || !has(frame.values, series.name)) {
      throw new ExpressionError(`On ${frameToken.text}, "${key}" reads one of ${Object.keys(frame.values).join(', ')}; "${this.raw(series)}" is not one.`);
    }
    const read = indicatorReader(key, frame.values[series.name], length.literal);
    const latest = frame.latest;
    return { type: 'number', run: (index) => {
      const at = latest(index);
      return at < 0 ? Number.NaN : read(at);
    }, end: close.end, start: token.start };
  }
}

export function compileExpression(source: string, scope: ExpressionScope): CompiledExpression {
  if (source.trim() === '') throw new ExpressionError('Write a condition, such as "close > asia.high".');
  const parser = new Parser(scope, source, tokenize(source));
  const root = parser.parse();
  return { type: root.type, evaluate: root.run, names: parser.names };
}
