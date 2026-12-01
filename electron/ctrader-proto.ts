// Protocol Buffers wire format for cTrader's Open API (proto2), driven by small field tables instead
// of generated classes: the app only needs a few dozen messages, and the tables read like the .proto.

export type ScalarKind = 'int32' | 'int64' | 'uint32' | 'uint64' | 'enum' | 'bool' | 'double' | 'string' | 'bytes';

export interface FieldSpec {
  readonly id: number;
  readonly kind: ScalarKind | Schema;
  readonly isRepeated?: boolean;
}

export type Schema = { readonly [name: string]: FieldSpec };

export type Decoded = Record<string, unknown>;

const VARINT = 0;
const FIXED64 = 1;
const DELIMITED = 2;
const FIXED32 = 5;
const UINT64 = 2n ** 64n;

const numericKinds = new Set<ScalarKind>(['int32', 'int64', 'uint32', 'uint64', 'enum', 'bool', 'double']);

export const field = (id: number, kind: ScalarKind | Schema, isRepeated = false): FieldSpec => ({ id, kind, isRepeated });

const wireTypeOf = (kind: ScalarKind | Schema) => typeof kind !== 'string' || kind === 'string' || kind === 'bytes' ? DELIMITED : kind === 'double' ? FIXED64 : VARINT;

class Writer {
  private readonly bytes: number[] = [];

  varint(value: bigint | number): void {
    let rest = typeof value === 'bigint' ? BigInt.asUintN(64, value) : value < 0 ? BigInt.asUintN(64, BigInt(value)) : value;
    if (typeof rest === 'number') {
      while (rest >= 0x80) {
        this.bytes.push((rest % 0x80) | 0x80);
        rest = Math.floor(rest / 0x80);
      }
      this.bytes.push(rest);
      return;
    }
    while (rest >= 0x80n) {
      this.bytes.push(Number(rest & 0x7fn) | 0x80);
      rest >>= 7n;
    }
    this.bytes.push(Number(rest));
  }

  raw(bytes: Uint8Array): void {
    for (const byte of bytes) this.bytes.push(byte);
  }

