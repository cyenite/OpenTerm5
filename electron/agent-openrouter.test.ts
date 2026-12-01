import assert from 'node:assert/strict';
import test from 'node:test';
import type { Fetch } from './agent-chat';
import { authorizeUrl, exchangeCode, parseModels, pkcePair, preferredModel, signInWithOpenRouter } from './agent-openrouter';

test('the PKCE challenge is the base64url SHA-256 of the verifier', async () => {
  const { verifier, challenge } = pkcePair();
  const { createHash } = await import('node:crypto');
  assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'));
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
});

test('the authorization URL carries the callback, challenge, state and label', () => {
  const url = new URL(authorizeUrl('http://localhost:5000/callback', 'abc', 'xyz'));
  assert.equal(url.origin + url.pathname, 'https://openrouter.ai/auth');
  assert.deepEqual(Object.fromEntries(url.searchParams), { callback_url: 'http://localhost:5000/callback', code_challenge: 'abc', code_challenge_method: 'S256', state: 'xyz', key_label: 'OpenTerm5' });
});

test('the code is exchanged for the key, and refusals are explained', async () => {
  let body: unknown = null;
  const ok: Fetch = async (_url, init) => { body = JSON.parse(String(init.body)); return Response.json({ key: 'sk-or-v1-abc' }); };
  assert.equal(await exchangeCode(ok, 'code1', 'verifier1'), 'sk-or-v1-abc');
  assert.deepEqual(body, { code: 'code1', code_verifier: 'verifier1', code_challenge_method: 'S256' });
  const refused: Fetch = async () => Response.json({ error: { message: 'Invalid code or code_verifier' } }, { status: 403 });
  await assert.rejects(exchangeCode(refused, 'c', 'v'), /Invalid code or code_verifier/);
  await assert.rejects(exchangeCode(async () => Response.json({}), 'c', 'v'), /returned no key/);
});

test('sign-in waits for the browser to come back with the matching state', async () => {
  const exchange: Fetch = async (url, init) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/auth/keys');
    assert.equal(JSON.parse(String(init.body)).code, 'the-code');
    return Response.json({ key: 'sk-or-v1-signed' });
  };
  const key = await signInWithOpenRouter({
    fetch: exchange,
    openExternal: async (address) => {
      const authorize = new URL(address);
      const callback = new URL(authorize.searchParams.get('callback_url')!);
      assert.equal(callback.hostname, 'localhost');
      const port = callback.port;
      const forged = await fetch(`http://127.0.0.1:${port}/callback?code=evil&state=wrong`);
      assert.equal(forged.status, 400);
      const real = await fetch(`http://127.0.0.1:${port}/callback?code=the-code&state=${authorize.searchParams.get('state')}`);
      assert.equal(real.status, 200);
      assert.match(await real.text(), /Connected to OpenTerm5/);
    },
  });
  assert.equal(key, 'sk-or-v1-signed');
});

test('sign-in gives up after its timeout or when cancelled', async () => {
  await assert.rejects(signInWithOpenRouter({ fetch: async () => Response.json({}), openExternal: () => undefined, timeoutMs: 20 }), /timed out/);
  const controller = new AbortController();
  const pending = signInWithOpenRouter({ fetch: async () => Response.json({}), openExternal: () => controller.abort(), signal: controller.signal, timeoutMs: 5000 });
  await assert.rejects(pending, /cancelled/);
});

test('models parse with prices per million, newest first, and router prices left out', () => {
  const models = parseModels({
    data: [
      { id: 'openai/old', name: 'Old', created: 100, context_length: 8000, pricing: { prompt: '0.000001', completion: '0.000002' } },
      { id: 'anthropic/claude-sonnet-9', name: 'Claude Sonnet 9', created: 300, context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text', 'image'] } },
      { id: 'openrouter/auto', name: 'Auto', created: 200, pricing: { prompt: '-1', completion: '-1' } },
      { name: 'no id' },
    ],
  });
  assert.deepEqual(models.map((model) => model.id), ['anthropic/claude-sonnet-9', 'openrouter/auto', 'openai/old']);
  assert.deepEqual(models[0], { id: 'anthropic/claude-sonnet-9', name: 'Claude Sonnet 9', contextLength: 200000, inputPrice: 3, outputPrice: 15, hasVision: true });
  assert.equal(models[2].hasVision, false);
  assert.equal(models[1].inputPrice, null);
  assert.deepEqual(parseModels({ object: 'list', data: [{ id: 'llama3.1' }] }), [{ id: 'llama3.1', name: 'llama3.1', contextLength: null, inputPrice: null, outputPrice: null, hasVision: false }]);
});

test('the preferred model is the newest Claude Sonnet, then any Claude, then the first', () => {
  const model = (id: string) => ({ id, name: id, contextLength: null, inputPrice: null, outputPrice: null, hasVision: false });
  assert.equal(preferredModel([model('openai/x'), model('anthropic/claude-haiku-9'), model('anthropic/claude-sonnet-9')]), 'anthropic/claude-sonnet-9');
  assert.equal(preferredModel([model('openai/x'), model('anthropic/claude-opus-9')]), 'anthropic/claude-opus-9');
  assert.equal(preferredModel([model('llama3.1')]), 'llama3.1');
  assert.equal(preferredModel([]), null);
});
