import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileExpression, ExpressionError, type ExpressionScope, type Reader } from './expression';

const NAN = Number.NaN;

const reader = (data: readonly number[]): Reader => (index) => data[index] ?? NAN;

function scopeOf(
  data: Readonly<Record<string, readonly number[]>>,
  constants: Readonly<Record<string, number>> = {},
  series: readonly string[] = Object.keys(data),
): ExpressionScope {
  const values = Object.fromEntries(Object.entries(data).map(([name, list]) => [name, reader(list)]));
  return { values, series: new Set(series), constants };
}

function valueAt(source: string, index = 0, data: Readonly<Record<string, readonly number[]>> = {}, constants: Readonly<Record<string, number>> = {}) {
  return compileExpression(source, scopeOf(data, constants)).evaluate(index);
}

const failure = (source: string, scope: ExpressionScope = scopeOf({ close: [1], open: [1], high: [1], low: [1] }, { london: 1 })) => {
  try {
    compileExpression(source, scope);
  } catch (error) {
    assert.ok(error instanceof ExpressionError, `expected an ExpressionError, got ${String(error)}`);
    return error.message;
  }
  return assert.fail(`"${source}" should not compile`);
};

const sampleScope = scopeOf({ close: [1], open: [1], high: [1], low: [1], 'asia.low': [1] }, { london: 1, asia: 0 });

test('arithmetic follows the usual precedence and associativity', () => {
  assert.equal(valueAt('1 + 2 * 3'), 7);
  assert.equal(valueAt('(1 + 2) * 3'), 9);
  assert.equal(valueAt('10 - 4 - 3'), 3);
  assert.equal(valueAt('24 / 4 / 2'), 3);
  assert.equal(valueAt('-2 * 3'), -6);
  assert.equal(valueAt('2 - -3'), 5);
  assert.equal(valueAt('--4'), 4);
  assert.equal(valueAt('1 + 2 * 3 == 7'), 1);
});

test('number literals accept decimals, a leading dot and exponents', () => {
  assert.equal(valueAt('0.5'), 0.5);
  assert.equal(valueAt('.25'), 0.25);
  assert.equal(valueAt('1e-4'), 0.0001);
  assert.equal(valueAt('2E3'), 2000);
  assert.equal(valueAt('3.'), 3);
});

test('the result type is a number for arithmetic and a boolean for conditions', () => {
  assert.equal(compileExpression('1 + 2', sampleScope).type, 'number');
  assert.equal(compileExpression('close', sampleScope).type, 'number');
  assert.equal(compileExpression('1 < 2', sampleScope).type, 'boolean');
  assert.equal(compileExpression('true', sampleScope).type, 'boolean');
  assert.equal(compileExpression('not false', sampleScope).type, 'boolean');
  assert.equal(compileExpression('crossesAbove(close, open)', sampleScope).type, 'boolean');
  assert.equal(compileExpression('highest(close, 3)', sampleScope).type, 'number');
});

test('comparisons give 1 or 0', () => {
  assert.equal(valueAt('1 < 2'), 1);
  assert.equal(valueAt('2 < 2'), 0);
  assert.equal(valueAt('2 <= 2'), 1);
  assert.equal(valueAt('3 > 2'), 1);
  assert.equal(valueAt('2 >= 3'), 0);
  assert.equal(valueAt('2 == 2'), 1);
  assert.equal(valueAt('2 != 2'), 0);
  assert.equal(valueAt('2 != 3'), 1);
});

test('not binds looser than a comparison but tighter than and, so not a and b means (not a) and b', () => {
  const data = { a: [0], b: [1], c: [1] };
  const flags = { a: 0, b: 1, c: 1, one: 1, zero: 0 };
  assert.equal(valueAt('not a == 1 and b == 1', 0, data), 1);
  assert.equal(valueAt('not (a == 1) and b == 1', 0, data), 1);
  assert.equal(valueAt('not a > 0 and c > 5', 0, data), 0);
  assert.equal(valueAt('not zero == 1 and one == 1', 0, {}, flags), 1);
  assert.equal(valueAt('not one == 1 and zero == 0', 0, {}, flags), 0);
  assert.equal(valueAt('not not true'), 1);
});

test('a bare boolean name does not exist, so not a and b is tested through comparisons', () => {
  const calls: string[] = [];
  const scope: ExpressionScope = {
    values: {
      a: () => (calls.push('a'), 1),
      b: () => (calls.push('b'), 1),
    },
    series: new Set(),
    constants: {},
  };
  assert.equal(compileExpression('not a == 1 and b == 1', scope).evaluate(0), 0);
  assert.deepEqual(calls, ['a']);
});