  finish(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

function writeScalar(writer: Writer, kind: ScalarKind, value: unknown): void {
  switch (kind) {
    case 'bool': writer.varint(value ? 1 : 0); return;
    case 'double': {
      const bytes = new Uint8Array(8);
      new DataView(bytes.buffer).setFloat64(0, Number(value), true);
      writer.raw(bytes);
      return;
    }
    case 'string': {
      const bytes = new TextEncoder().encode(String(value));
      writer.varint(bytes.length);
      writer.raw(bytes);
      return;
    }
    case 'bytes': {
      const bytes = value as Uint8Array;
      writer.varint(bytes.length);
      writer.raw(bytes);
      return;
    }
    default: {
      if (typeof value !== 'number' && typeof value !== 'bigint') throw new TypeError(`A ${kind} field needs a number`);
      if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new RangeError(`${value} is not a whole number a ${kind} field can carry`);
      writer.varint(value);
    }
  }
}

// Fields are written in table order; undefined and null values are left out. Repeated scalars are
// written one tag each, as proto2 expects unless a field is declared packed.
export function encode(schema: Schema, message: Readonly<Record<string, unknown>>): Uint8Array {
  const writer = new Writer();
  for (const [name, spec] of Object.entries(schema)) {
    const value = message[name];
    if (value === undefined || value === null) continue;
    const values = spec.isRepeated ? value as readonly unknown[] : [value];
    for (const item of values) {
      writer.varint(spec.id * 8 + wireTypeOf(spec.kind));
      if (typeof spec.kind === 'string') writeScalar(writer, spec.kind, item);
      else writeScalar(writer, 'bytes', encode(spec.kind, item as Record<string, unknown>));
    }
  }
  return writer.finish();
}

class Reader {
  offset = 0;

  constructor(readonly bytes: Uint8Array, readonly end = bytes.length) {}

  get isDone(): boolean { return this.offset >= this.end; }

  varint(): bigint {
    let result = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (this.offset >= this.end) throw new RangeError('A protobuf varint runs past the end of its message');
      const byte = this.bytes[this.offset++];
      result |= BigInt(byte & 0x7f) << shift;
      if (byte < 0x80) return result;
    }
    throw new RangeError('A protobuf varint is longer than ten bytes');
  }

  take(length: number): Uint8Array {
    if (length < 0 || this.offset + length > this.end) throw new RangeError('A protobuf field runs past the end of its message');
    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  skip(wireType: number): void {
    if (wireType === VARINT) this.varint();
    else if (wireType === FIXED64) this.take(8);
    else if (wireType === DELIMITED) this.take(Number(this.varint()));
    else if (wireType === FIXED32) this.take(4);
    else throw new RangeError(`Unsupported protobuf wire type ${wireType}`);
  }
}

function fromVarint(kind: ScalarKind, value: bigint): number | boolean {
  switch (kind) {
    case 'bool': return value !== 0n;
    case 'int32': return Number(BigInt.asIntN(32, value));
    case 'uint32': return Number(BigInt.asUintN(32, value));
    case 'uint64': return Number(value % UINT64);
    default: return Number(BigInt.asIntN(64, value));
  }
}

function readScalar(reader: Reader, kind: ScalarKind, wireType: number): unknown {
  if (kind === 'double') {
    if (wireType !== FIXED64) throw new RangeError('A double field must be eight fixed bytes');
    const bytes = reader.take(8);
    return new DataView(bytes.buffer, bytes.byteOffset, 8).getFloat64(0, true);
  }
  if (kind === 'string' || kind === 'bytes') {
    if (wireType !== DELIMITED) throw new RangeError(`A ${kind} field must be length-delimited`);
    const bytes = reader.take(Number(reader.varint()));
    return kind === 'string' ? new TextDecoder().decode(bytes) : Uint8Array.from(bytes);
  }
  if (wireType !== VARINT) throw new RangeError(`A ${kind} field must be a varint`);
  return fromVarint(kind, reader.varint());
}

// Unknown fields are skipped, so a newer server version stays readable. Repeated fields always come
// back as arrays, empty when absent; packed scalars are read as well as one tag each.
export function decode(schema: Schema, bytes: Uint8Array): Decoded {
  const byId = new Map(Object.entries(schema).map(([name, spec]) => [spec.id, { name, spec }]));
  const result: Decoded = {};
  for (const [name, spec] of Object.entries(schema)) if (spec.isRepeated) result[name] = [];
  const reader = new Reader(bytes);
  while (!reader.isDone) {
    const tag = Number(reader.varint());
    const id = Math.floor(tag / 8);
    const wireType = tag % 8;
    const entry = byId.get(id);
    if (!entry) {
      reader.skip(wireType);
      continue;
    }
    const { name, spec } = entry;
    if (typeof spec.kind !== 'string') {
      if (wireType !== DELIMITED) throw new RangeError(`${name} must be an embedded message`);
      const value = decode(spec.kind, reader.take(Number(reader.varint())));
      if (spec.isRepeated) (result[name] as unknown[]).push(value);
      else result[name] = value;
      continue;
    }
    if (spec.isRepeated && wireType === DELIMITED && numericKinds.has(spec.kind)) {
      const length = Number(reader.varint());
      if (reader.offset + length > reader.end) throw new RangeError(`${name} runs past the end of its message`);
      const packed = new Reader(reader.bytes, reader.offset + length);
      packed.offset = reader.offset;
      while (!packed.isDone) (result[name] as unknown[]).push(readScalar(packed, spec.kind, spec.kind === 'double' ? FIXED64 : VARINT));
      reader.offset = packed.end;
      continue;
    }
    const value = readScalar(reader, spec.kind, wireType);
    if (spec.isRepeated) (result[name] as unknown[]).push(value);
    else result[name] = value;
  }
  return result;
}
