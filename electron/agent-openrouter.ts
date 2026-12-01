import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AgentModel } from '../shared/agent';
import type { Fetch } from './agent-chat';

const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
const authorizeBase = 'https://openrouter.ai/auth';
const exchangeUrl = 'https://openrouter.ai/api/v1/auth/keys';

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export function authorizeUrl(callbackUrl: string, challenge: string, state: string): string {
  const query = new URLSearchParams({ callback_url: callbackUrl, code_challenge: challenge, code_challenge_method: 'S256', state, key_label: 'OpenTerm5' });
  return `${authorizeBase}?${query}`;
}

export async function exchangeCode(fetch: Fetch, code: string, verifier: string): Promise<string> {
  const response = await fetch(exchangeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
  });
  const body = await response.json().catch(() => null) as unknown;
  if (!response.ok) {
    const message = isObject(body) && isObject(body.error) && typeof body.error.message === 'string' ? body.error.message : `OpenRouter answered ${response.status}`;
    throw new Error(`OpenRouter sign-in failed: ${message}.`);
  }
  if (!isObject(body) || typeof body.key !== 'string' || !body.key) throw new Error('OpenRouter sign-in returned no key.');
  return body.key;
}

const page = (title: string, text: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:15px system-ui;background:#131722;color:#d1d4dc;display:grid;place-items:center;height:90vh"><div><h2>${title}</h2><p>${text}</p></div>`;

export interface SignInDeps {
  readonly fetch: Fetch;
  readonly openExternal: (url: string) => Promise<void> | void;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

// OpenRouter's PKCE flow for desktop apps: the browser comes back to a one-shot loopback listener
// (OpenRouter accepts localhost callbacks on any port), and the code is swapped for the user's key.
export async function signInWithOpenRouter(deps: SignInDeps): Promise<string> {
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(16).toString('base64url');
  const server = createServer();
  try {
    const code = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('OpenRouter sign-in timed out. Try again.')), deps.timeoutMs ?? SIGN_IN_TIMEOUT_MS);
      deps.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new Error('Sign-in cancelled.'));
      }, { once: true });
      server.on('request', (request, response) => {
        const url = new URL(request.url ?? '/', 'http://localhost');
        if (url.pathname !== '/callback') {
          response.writeHead(404).end();
          return;
        }
        const code = url.searchParams.get('code');
        if (url.searchParams.get('state') !== state || !code) {
          response.writeHead(400, { 'Content-Type': 'text/html' }).end(page('Sign-in failed', 'This link does not match the sign-in OpenTerm5 started. Start again from the AI Agent panel.'));
          return;
        }
        response.writeHead(200, { 'Content-Type': 'text/html' }).end(page('Connected to OpenTerm5', 'You can close this tab and go back to OpenTerm5.'));
        clearTimeout(timer);
        resolve(code);
      });
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        void Promise.resolve(deps.openExternal(authorizeUrl(`http://localhost:${port}/callback`, challenge, state))).catch(reject);
      });
    });
    return await exchangeCode(deps.fetch, code, verifier);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

// OpenRouter prices are strings in dollars per token; routers use "-1" for "varies".
function perMillion(value: unknown): number | null {
  const price = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(price) && price >= 0 ? Number((price * 1_000_000).toFixed(4)) : null;
}

// Both OpenRouter's catalogue and a bare OpenAI-compatible `/models` list, newest first when dated.
export function parseModels(body: unknown): AgentModel[] {
  const items = isObject(body) && Array.isArray(body.data) ? body.data : Array.isArray(body) ? body : [];
  return items
    .filter((item): item is Record<string, unknown> => isObject(item) && typeof item.id === 'string' && !!item.id)
    .map((item) => {
      const pricing = isObject(item.pricing) ? item.pricing : {};
      const model: AgentModel = {
        id: item.id as string,
        name: typeof item.name === 'string' && item.name ? item.name : item.id as string,
        contextLength: typeof item.context_length === 'number' ? item.context_length : null,
        inputPrice: perMillion(pricing.prompt),
        outputPrice: perMillion(pricing.completion),
        hasVision: isObject(item.architecture) && Array.isArray(item.architecture.input_modalities) && item.architecture.input_modalities.includes('image'),
      };
      return { model, created: typeof item.created === 'number' ? item.created : 0 };
    })
    .sort((left, right) => right.created - left.created)
    .map((entry) => entry.model);
}

// The newest Claude Sonnet when the list has one (a strong, affordable tool user), then any Claude,
// then whatever the provider lists first.
export function preferredModel(models: readonly AgentModel[]): string | null {
  const sonnet = models.find((model) => model.id.startsWith('anthropic/claude-sonnet'));
  const claude = models.find((model) => model.id.startsWith('anthropic/claude'));
  return (sonnet ?? claude ?? models[0])?.id ?? null;
}

export async function fetchModels(fetch: Fetch, baseUrl: string, key: string | null, isOpenRouter: boolean): Promise<AgentModel[]> {
  const url = `${baseUrl.replace(/\/+$/, '')}/models${isOpenRouter ? '?supported_parameters=tools' : ''}`;
  const response = await fetch(url, { method: 'GET', headers: key ? { Authorization: `Bearer ${key}` } : {} });
  if (!response.ok) throw new Error(`The model list could not be read (${response.status}).`);
  return parseModels(await response.json());
}