test('and binds tighter than or, so a or b and c means a or (b and c)', () => {
  assert.equal(valueAt('true or false and false'), 1);
  assert.equal(valueAt('(true or false) and false'), 0);
  assert.equal(valueAt('false and false or true'), 1);
  assert.equal(valueAt('false or true and false'), 0);
  assert.equal(valueAt('false or false and true or true'), 1);
});

test('&&, || and ! are aliases for and, or and not', () => {
  assert.equal(valueAt('1 < 2 && 2 < 3'), 1);
  assert.equal(valueAt('1 < 2 && 3 < 2'), 0);
  assert.equal(valueAt('3 < 2 || 2 < 3'), 1);
  assert.equal(valueAt('!(1 < 2)'), 0);
  assert.equal(valueAt('!false && true'), 1);
  assert.equal(valueAt('true || false && false'), 1);
  assert.equal(valueAt('!!true'), 1);
  assert.equal(valueAt('1 != 2'), 1);
});

test('keywords are lowercase only', () => {
  assert.equal(failure('true AND true'), 'Unexpected "AND" at 6: keywords are lowercase, so write "and".');
  assert.equal(failure('True'), 'Unknown name "True" at 1. Names: close, high, london, low, open');
});

test('comparison chains are rejected', () => {
  assert.equal(failure('1 < 2 < 3'), 'Cannot chain comparisons: "<" at 7 follows "1 < 2". Use "and", such as "a < b and b < c".');
  assert.match(failure('1 == 1 == 1'), /^Cannot chain comparisons: "==" at 8/);
  assert.match(failure('close > open != low'), /^Cannot chain comparisons: "!=" at 14/);
  assert.equal(valueAt('(1 < 2) and (2 < 3)'), 1);
});

test('NaN makes every comparison false, including !=', () => {
  const data = { x: [NAN, 1], y: [1, NAN] };
  for (const operator of ['<', '<=', '>', '>=', '==', '!=']) {
    assert.equal(valueAt(`x ${operator} 1`, 0, data), 0, `x ${operator} 1`);
    assert.equal(valueAt(`1 ${operator} x`, 0, data), 0, `1 ${operator} x`);
    assert.equal(valueAt(`x ${operator} y`, 0, data), 0, `x ${operator} y`);
  }
  assert.equal(valueAt('x == x', 0, data), 0);
  assert.equal(valueAt('x != x', 0, data), 0);
  assert.equal(valueAt('x != 1', 1, data), 0);
  assert.equal(valueAt('y != 2', 0, data), 1);
});

test('NaN propagates through arithmetic, and not and or treat the comparison as false', () => {
  const data = { x: [NAN] };
  assert.ok(Number.isNaN(valueAt('x + 1', 0, data)));
  assert.ok(Number.isNaN(valueAt('2 * x', 0, data)));
  assert.ok(Number.isNaN(valueAt('-x', 0, data)));
  assert.ok(Number.isNaN(valueAt('x', 0, data)));
  assert.ok(Number.isNaN(valueAt('abs(x)', 0, data)));
  assert.ok(Number.isNaN(valueAt('min(x, 1)', 0, data)));
  assert.ok(Number.isNaN(valueAt('max(1, x)', 0, data)));
  assert.equal(valueAt('not (x > 0)', 0, data), 1);
  assert.equal(valueAt('x > 0 or x <= 0', 0, data), 0);
});

test('dividing by zero is unknown rather than infinite', () => {
  assert.ok(Number.isNaN(valueAt('1 / 0')));
  assert.ok(Number.isNaN(valueAt('0 / 0')));
  assert.equal(valueAt('1 / 0 > 5'), 0);
  assert.equal(valueAt('6 / 3'), 2);
});

test('and and or short-circuit, so the far side reader is not called', () => {
  const calls: string[] = [];
  const scope: ExpressionScope = {
    values: {
      boom: () => {
        calls.push('boom');
        throw new Error('boom was read');
      },
      one: () => 1,
      zero: () => 0,
    },
    series: new Set(),
    constants: {},
  };
  assert.equal(compileExpression('zero > 0 and boom > 0', scope).evaluate(0), 0);
  assert.equal(compileExpression('one > 0 or boom > 0', scope).evaluate(0), 1);
  assert.equal(compileExpression('zero > 0 && boom > 0', scope).evaluate(0), 0);
  assert.equal(compileExpression('one > 0 || boom > 0', scope).evaluate(0), 1);
  assert.equal(compileExpression('zero > 0 and one > 0 and boom > 0', scope).evaluate(0), 0);
  assert.deepEqual(calls, []);
  assert.throws(() => compileExpression('one > 0 and boom > 0', scope).evaluate(0), /boom was read/);
  assert.throws(() => compileExpression('zero > 0 or boom > 0', scope).evaluate(0), /boom was read/);
});

