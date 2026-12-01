import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { decodeFrame, encodeFrame, payloadTypes, type Frame, type PayloadType, type RawError } from './ctrader-messages';

export interface CTraderSocket {
  send(data: Uint8Array): void;
  close(): void;
  on(event: 'open', listener: () => void): this;
  on(event: 'message', listener: (data: Uint8Array) => void): this;
  on(event: 'close', listener: () => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
}

export type OpenCTraderSocket = (url: string) => CTraderSocket;

// Port 5035 takes binary ProtoMessage frames over WebSocket as well as over TLS; one frame is one message.
export const openCTraderSocket: OpenCTraderSocket = (url) => new WebSocket(url, { handshakeTimeout: 10_000 }) as unknown as CTraderSocket;

export class CTraderError extends Error {
  constructor(readonly code: string, message: string, readonly retryAfterMs?: number) {
    super(message);
  }
}

export interface RequestOptions {
  readonly timeout?: number;
}

interface Pending {
  readonly timer: NodeJS.Timeout;
  readonly reject: (error: Error) => void;
  readonly resolve: (frame: Frame) => void;
}

interface Lane {
  readonly sent: number[];
  readonly limit: number;
  queue: Promise<void>;
}

const OPEN_TIMEOUT = 15_000;
const REQUEST_TIMEOUT = 30_000;
const HEARTBEAT_INTERVAL = 10_000;
const RATE_WINDOW = 1_050;
const RATE_RETRIES = 3;

// Spotware allows 5 historical requests a second per connection and 50 of anything else.
const historical = new Set<number>([payloadTypes.getTrendbarsReq, payloadTypes.dealListReq, payloadTypes.orderListReq, payloadTypes.cashFlowHistoryListReq]);
const errorTypes = new Set<number>([payloadTypes.errorRes, payloadTypes.oaErrorRes, payloadTypes.orderErrorEvent]);
const rateCodes = new Set(['BLOCKED_PAYLOAD_TYPE', 'REQUEST_FREQUENCY_EXCEEDED']);

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function errorOf(frame: Frame): CTraderError {
  const raw = frame.payload as unknown as RawError;
  const code = raw.errorCode ?? 'UNKNOWN_ERROR';
  const retryAfterMs = raw.retryAfter ? raw.retryAfter * 1000 : undefined;
  return new CTraderError(code, raw.description ? `${raw.description} (${code})` : `cTrader refused the request (${code})`, retryAfterMs);
}

// One open WebSocket to a cTrader Open API proxy. Replies are matched to requests by clientMsgId;
// every other frame (spots, executions, a second reply to the same request) is emitted as 'frame'.
// 'closed' is emitted once, when the socket goes, after every waiting request has been refused.
export class CTraderConnection extends EventEmitter {
  private serial = 0;
  private isClosed = false;
  private heartbeat?: NodeJS.Timeout;
  private readonly pending = new Map<string, Pending>();
  private readonly lanes = { historical: { sent: [] as number[], limit: 5, queue: Promise.resolve() }, general: { sent: [] as number[], limit: 50, queue: Promise.resolve() } };

  private constructor(private readonly socket: CTraderSocket) { super(); }

  static open(url: string, openSocket: OpenCTraderSocket = openCTraderSocket, timeout = OPEN_TIMEOUT): Promise<CTraderConnection> {
    return new Promise((resolve, reject) => {
      let socket: CTraderSocket;
      try { socket = openSocket(url); } catch (error) { reject(error as Error); return; }
      const connection = new CTraderConnection(socket);
      let isSettled = false;
      const settle = (error?: Error) => {
        if (isSettled) return;
        isSettled = true;
        clearTimeout(timer);
        if (error) {
          connection.close();
          reject(error);
        } else resolve(connection);
      };
      const timer = setTimeout(() => settle(new Error(`cTrader at ${url} did not answer in time`)), timeout);
      socket.on('open', () => {
        connection.heartbeat = setInterval(() => connection.post(payloadTypes.heartbeatEvent, {}), HEARTBEAT_INTERVAL);
        connection.heartbeat.unref?.();
        settle();
      });
      socket.on('message', (data) => connection.receive(data));
      socket.on('error', (error) => {
        if (!isSettled) settle(new Error(`cTrader at ${url} could not be reached: ${error.message}`));
      });
      socket.on('close', () => {
        connection.shutDown('The cTrader connection closed');
        settle(new Error(`cTrader at ${url} closed the connection`));
      });
    });
  }

