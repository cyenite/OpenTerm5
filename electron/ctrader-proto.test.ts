import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeFrame, encodeFrame, payloadTypes } from './ctrader-messages';
import { decode, encode, field } from './ctrader-proto';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const bytes = (text: string) => Uint8Array.from(Buffer.from(text.replace(/\s/g, ''), 'hex'));

test('encodes the ProtoMessage envelope as protoc does', () => {
  const schema = { payloadType: field(1, 'uint32'), payload: field(2, 'bytes'), clientMsgId: field(3, 'string') };
  assert.equal(hex(encode(schema, { payloadType: 2100, clientMsgId: 'a' })), '08b4101a0161');
  assert.equal(hex(encode(schema, { payloadType: 51, payload: new Uint8Array(0) })), '08331200');
});

test('negative int64 and int32 take ten bytes, as two\'s complement varints', () => {
  const schema = { swap: field(4, 'int64'), digits: field(2, 'int32') };
  const encoded = encode(schema, { swap: -1, digits: -2 });
  assert.equal(hex(encoded), '20ffffffffffffffffff01' + '10feffffffffffffffff01');
  assert.deepEqual(decode(schema, encoded), { swap: -1, digits: -2 });
});

test('doubles are little-endian fixed64 and large ids survive a round trip', () => {
  const schema = { price: field(5, 'double'), positionId: field(1, 'int64'), when: field(9, 'uint64') };
  const encoded = encode(schema, { price: 1.5, positionId: 2 ** 40 + 7, when: 1_764_000_000_000 });
  assert.ok(hex(encoded).includes('29000000000000f83f'));
  assert.deepEqual(decode(schema, encoded), { price: 1.5, positionId: 2 ** 40 + 7, when: 1_764_000_000_000 });
});

test('repeated fields decode both one-tag-each and packed, and default to empty', () => {
  const schema = { ids: field(3, 'int64', true), name: field(2, 'string') };
  assert.deepEqual(decode(schema, bytes('1801 1802 1803')), { ids: [1, 2, 3] });
  assert.deepEqual(decode(schema, bytes('1a03 010203')), { ids: [1, 2, 3] });
  assert.deepEqual(decode(schema, bytes('1202 6869')), { ids: [], name: 'hi' });
  assert.equal(hex(encode(schema, { ids: [1, 2] })), '18011802');
});

test('unknown fields of every wire type are skipped', () => {
  const schema = { name: field(2, 'string') };
  const unknown = '4801' + '5108' + '00'.repeat(7) + '5a0161' + '65' + '00'.repeat(4);
  assert.deepEqual(decode(schema, bytes(`${unknown}1202 6f6b`)), { name: 'ok' });
});

test('truncated messages are refused instead of read past their end', () => {
  const schema = { name: field(2, 'string'), id: field(1, 'int64') };
  assert.throws(() => decode(schema, bytes('1205 6869')), /past the end/);
  assert.throws(() => decode(schema, bytes('08ff')), /past the end/);
});

test('embedded messages and frames round-trip through the message tables', () => {
  const frame = encodeFrame(payloadTypes.getTrendbarsRes, {
    ctidTraderAccountId: 42, period: 5, hasMore: true, symbolId: 1,
    trendbar: [{ volume: 120, low: 108_000, deltaOpen: 15, deltaHigh: 40, deltaClose: 22, utcTimestampInMinutes: 29_400_000 }],
  }, 'ot5-9');
  const decoded = decodeFrame(frame);
  assert.equal(decoded.payloadType, payloadTypes.getTrendbarsRes);
  assert.equal(decoded.clientMsgId, 'ot5-9');
  assert.deepEqual(decoded.payload, {
    ctidTraderAccountId: 42, period: 5, hasMore: true, symbolId: 1,
    trendbar: [{ volume: 120, low: 108_000, deltaOpen: 15, deltaHigh: 40, deltaClose: 22, utcTimestampInMinutes: 29_400_000 }],
  });
});

test('a frame of a payload type without a table decodes with an empty payload', () => {
  const envelope = encode({ payloadType: field(1, 'uint32'), payload: field(2, 'bytes') }, { payloadType: 2198, payload: bytes('0801') });
  assert.deepEqual(decodeFrame(envelope), { payloadType: 2198, payload: {} });
});