test('a name resolves to a value first and a constant second', () => {
  const scope = scopeOf({ phase: [1, 0, 2], london: [9, 9, 9] }, { london: 1, asia: 0, newYork: 2 });
  assert.equal(compileExpression('phase == asia', scope).evaluate(1), 1);
  assert.equal(compileExpression('phase == newYork', scope).evaluate(2), 1);
  assert.equal(compileExpression('phase == london', scope).evaluate(0), 0);
  assert.equal(compileExpression('london', scope).evaluate(0), 9);
});

test('a constant stands for its number', () => {
  const data = { phase: [0, 1, 1, 2] };
  const constants = { asia: 0, london: 1, newYork: 2, mon: 1 };
  const condition = compileExpression('phase == london', scopeOf(data, constants));
  assert.deepEqual([0, 1, 2, 3].map(condition.evaluate), [0, 1, 1, 0]);
  assert.equal(valueAt('mon + 1', 0, {}, constants), 2);
  assert.equal(valueAt('phase >= asia and phase < newYork', 2, data, constants), 1);
});

test('names that exist on Object.prototype are unknown names', () => {
  assert.match(failure('constructor > 1'), /^Unknown name "constructor" at 1\./);
  assert.match(failure('toString(1)'), /^Unknown function "toString" at 1\./);
});

test('dotted names resolve as whole names', () => {
  const data = { 'asia.low': [5, 6], 'prev.high': [7, 8], 'prevWeek.high': [9, 10], up60: [11, 12], low: [4, 3] };
  assert.equal(valueAt('low < asia.low', 1, data), 1);
  assert.equal(valueAt('prev.high + prevWeek.high', 1, data), 18);
  assert.equal(valueAt('up60 > 11', 1, data), 1);
});

test('time literals mean minutes since midnight', () => {
  assert.equal(valueAt('09:30'), 570);
  assert.equal(valueAt('9:30'), 570);
  assert.equal(valueAt('00:00'), 0);
  assert.equal(valueAt('23:59'), 1439);
  assert.equal(valueAt('minute >= 08:00 and minute < 13:00', 0, { minute: [570] }), 1);
  assert.equal(valueAt('minute >= 08:00 and minute < 09:30', 0, { minute: [570] }), 0);
  assert.equal(valueAt('09:30 - 09:00', 0), 30);
});

test('bad time literals are rejected with what is allowed', () => {
  assert.equal(failure('24:00'), 'Bad time "24:00" at 1. Write times as HH:MM with hours 0 to 23 and minutes 00 to 59, such as 09:30.');
  assert.match(failure('close > 09:60'), /^Bad time "09:60" at 9\./);
  assert.match(failure('9:5'), /^Bad time "9:5" at 1\./);
  assert.match(failure('123:00'), /^Bad time "123:00" at 1\./);
  assert.match(failure('09:'), /^Bad time "09:" at 1\./);
});

test('a number that runs into letters is rejected', () => {
  assert.equal(failure('1abc'), 'Bad number "1abc" at 1. A number cannot run into letters; names start with a letter.');
  assert.match(failure('close > 2e'), /^Bad number "2e" at 9\./);
  assert.match(failure('09:30am'), /^Bad number "09:30am" at 1\./);
});

test('lookback reads some bars back and is unknown before the first bar', () => {
  const data = { close: [10, 11, 12, 13] };
  const compiled = compileExpression('close[2]', scopeOf(data));
  assert.ok(Number.isNaN(compiled.evaluate(0)));
  assert.ok(Number.isNaN(compiled.evaluate(1)));
  assert.equal(compiled.evaluate(2), 10);
  assert.equal(compiled.evaluate(3), 11);
  assert.equal(valueAt('close[0]', 3, data), 13);
  assert.equal(valueAt('close > close[1]', 3, data), 1);
  assert.equal(valueAt('close > close[1]', 0, data), 0);
  assert.equal(valueAt('close[500]', 3, data) !== valueAt('close[500]', 3, data), true);
});

test('lookback is unknown when the value back there is unknown', () => {
  const data = { close: [NAN, 5, 6] };
  assert.ok(Number.isNaN(valueAt('close[1]', 1, data)));
  assert.equal(valueAt('close[1]', 2, data), 5);
});

