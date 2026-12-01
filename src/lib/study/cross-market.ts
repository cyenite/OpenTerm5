const FLAT = 1e-12;
const MIN_PAIRS = 3;
const REBUILD_EVERY = 1000;

export interface Lag {
  readonly lag: number;
  readonly correlation: number;
}

export interface PairReturns {
  readonly base: string;
  readonly quote: string;
  readonly returns: Float64Array;
}

export function alignAsOf(baseTimes: Float64Array, peerTimes: Float64Array, maxAge: number): Int32Array {
  const mapping = new Int32Array(baseTimes.length);
  let latest = -1;
  for (let i = 0; i < baseTimes.length; i++) {
    const time = baseTimes[i];
    while (latest + 1 < peerTimes.length && peerTimes[latest + 1] <= time) latest++;
    mapping[i] = latest >= 0 && time - peerTimes[latest] <= maxAge ? latest : -1;
  }
  return mapping;
}

export function pick(values: Float64Array, mapping: Int32Array): Float64Array {
  const picked = new Float64Array(mapping.length);
  for (let i = 0; i < mapping.length; i++) picked[i] = mapping[i] < 0 ? NaN : values[mapping[i]];
  return picked;
}

export function logReturns(closes: Float64Array): Float64Array {
  const returns = new Float64Array(closes.length).fill(NaN);
  for (let i = 1; i < closes.length; i++) {
    const previous = closes[i - 1];
    const close = closes[i];
    if (previous > 0 && close > 0 && Number.isFinite(previous) && Number.isFinite(close)) returns[i] = Math.log(close / previous);
  }
  return returns;
}

// Spread is a sum of squared deviations and total the sum of squares: a constant series has rounding noise
// for spread, which must not read as variance.
function isFlat(spread: number, total: number): boolean {
  return !(spread > FLAT * total);
}

function clampUnit(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

export function correlation(a: Float64Array, b: Float64Array): number {
  const length = Math.min(a.length, b.length);
  let count = 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) continue;
    count++;
    sumA += a[i];
    sumB += b[i];
  }
  if (count < MIN_PAIRS) return NaN;
  const meanA = sumA / count;
  const meanB = sumB / count;
  let spreadA = 0;
  let spreadB = 0;
  let together = 0;
  for (let i = 0; i < length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) continue;
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    spreadA += da * da;
    spreadB += db * db;
    together += da * db;
  }
  if (isFlat(spreadA, spreadA + count * meanA * meanA) || isFlat(spreadB, spreadB + count * meanB * meanB)) return NaN;
  return clampUnit(together / Math.sqrt(spreadA * spreadB));
}

interface Sums {
  count: number;
  a: number;
  b: number;
  aa: number;
  bb: number;
  ab: number;
}

function sumsOf(a: Float64Array, b: Float64Array, from: number, until: number): Sums {
  const sums: Sums = { count: 0, a: 0, b: 0, aa: 0, bb: 0, ab: 0 };
  for (let i = from; i < until; i++) {
    if (Number.isFinite(a[i]) && Number.isFinite(b[i])) include(sums, a[i], b[i], 1);
  }
  return sums;
}

function include(sums: Sums, x: number, y: number, sign: 1 | -1): void {
  sums.count += sign;
  sums.a += sign * x;
  sums.b += sign * y;
  sums.aa += sign * x * x;
  sums.bb += sign * y * y;
  sums.ab += sign * x * y;
}

function correlationOf(sums: Sums): number {
  const spreadA = sums.aa - (sums.a * sums.a) / sums.count;
  const spreadB = sums.bb - (sums.b * sums.b) / sums.count;
  if (isFlat(spreadA, sums.aa) || isFlat(spreadB, sums.bb)) return NaN;
  return clampUnit((sums.ab - (sums.a * sums.b) / sums.count) / Math.sqrt(spreadA * spreadB));
}

export function rollingCorrelation(a: Float64Array, b: Float64Array, window: number): Float64Array {
  const length = Math.min(a.length, b.length);
  const result = new Float64Array(length).fill(NaN);
  if (!(window >= MIN_PAIRS)) return result;
  let sums: Sums = { count: 0, a: 0, b: 0, aa: 0, bb: 0, ab: 0 };
  let steps = 0;
  for (let i = 0; i < length; i++) {
    if (Number.isFinite(a[i]) && Number.isFinite(b[i])) include(sums, a[i], b[i], 1);
    const leaving = i - window;
    if (leaving >= 0 && Number.isFinite(a[leaving]) && Number.isFinite(b[leaving])) include(sums, a[leaving], b[leaving], -1);
    if (i < window - 1) continue;
    if (++steps % REBUILD_EVERY === 0) sums = sumsOf(a, b, i - window + 1, i + 1);
    if (sums.count >= MIN_PAIRS && sums.count * 2 >= window) result[i] = correlationOf(sums);
  }
  return result;
}