  get closed(): boolean { return this.isClosed; }

  async request(payloadType: PayloadType, payload: Readonly<Record<string, unknown>>, options: RequestOptions = {}): Promise<Frame> {
    for (let tries = 0; ; tries++) {
      try {
        return await this.attempt(payloadType, payload, options);
      } catch (error) {
        if (!(error instanceof CTraderError) || !rateCodes.has(error.code) || tries >= RATE_RETRIES) throw error;
        await wait(error.retryAfterMs ?? 1_000);
      }
    }
  }

  // A message that expects no reply, such as a heartbeat.
  post(payloadType: PayloadType, payload: Readonly<Record<string, unknown>>): void {
    if (this.isClosed) return;
    try { this.socket.send(encodeFrame(payloadType, payload)); } catch { this.shutDown('The cTrader connection failed while sending'); }
  }

  close(): void {
    this.shutDown('The cTrader connection was closed');
    try { this.socket.close(); } catch { /* already gone */ }
  }

  private async attempt(payloadType: PayloadType, payload: Readonly<Record<string, unknown>>, options: RequestOptions): Promise<Frame> {
    await this.admit(historical.has(payloadType) ? this.lanes.historical : this.lanes.general);
    if (this.isClosed) throw new Error('The cTrader connection is closed');
    const clientMsgId = `ot5-${++this.serial}`;
    const frame = await new Promise<Frame>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(clientMsgId);
        reject(new Error('cTrader did not answer in time'));
      }, options.timeout ?? REQUEST_TIMEOUT);
      this.pending.set(clientMsgId, { timer, resolve, reject });
      try { this.socket.send(encodeFrame(payloadType, payload, clientMsgId)); } catch (error) {
        clearTimeout(timer);
        this.pending.delete(clientMsgId);
        reject(error as Error);
      }
    });
    if (errorTypes.has(frame.payloadType)) throw errorOf(frame);
    return frame;
  }

  // Waits for a slot in the lane's one-second window; sends within a lane keep their order.
  private admit(lane: Lane): Promise<void> {
    const turn = lane.queue.then(async () => {
      for (;;) {
        const now = Date.now();
        while (lane.sent.length && now - lane.sent[0] >= RATE_WINDOW) lane.sent.shift();
        if (lane.sent.length < lane.limit) {
          lane.sent.push(now);
          return;
        }
        await wait(RATE_WINDOW - (now - lane.sent[0]));
      }
    });
    lane.queue = turn.catch(() => undefined);
    return turn;
  }

  private receive(data: Uint8Array): void {
    let frame: Frame;
    try { frame = decodeFrame(data); } catch (error) {
      this.emit('journal', `A cTrader message could not be read: ${(error as Error).message}`);
      return;
    }
    if (frame.payloadType === payloadTypes.heartbeatEvent) return;
    const waiting = frame.clientMsgId ? this.pending.get(frame.clientMsgId) : undefined;
    if (waiting) {
      clearTimeout(waiting.timer);
      this.pending.delete(frame.clientMsgId!);
      waiting.resolve(frame);
    }
    // Executions answer the request and are events too: positions and orders change with them.
    if (!waiting || frame.payloadType === payloadTypes.executionEvent) this.emit('frame', frame);
  }

  private shutDown(reason: string): void {
    if (this.isClosed) return;
    this.isClosed = true;
    clearInterval(this.heartbeat);
    for (const waiting of this.pending.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error(reason));
    }
    this.pending.clear();
    this.emit('closed', reason);
  }
}