test('lookback is limited to series, whole numbers and 0 to 500', () => {
  const scope = scopeOf({ close: [1], low: [1], phase: [1] }, { london: 1 }, ['close', 'low']);
  assert.equal(failure('phase[1] > 0', scope), '"phase" at 1 is not a series, so it cannot be read bars back with [n]. Series: close, low');
  assert.equal(failure('london[1]', scope), '"london" at 1 is a constant, so it cannot be read bars back with [n].');
  assert.equal(failure('close[501]', scope), 'Lookback needs a whole number from 0 to 500, such as close[1]; found "501" at 7.');
  assert.equal(failure('close[1.5]', scope), 'Lookback needs a whole number from 0 to 500, such as close[1]; found "1.5" at 7.');
  assert.equal(failure('close[-1]', scope), 'Lookback needs a whole number from 0 to 500, such as close[1]; found "-" at 7.');
  assert.equal(failure('close[low]', scope), 'Lookback needs a whole number from 0 to 500, such as close[1]; found "low" at 7.');
  assert.equal(failure('close[]', scope), 'Lookback needs a whole number from 0 to 500, such as close[1]; found "]" at 7.');
  assert.equal(failure('close[1', scope), 'Expected "]" to close the "[" at 6, found the end of the condition.');
  assert.equal(failure('close[1 2]', scope), 'Expected "]" to close the "[" at 6, found "2" at 9.');
  assert.doesNotThrow(() => compileExpression('close[500]', scope));
});

test('highest and lowest scan a window ending at the current bar', () => {
  const data = { high: [3, 9, 4, 7, 2], low: [5, 1, 6, 2, 8] };
  const highest = compileExpression('highest(high, 3)', scopeOf(data));
  const lowest = compileExpression('lowest(low, 3)', scopeOf(data));
  assert.deepEqual([0, 1, 2, 3, 4].map(highest.evaluate).map((value) => (Number.isNaN(value) ? 'nan' : value)), ['nan', 'nan', 9, 9, 7]);
  assert.deepEqual([0, 1, 2, 3, 4].map(lowest.evaluate).map((value) => (Number.isNaN(value) ? 'nan' : value)), ['nan', 'nan', 1, 1, 2]);
  assert.equal(valueAt('highest(high, 1)', 3, data), 7);
  assert.equal(valueAt('highest(high, 5)', 4, data), 9);
  assert.ok(Number.isNaN(valueAt('highest(high, 6)', 4, data)));
  assert.equal(valueAt('high >= highest(high, 3)', 3, data), 0);
  assert.equal(valueAt('lowest(low, 2) + 1', 4, data), 3);
});

test('highest and lowest are unknown when any value in the window is unknown', () => {
  const data = { high: [3, NAN, 4, 7, 2] };
  assert.ok(Number.isNaN(valueAt('highest(high, 3)', 2, data)));
  assert.ok(Number.isNaN(valueAt('lowest(high, 3)', 2, data)));
  assert.ok(Number.isNaN(valueAt('highest(high, 5)', 4, data)));
  assert.equal(valueAt('highest(high, 3)', 4, data), 7);
  assert.equal(valueAt('lowest(high, 3)', 4, data), 2);
  assert.equal(valueAt('highest(high, 2)', 3, data), 7);
});

test('highest and lowest want a series name and a whole number from 1 to 500', () => {
  const scope = scopeOf({ close: [1], high: [1], phase: [1] }, { london: 1 }, ['close', 'high']);
  assert.equal(
    failure('highest(close + 1, 3)', scope),
    '"highest" needs a series name as its first argument, such as highest(high, 20); "close + 1" is not one. Series: close, high',
  );
  assert.match(failure('highest((close), 3)', scope), /^"highest" needs a series name as its first argument.*"\(close\)" is not one\./);
  assert.match(failure('highest(close[1], 3)', scope), /"close\[1\]" is not one\./);
  assert.match(failure('highest(phase, 3)', scope), /"phase" is not one\. Series: close, high$/);
  assert.match(failure('lowest(london, 3)', scope), /^"lowest" needs a series name as its first argument, such as lowest\(low, 20\); "london" is not one\./);
  assert.equal(
    failure('highest(close, 0)', scope),
    '"highest" needs a whole number from 1 to 500 as its second argument, such as highest(high, 20); found "0".',
  );
  assert.match(failure('highest(close, 501)', scope), /found "501"\.$/);
  assert.match(failure('highest(close, 2.5)', scope), /found "2\.5"\.$/);
  assert.match(failure('highest(close, -3)', scope), /found "-3"\.$/);
  assert.match(failure('highest(close, 1 + 1)', scope), /found "1 \+ 1"\.$/);
  assert.match(failure('highest(close, high)', scope), /found "high"\.$/);
  assert.doesNotThrow(() => compileExpression('highest(close, 500)', scope));
});