export function leadLag(a: Float64Array, b: Float64Array, maxLag: number): Lag[] {
  const length = Math.min(a.length, b.length);
  const lags: Lag[] = [];
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const shift = Math.abs(lag);
    const overlap = Math.max(0, length - shift);
    const ahead = lag >= 0 ? a.subarray(shift, shift + overlap) : a.subarray(0, overlap);
    const behind = lag >= 0 ? b.subarray(0, overlap) : b.subarray(shift, shift + overlap);
    lags.push({ lag, correlation: correlation(ahead, behind) });
  }
  return lags;
}

function rootOf(parent: Int32Array, node: number): number {
  let current = node;
  while (parent[current] !== current) {
    parent[current] = parent[parent[current]];
    current = parent[current];
  }
  return current;
}

// The matrix is symmetric positive definite once J is added, so partial pivoting is for safety rather than need.
function solve(matrix: Float64Array, rhs: Float64Array, size: number): void {
  for (let column = 0; column < size; column++) {
    let pivot = column;
    for (let row = column + 1; row < size; row++) {
      if (Math.abs(matrix[row * size + column]) > Math.abs(matrix[pivot * size + column])) pivot = row;
    }
    if (pivot !== column) {
      for (let c = column; c < size; c++) {
        const held = matrix[column * size + c];
        matrix[column * size + c] = matrix[pivot * size + c];
        matrix[pivot * size + c] = held;
      }
      const held = rhs[column];
      rhs[column] = rhs[pivot];
      rhs[pivot] = held;
    }
    const diagonal = matrix[column * size + column];
    for (let row = column + 1; row < size; row++) {
      const factor = matrix[row * size + column] / diagonal;
      if (factor === 0) continue;
      for (let c = column; c < size; c++) matrix[row * size + c] -= factor * matrix[column * size + c];
      rhs[row] -= factor * rhs[column];
    }
  }
  for (let row = size - 1; row >= 0; row--) {
    let rest = rhs[row];
    for (let c = row + 1; c < size; c++) rest -= matrix[row * size + c] * rhs[c];
    rhs[row] = rest / matrix[row * size + row];
  }
}

export function currencyReturns(currencies: readonly string[], pairs: readonly PairReturns[]): Float64Array[] {
  const count = currencies.length;
  const length = pairs.length > 0 ? pairs[0].returns.length : 0;
  const result = currencies.map(() => new Float64Array(length).fill(NaN));
  const positions = new Map<string, number>();
  currencies.forEach((currency, position) => {
    if (!positions.has(currency)) positions.set(currency, position);
  });
  const used = pairs.filter((pair) => {
    const base = positions.get(pair.base);
    const quote = positions.get(pair.quote);
    return base !== undefined && quote !== undefined && base !== quote;
  });
  const bases = Int32Array.from(used, (pair) => positions.get(pair.base)!);
  const quotes = Int32Array.from(used, (pair) => positions.get(pair.quote)!);
  const parent = new Int32Array(count);
  const sizes = new Int32Array(count);
  const members = new Int32Array(count);
  const places = new Int32Array(count);
  const matrix = new Float64Array(count * count);
  const rhs = new Float64Array(count);

  for (let t = 0; t < length; t++) {
    for (let c = 0; c < count; c++) {
      parent[c] = c;
      sizes[c] = 1;
    }
    let isAny = false;
    for (let p = 0; p < used.length; p++) {
      if (!Number.isFinite(used[p].returns[t])) continue;
      isAny = true;
      const first = rootOf(parent, bases[p]);
      const second = rootOf(parent, quotes[p]);
      if (first === second) continue;
      parent[second] = first;
      sizes[first] += sizes[second];
    }
    if (!isAny) continue;

    let chosen = -1;
    let largest = 1;
    for (let c = 0; c < count; c++) {
      const root = rootOf(parent, c);
      if (sizes[root] > largest) {
        largest = sizes[root];
        chosen = root;
      }
    }
    if (chosen < 0) continue;

    for (let c = 0, m = 0; c < count; c++) {
      if (rootOf(parent, c) === chosen) {
        members[m] = c;
        places[c] = m++;
      } else {
        places[c] = -1;
      }
    }
    matrix.fill(1, 0, largest * largest);
    rhs.fill(0, 0, largest);
    for (let p = 0; p < used.length; p++) {
      const value = used[p].returns[t];
      const base = places[bases[p]];
      const quote = places[quotes[p]];
      if (!Number.isFinite(value) || base < 0) continue;
      matrix[base * largest + base] += 1;
      matrix[quote * largest + quote] += 1;
      matrix[base * largest + quote] -= 1;
      matrix[quote * largest + base] -= 1;
      rhs[base] += value;
      rhs[quote] -= value;
    }
    solve(matrix, rhs, largest);
    for (let m = 0; m < largest; m++) result[members[m]][t] = rhs[m];
  }
  return result;
}
