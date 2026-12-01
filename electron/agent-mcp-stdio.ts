import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

// The chart tools for agents that only start MCP servers as commands (stdio), such as
// Antigravity: the agent runs this script with the app's own binary as Node, and it relays each
// JSON-RPC line to OpenTerm5's local MCP server and writes the answer back. It stands alone,
// importing nothing from the app, because it is copied out of the app archive to run.

export const bridgeUrlVariable = 'OPENTERM_MCP_URL';
export const bridgeTokenVariable = 'OPENTERM_MCP_TOKEN';

export interface StdioBridge {
  readonly url: string;
  readonly token: string;
  readonly input: Readable;
  readonly output: Writable;
  readonly fetch?: typeof fetch;
}

function failure(id: unknown, message: string): string {
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message } });
}

// Resolves when the input closes and every answer has been written.
export function runStdioBridge(bridge: StdioBridge): Promise<void> {
  const send = bridge.fetch ?? fetch;
  const pending = new Set<Promise<void>>();
  const write = (line: string) => { bridge.output.write(`${line}\n`); };
  const relay = async (line: string) => {
    let id: unknown = null;
    try {
      const message = JSON.parse(line) as { id?: unknown };
      id = message.id ?? null;
    } catch {
      write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'The line is not JSON.' } }));
      return;
    }
    try {
      const response = await send(bridge.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${bridge.token}` }, body: line });
      const text = await response.text();
      if (response.status === 202 || !text) return;
      if (!response.ok && id !== null) {
        write(failure(id, `OpenTerm5 refused the request (${response.status}). Is OpenTerm5 still open?`));
        return;
      }
      write(text);
    } catch (error) {
      if (id !== null) write(failure(id, `OpenTerm5 could not be reached: ${(error as Error).message}. Is OpenTerm5 still open?`));
    }
  };
  return new Promise((resolve) => {
    createInterface({ input: bridge.input })
      .on('line', (line) => {
        if (!line.trim()) return;
        const job = relay(line).finally(() => pending.delete(job));
        pending.add(job);
      })
      .on('close', () => { void Promise.all(pending).then(() => resolve()); });
  });
}

if (require.main === module) {
  const url = process.env[bridgeUrlVariable];
  const token = process.env[bridgeTokenVariable];
  if (!url || !token) {
    process.stderr.write(`${bridgeUrlVariable} and ${bridgeTokenVariable} must be set.\n`);
    process.exit(2);
  }
  void runStdioBridge({ url, token, input: process.stdin, output: process.stdout }).then(() => process.exit(0));
}