test('crossesAbove is true on the bar where a rises over b', () => {
  const data = { a: [1, 2, 4, 5, 3], b: [3, 3, 3, 3, 3] };
  const crossing = compileExpression('crossesAbove(a, b)', scopeOf(data));
  assert.deepEqual([0, 1, 2, 3, 4].map(crossing.evaluate), [0, 0, 1, 0, 0]);
  assert.equal(valueAt('crossesAbove(a, 2)', 1, data), 0);
  assert.equal(valueAt('crossesAbove(a, 1.5)', 1, data), 1);
});

test('crossesAbove counts touching the line as the earlier side', () => {
  const data = { a: [3, 4], b: [3, 3] };
  assert.equal(valueAt('crossesAbove(a, b)', 1, data), 1);
  assert.equal(valueAt('crossesBelow(a, b)', 1, data), 0);
});

test('crossesBelow is true on the bar where a falls under b', () => {
  const data = { a: [5, 4, 2, 1, 3], b: [3, 3, 3, 3, 3] };
  const crossing = compileExpression('crossesBelow(a, b)', scopeOf(data));
  assert.deepEqual([0, 1, 2, 3, 4].map(crossing.evaluate), [0, 0, 1, 0, 0]);
});

test('crossing is false at the first bar and whenever one of the four values is unknown', () => {
  const data = { a: [NAN, 2, 4, 5], b: [3, 3, NAN, 3] };
  const above = compileExpression('crossesAbove(a, b)', scopeOf(data));
  const below = compileExpression('crossesBelow(a, b)', scopeOf(data));
  assert.deepEqual([0, 1, 2, 3].map(above.evaluate), [0, 0, 0, 0]);
  assert.deepEqual([0, 1, 2, 3].map(below.evaluate), [0, 0, 0, 0]);
  assert.equal(valueAt('crossesAbove(5, 3)', 0), 0);
  assert.equal(valueAt('crossesBelow(1, 3)', 0), 0);
});

test('crossing takes number expressions on both sides', () => {
  const data = { close: [1, 2, 6], open: [1, 1, 1] };
  assert.equal(valueAt('crossesAbove(close, open * 3)', 2, data), 1);
  assert.equal(valueAt('crossesAbove(close - open, 1)', 2, data), 1);
  assert.equal(valueAt('crossesAbove(close, close[1] + 3)', 2, data), 1);
  assert.equal(valueAt('crossesAbove(close, close[1] + 4)', 2, data), 0);
  assert.equal(valueAt('crossesAbove(close, 1.5) and close > 5', 1, data), 0);
});

test('abs, min and max work on numbers', () => {
  assert.equal(valueAt('abs(-3)'), 3);
  assert.equal(valueAt('abs(2 - 5)'), 3);
  assert.equal(valueAt('min(4, 2)'), 2);
  assert.equal(valueAt('max(4, 2)'), 4);
  assert.equal(valueAt('max(min(1, 5), 3) + abs(-1)'), 4);
});

test('names lists each value name once, in order of first use', () => {
  const scope = scopeOf(
    { close: [1], open: [1], high: [1], low: [1], phase: [1], 'asia.low': [1], 'asia.high': [1] },
    { london: 1 },
    ['close', 'low', 'high'],
  );
  assert.deepEqual(compileExpression('phase == london and low < asia.low and close > asia.low', scope).names, ['phase', 'low', 'asia.low', 'close']);
  assert.deepEqual(compileExpression('close > open and close[1] < open and highest(high, 4) > close', scope).names, ['close', 'open', 'high']);
  assert.deepEqual(compileExpression('1 + 2', scope).names, []);
  assert.deepEqual(compileExpression('london == 1', scope).names, []);
});

test('the result does not share its names array between compiles', () => {
  const first = compileExpression('close > open', sampleScope);
  const second = compileExpression('high > low', sampleScope);
  assert.deepEqual(first.names, ['close', 'open']);
  assert.deepEqual(second.names, ['high', 'low']);
});

test('whitespace is free', () => {
  assert.equal(valueAt('  1\n+\t2  *   3 ==7 '), 1);
  assert.equal(valueAt('max (1,2)'), 2);
  assert.equal(valueAt('1<2'), 1);
});

