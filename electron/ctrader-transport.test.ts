import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeCTrader } from './ctrader-fixtures';
import { payloadTypes, type Frame } from './ctrader-messages';
import { CTraderConnection, CTraderError } from './ctrader-transport';

test('replies are matched to their request by clientMsgId and other frames are events', async () => {
  const server = new FakeCTrader();
  const connection = await CTraderConnection.open('wss://demo.ctraderapi.com:5035', server.openSocket);
  const events: Frame[] = [];
  connection.on('frame', (frame: Frame) => events.push(frame));
  const [first, second] = await Promise.all([
    connection.request(payloadTypes.applicationAuthReq, { clientId: 'id', clientSecret: 'secret' }),
    connection.request(payloadTypes.traderReq, { ctidTraderAccountId: 9001 }),
  ]);
  assert.equal(first.payloadType, payloadTypes.applicationAuthRes);
  assert.equal(second.payloadType, payloadTypes.traderRes);
  server.socket.push(payloadTypes.spotEvent, { ctidTraderAccountId: 9001, symbolId: 1, bid: 110_000 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(events.map((frame) => frame.payloadType), [payloadTypes.spotEvent]);
  connection.close();
});

test('an error reply rejects its request with cTrader\'s code', async () => {
  const server = new FakeCTrader();
  const connection = await CTraderConnection.open('wss://demo', server.openSocket);
  await assert.rejects(connection.request(payloadTypes.accountAuthReq, { ctidTraderAccountId: 1, accessToken: 'wrong' }), (error: unknown) => error instanceof CTraderError && error.code === 'CH_ACCESS_TOKEN_INVALID');
  connection.close();
});

test('a rate-limit refusal is retried after the wait cTrader asks for', async () => {
  const server = new FakeCTrader();
  let refusals = 1;
  server.handlers.set(payloadTypes.traderReq, () => refusals-- > 0
    ? { type: payloadTypes.oaErrorRes, payload: { errorCode: 'REQUEST_FREQUENCY_EXCEEDED', retryAfter: 0 } }
    : { type: payloadTypes.traderRes, payload: { ctidTraderAccountId: 1, trader: server.trader } });
  const connection = await CTraderConnection.open('wss://demo', server.openSocket);
  const reply = await connection.request(payloadTypes.traderReq, { ctidTraderAccountId: 1 });
  assert.equal(reply.payloadType, payloadTypes.traderRes);
  assert.equal(server.requests(payloadTypes.traderReq).length, 2);
  connection.close();
});

test('historical requests go at most five a second', async () => {
  const server = new FakeCTrader();
  const connection = await CTraderConnection.open('wss://demo', server.openSocket);
  const started = Date.now();
  await Promise.all(Array.from({ length: 6 }, () => connection.request(payloadTypes.getTrendbarsReq, { ctidTraderAccountId: 1, fromTimestamp: 0, toTimestamp: 1, period: 5, symbolId: 1 })));
  assert.ok(Date.now() - started >= 1_000, 'the sixth waits for the window');
  connection.close();
});

test('waiting requests fail and closed is emitted once when the socket goes', async () => {
  const server = new FakeCTrader();
  server.handlers.set(payloadTypes.traderReq, () => undefined);
  const connection = await CTraderConnection.open('wss://demo', server.openSocket);
  const closed: string[] = [];
  connection.on('closed', (reason: string) => closed.push(reason));
  const waiting = connection.request(payloadTypes.traderReq, { ctidTraderAccountId: 1 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(server.requests(payloadTypes.traderReq).length, 1);
  server.socket.close();
  await assert.rejects(waiting, /closed/);
  assert.equal(closed.length, 1);
  assert.equal(connection.closed, true);
  await assert.rejects(connection.request(payloadTypes.traderReq, { ctidTraderAccountId: 1 }), /closed/);
});
