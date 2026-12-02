import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exchangeCode, grantUrl, isSecureAddress, redirectResult } from './ctrader-auth';

test('the grant page asks for trading access to the registered redirect', () => {
  const url = new URL(grantUrl('1234_abc', 'http://localhost/openterm5/ctrader'));
  assert.equal(`${url.origin}${url.pathname}`, 'https://id.ctrader.com/my/settings/openapi/grantingaccess/');
  assert.deepEqual(Object.fromEntries(url.searchParams), { client_id: '1234_abc', redirect_uri: 'http://localhost/openterm5/ctrader', scope: 'trading', product: 'web' });
});

test('only the redirect URI itself yields a code or an error', () => {
  const redirect = 'http://localhost/openterm5/ctrader';
  assert.deepEqual(redirectResult('http://localhost/openterm5/ctrader?code=abc_123', redirect), { code: 'abc_123' });
  assert.deepEqual(redirectResult('http://localhost/openterm5/ctrader/?code=x', redirect), { code: 'x' });
  assert.deepEqual(redirectResult('http://localhost/openterm5/ctrader?error=access_denied', redirect), { error: 'access_denied' });
  assert.equal(redirectResult('https://id.ctrader.com/my/settings/openapi/grantingaccess/?redirect_uri=http://localhost/openterm5/ctrader', redirect), null);
  assert.equal(redirectResult('http://localhost:8080/openterm5/ctrader?code=x', redirect), null);
  assert.equal(redirectResult('not a url', redirect), null);
});

test('the code is exchanged for tokens that expire after the lifetime cTrader gives', async () => {
  const requests: string[] = [];
  const fetcher = async (url: string) => {
    requests.push(url);
    return new Response(JSON.stringify({ accessToken: 'access', tokenType: 'bearer', expiresIn: 2_628_000, refreshToken: 'refresh', errorCode: null, description: null }));
  };
  const tokens = await exchangeCode({ clientId: 'id', clientSecret: 'secret' }, 'code', 'http://localhost/cb', fetcher, 1_000);
  assert.deepEqual(tokens, { accessToken: 'access', refreshToken: 'refresh', expiresAt: 1_000 + 2_628_000_000 });
  const query = new URL(requests[0]).searchParams;
  assert.deepEqual(Object.fromEntries(query), { grant_type: 'authorization_code', code: 'code', redirect_uri: 'http://localhost/cb', client_id: 'id', client_secret: 'secret' });
});

test('a refused code reports cTrader\'s reason', async () => {
  const fetcher = async () => new Response(JSON.stringify({ errorCode: 'ACCESS_DENIED', description: 'Authorization code is expired' }), { status: 400 });
  await assert.rejects(exchangeCode({ clientId: 'id', clientSecret: 'secret' }, 'old', 'http://localhost/cb', fetcher), /Authorization code is expired/);
});

test('the sign-in window only goes to https addresses', () => {
  assert.equal(isSecureAddress('https://id.ctrader.com/my/settings'), true);
  assert.equal(isSecureAddress('http://id.ctrader.com/'), false);
  assert.equal(isSecureAddress('file:///etc/passwd'), false);
  assert.equal(isSecureAddress('javascript:alert(1)'), false);
  assert.equal(isSecureAddress('not a url'), false);
});