test('an empty source asks for a condition', () => {
  assert.equal(failure(''), 'Write a condition, such as "close > asia.high".');
  assert.equal(failure('   \n '), 'Write a condition, such as "close > asia.high".');
});

test('an unknown name lists the sorted names, values and constants together', () => {
  const scope = scopeOf({ low: [1], close: [1], 'asia.low': [1] }, { london: 1, asia: 0, low: 3 });
  assert.equal(failure('close > lowe', scope), 'Unknown name "lowe" at 9. Names: asia, asia.low, close, london, low');
  assert.equal(failure('lowe', scope), 'Unknown name "lowe" at 1. Names: asia, asia.low, close, london, low');
});

test('an unknown name lists at most 60 names then an ellipsis', () => {
  const many = Object.fromEntries(Array.from({ length: 61 }, (_, index) => [`n${String(index).padStart(2, '0')}`, [1]]));
  const message = failure('nope', scopeOf(many));
  const names = message.slice(message.indexOf('Names: ') + 'Names: '.length);
  assert.ok(names.endsWith(', ...'));
  assert.equal(names.split(', ').length, 61);
  assert.equal(names.split(', ')[0], 'n00');
  assert.equal(names.split(', ')[59], 'n59');
  assert.ok(!names.includes('n60'));
  const exactly = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`n${String(index).padStart(2, '0')}`, [1]]));
  assert.ok(!failure('nope', scopeOf(exactly)).endsWith('...'));
});

test('a missing operand names the token before it', () => {
  assert.equal(failure('close >'), 'Expected a value after ">" at 7, but the condition ended.');
  assert.equal(failure('close > open and'), 'Expected a value after "and" at 14, but the condition ended.');
  assert.equal(failure('not'), 'Expected a value after "not" at 1, but the condition ended.');
  assert.equal(failure('1 +'), 'Expected a value after "+" at 3, but the condition ended.');
  assert.equal(failure('-'), 'Expected a value after "-" at 1, but the condition ended.');
  assert.equal(failure('close > and open > 1'), 'Expected a value (a number, name, function call or "(") but found "and" at 9.');
  assert.equal(failure('* 3'), 'Expected a value (a number, name, function call or "(") but found "*" at 1.');
  assert.equal(failure('()'), 'Expected a value (a number, name, function call or "(") but found ")" at 2.');
  assert.equal(failure('close > , 1'), 'Expected a value (a number, name, function call or "(") but found "," at 9.');
});

test('an unclosed parenthesis names the opening one', () => {
  assert.equal(failure('(close > open'), 'Missing ")" to close the "(" at 1.');
  assert.equal(failure('close > (open + 1'), 'Missing ")" to close the "(" at 9.');
  assert.equal(failure('(close > open low'), 'Expected ")" to close the "(" at 1, found "low" at 15.');
  assert.equal(failure('max(1, 2'), 'Missing ")" to close the call to "max" at 1.');
  assert.equal(failure('max(1 2)'), 'Expected "," or ")" in the call to "max" at 1, found "2" at 7.');
});

test('trailing input names the token and where it starts', () => {
  assert.equal(failure('close > open low'), 'Unexpected "low" at 14 after a complete expression. Join conditions with "and" or "or".');
  assert.equal(failure('1 2'), 'Unexpected "2" at 3 after a complete expression. Join conditions with "and" or "or".');
  assert.equal(failure('close > open)'), 'Unexpected ")" at 13 with no "(" before it.');
  assert.equal(failure('close[1][2]', scopeOf({ close: [1] })), 'Unexpected "[" at 9 after a complete expression. Join conditions with "and" or "or".');
});

test('a stray character is named with its position and a hint when there is one', () => {
  assert.equal(failure('close = open'), 'Unexpected character "=" at 7. Use "==" to compare.');
  assert.equal(failure('close > open & low'), 'Unexpected character "&" at 14. Use "and" or "&&" to join conditions.');
  assert.equal(failure('close > open | low'), 'Unexpected character "|" at 14. Use "or" or "||" to join conditions.');
  assert.equal(failure('close # 1'), 'Unexpected character "#" at 7.');
  assert.equal(failure('close > "x"'), 'Unexpected character """ at 9.');
  assert.equal(failure('1 + 2 ; 3'), 'Unexpected character ";" at 7.');
  assert.equal(failure('close ≥ 1'), 'Unexpected character "≥" at 7.');
});

