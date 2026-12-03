import { queryString, type Fetch } from './exchange-common';

// cTrader ID's OAuth 2.0 flow (help.ctrader.com/open-api/account-authentication): the user grants
// the app access on id.ctrader.com, which redirects to a URI registered on the app with ?code=; the
// code lives a minute and is exchanged for an access token (about 30 days) and a refresh token.
// Refreshing invalidates the previous pair, so the newest tokens must always be the ones kept.

export const CTRADER_TOKEN_URL = 'https://openapi.ctrader.com/apps/token';
export const CTRADER_GRANT_URL = 'https://id.ctrader.com/my/settings/openapi/grantingaccess/';
export const DEFAULT_REDIRECT_URI = 'http://localhost/openterm5/ctrader';

// Trading covers everything the view-only "accounts" scope does, plus orders.
export const CTRADER_SCOPE = 'trading';

export interface CTraderApp {
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface CTraderTokens {
  readonly expiresAt: number;
  readonly accessToken: string;
  readonly refreshToken: string;
}

interface TokenReply {
  expiresIn?: number;
  errorCode?: string | null;
  description?: string | null;
  accessToken?: string;
  refreshToken?: string;
}

export function grantUrl(clientId: string, redirectUri: string): string {
  return `${CTRADER_GRANT_URL}?${queryString({ client_id: clientId, redirect_uri: redirectUri, scope: CTRADER_SCOPE, product: 'web' })}`;
}

export function isSecureAddress(address: string): boolean {
  try { return new URL(address).protocol === 'https:'; } catch { return false; }
}

// The code cTrader ID put on the redirect, or the error it sent instead. Null while the address is
// not the redirect yet.
export function redirectResult(address: string, redirectUri: string): { code: string } | { error: string } | null {
  let url: URL;
  let target: URL;
  try {
    url = new URL(address);
    target = new URL(redirectUri);
  } catch { return null; }
  if (url.origin !== target.origin || url.pathname.replace(/\/$/, '') !== target.pathname.replace(/\/$/, '')) return null;
  const code = url.searchParams.get('code');
  if (code) return { code };
  return { error: url.searchParams.get('error_description') ?? url.searchParams.get('error') ?? 'cTrader ID did not grant access' };
}

function tokensOf(reply: TokenReply, now: number): CTraderTokens {
  if (reply.errorCode || !reply.accessToken || !reply.refreshToken) {
    throw new Error(`cTrader refused the sign-in: ${reply.description ?? reply.errorCode ?? 'no token in the reply'}`);
  }
  return { accessToken: reply.accessToken, refreshToken: reply.refreshToken, expiresAt: now + (reply.expiresIn ?? 2_628_000) * 1000 };
}

async function tokenRequest(fetcher: Fetch, query: Record<string, string>, now: number): Promise<CTraderTokens> {
  const response = await fetcher(`${CTRADER_TOKEN_URL}?${queryString(query)}`, { method: 'GET', headers: { Accept: 'application/json' } });
  let reply: TokenReply;
  try { reply = await response.json() as TokenReply; } catch { throw new Error(`cTrader's token service answered ${response.status} without JSON`); }
  if (!response.ok && !reply.errorCode) throw new Error(`cTrader's token service answered ${response.status}`);
  return tokensOf(reply, now);
}

export function exchangeCode(app: CTraderApp, code: string, redirectUri: string, fetcher: Fetch = fetch, now = Date.now()): Promise<CTraderTokens> {
  return tokenRequest(fetcher, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: app.clientId, client_secret: app.clientSecret }, now);
}

export function refreshTokens(app: CTraderApp, refreshToken: string, fetcher: Fetch = fetch, now = Date.now()): Promise<CTraderTokens> {
  return tokenRequest(fetcher, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: app.clientId, client_secret: app.clientSecret }, now);
}