test('and, or and not need true or false and quote the offending text', () => {
  assert.equal(failure('close and open > 1'), '"and" needs true or false on both sides; "close" is a number.');
  assert.equal(failure('open > 1 and close'), '"and" needs true or false on both sides; "close" is a number.');
  assert.equal(failure('true or low + 1'), '"or" needs true or false on both sides; "low + 1" is a number.');
  assert.equal(failure('close && true'), '"&&" needs true or false on both sides; "close" is a number.');
  assert.equal(failure('1 < 2 || close'), '"||" needs true or false on both sides; "close" is a number.');
  assert.equal(failure('not close'), '"not" needs true or false; "close" is a number.');
  assert.equal(failure('!close'), '"!" needs true or false; "close" is a number.');
  assert.equal(failure('not (close + 1)'), '"not" needs true or false; "close + 1" is a number.');
});

test('comparisons need numbers and quote the offending text', () => {
  assert.equal(failure('(phase == london) < 1', scopeOf({ phase: [1] }, { london: 1 })), '"<" compares numbers; "phase == london" is true or false.');
  assert.match(failure('phase == london < 1', scopeOf({ phase: [1] }, { london: 1 })), /^Cannot chain comparisons: "<" at 17 follows "phase == london"\./);
  assert.equal(failure('true == close'), '"==" compares numbers; "true" is true or false.');
  assert.equal(failure('close != (1 < 2)'), '"!=" compares numbers; "1 < 2" is true or false.');
  assert.match(failure('1 < 2 == 3 < 4'), /^Cannot chain comparisons: "==" at 7 follows "1 < 2"\./);
});

test('arithmetic and unary minus need numbers', () => {
  assert.equal(failure('close + (1 < 2)'), '"+" needs numbers on both sides; "1 < 2" is true or false.');
  assert.equal(failure('(1 < 2) - 1'), '"-" needs numbers on both sides; "1 < 2" is true or false.');
  assert.equal(failure('2 * true'), '"*" needs numbers on both sides; "true" is true or false.');
  assert.equal(failure('false / 2'), '"/" needs numbers on both sides; "false" is true or false.');
  assert.equal(failure('-(1 < 2)'), '"-" needs a number; "1 < 2" is true or false.');
});

test('an unknown function lists the functions', () => {
  assert.equal(
    failure('wma(close, 3)'),
    'Unknown function "wma" at 1. Functions: abs, min, max, highest, lowest, crossesAbove, crossesBelow, sweptAbove, sweptBelow, touches, sma, ema, rsi, stdev.',
  );
  assert.match(failure('close > 1 and Abs(close) > 1'), /^Unknown function "Abs" at 15\./);
  assert.match(failure('crossesabove(close, open)'), /^Unknown function "crossesabove" at 1\./);
});

test('a function with the wrong number of arguments shows an example', () => {
  assert.equal(failure('abs()'), '"abs" at 1 takes 1 argument, such as abs(close - open); found 0.');
  assert.equal(failure('abs(1, 2)'), '"abs" at 1 takes 1 argument, such as abs(close - open); found 2.');
  assert.equal(failure('min(1)'), '"min" at 1 takes 2 arguments, such as min(open, close); found 1.');
  assert.equal(failure('max(1, 2, 3)'), '"max" at 1 takes 2 arguments, such as max(open, close); found 3.');
  assert.equal(failure('highest(close)'), '"highest" at 1 takes 2 arguments, such as highest(high, 20); found 1.');
  assert.match(failure('crossesAbove(close)'), /^"crossesAbove" at 1 takes 2 arguments, such as crossesAbove\(close, asia\.high\); found 1\.$/);
  assert.match(failure('min(1,)'), /^Expected a value \(a number, name, function call or "\("\) but found "\)" at 7\.$/);
});

test('function arguments must be numbers', () => {
  assert.equal(failure('abs(1 < 2)'), '"abs" needs a number; "1 < 2" is true or false.');
  assert.equal(failure('min(1, true)'), '"min" needs numbers; "true" is true or false.');
  assert.equal(failure('max(1 < 2, 3)'), '"max" needs numbers; "1 < 2" is true or false.');
  assert.equal(failure('crossesAbove(close, 1 < 2)'), '"crossesAbove" needs numbers; "1 < 2" is true or false.');
  assert.equal(failure('crossesBelow(true, close)'), '"crossesBelow" needs numbers; "true" is true or false.');
});

test('a name used without its call parentheses is an unknown name', () => {
  assert.match(failure('max > 1'), /^Unknown name "max" at 1\./);
});

test('conditions can use functions, lookback and constants together', () => {
  const data = {
    phase: [0, 0, 1, 1, 1],
    low: [10, 9, 8, 7, 9],
    close: [10, 10, 9, 8, 10],
    'asia.low': [NAN, NAN, 9, 9, 9],
  };
  const constants = { asia: 0, london: 1 };
  const compiled = compileExpression('phase == london and low < asia.low and close > asia.low', scopeOf(data, constants));
  assert.deepEqual([0, 1, 2, 3, 4].map(compiled.evaluate), [0, 0, 0, 0, 0]);
  const sweep = compileExpression('phase == london and low < asia.low and close[1] > asia.low and close >= asia.low', scopeOf(data, constants));
  assert.deepEqual([0, 1, 2, 3, 4].map(sweep.evaluate), [0, 0, 1, 0, 0]);
});

test('a ten node expression evaluates over 100000 bars well within the time budget', (context) => {
  const bars = 100_000;
  const scope: ExpressionScope = {
    values: {
      open: (index) => index % 13,
      close: (index) => (index * 7) % 17,
      high: (index) => (index % 11) + 5,
      low: (index) => (index % 5) - 2,
    },
    series: new Set(['open', 'close', 'high', 'low']),
    constants: { london: 1 },
  };
  const compiled = compileExpression('close > open and high - low > 2 * abs(close - open) or low[1] < 0 and not (close == 3)', scope);
  assert.equal(compiled.type, 'boolean');
  const started = performance.now();
  let hits = 0;
  for (let index = 0; index < bars; index++) hits += compiled.evaluate(index);
  const elapsed = performance.now() - started;
  context.diagnostic(`evaluated ${bars} bars in ${elapsed.toFixed(2)} ms`);
  assert.ok(hits > 0 && hits < bars);
  assert.ok(elapsed < 500, `took ${elapsed} ms`);
});

test('indicators read any number over n bars, filled in bar order', () => {
  const close = [1, 2, 3, 4, 5, 6];
  assert.deepEqual([0, 1, 2, 3, 5].map(compileExpression('sma(close, 3)', scopeOf({ close })).evaluate), [NaN, NaN, 2, 3, 5]);
  assert.equal(valueAt('sma(close - 1, 2)', 1, { close }), 0.5);
  const ema = compileExpression('ema(close, 3)', scopeOf({ close }));
  assert.equal(ema.evaluate(2), 2, 'seeded with the simple average of the first three');
  assert.equal(ema.evaluate(3), 3, 'then half the new value and half the last: 0.5 * 4 + 0.5 * 2');
  assert.equal(valueAt('stdev(close, 2)', 1, { close }), 0.5);
  assert.equal(valueAt('rsi(close, 3)', 3, { close }), 100, 'only gains');
  assert.equal(valueAt('rsi(close, 2)', 2, { close: [3, 2, 1] }), 0, 'only losses');
});

test('an indicator on a higher timeframe reads that timeframe\'s closed bars', () => {
  const frame = { values: { close: reader([10, 20, 30]) }, latest: (index: number) => [-1, -1, 0, 0, 1, 2][index] ?? -1 };
  const scope = { ...scopeOf({ close: [1, 1, 1, 1, 1, 1], high: [1], low: [1] }), frames: { h1: () => frame, m15: () => null } };
  assert.deepEqual([0, 2, 3, 4, 5].map(compileExpression('sma(close, 2, h1)', scope).evaluate), [NaN, NaN, NaN, 15, 25]);
  assert.match(failure('sma(close, 2, d1)', scope), /takes a timeframe as its third argument \(h1, m15\); found "d1"/);
  assert.match(failure('sma(close, 2, m15)', scope), /"m15" at 15 is not above this market's own timeframe/);
  assert.match(failure('sma(high, 2, h1)', scope), /On h1, "sma" reads one of close; "high" is not one/);
  assert.match(failure('sma(close, 0)', scope), /whole number from 1 to 1000 as its length/);
  assert.match(failure('ema(close)', scope), /takes 2 arguments and an optional timeframe/);
});

test('a sweep trades through a level and closes back; touches reaches a zone', () => {
  const data = { high: [1.2, 1.2], low: [0.9, 1.05], close: [1.0, 1.1], level: [1.1, 1.1] };
  assert.deepEqual([0, 1].map(compileExpression('sweptAbove(level)', scopeOf(data)).evaluate), [1, 0]);
  assert.deepEqual([0, 1].map(compileExpression('sweptBelow(0.95)', scopeOf(data)).evaluate), [1, 0]);
  assert.equal(valueAt('touches(1.3, 1.25)', 0, data), 0);
  assert.equal(valueAt('touches(1.25, 1.15)', 0, data), 1, 'in either order');
});
