import type { BrowserContext } from '@playwright/test';

export const ORGANIZATION = 'f93bd7d9-892e-401a-a0e3-72b15aa03c62';

/** A Keycloak that signs in anyone who presses its button, and remembers it until the sign-out. */
export async function keycloak(context: BrowserContext, claims: { name?: string; email?: string } = {}) {
  const state = { signedIn: false, forms: 0, silent: true };
  const nonces = new Map<string, string>();
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const html = (body: string) => ({ contentType: 'text/html', headers: { 'Cache-Control': 'no-store' }, body: '<!doctype html><body>' + body });
  await context.route('http://localhost:8080/**', route => {
    const url = new URL(route.request().url());
    const page = url.pathname.split('/protocol/openid-connect/')[1] ?? '';
    const cors = { 'Access-Control-Allow-Origin': route.request().headers().origin ?? '*', 'Access-Control-Allow-Credentials': 'true' };
    if (page.startsWith('3p-cookies')) return route.fulfill(html('<script>parent.postMessage("supported", "*")</script>'));
    if (page === 'logout') {
      state.signedIn = false;
      return route.fulfill(html(`<script>location.replace(${JSON.stringify(url.searchParams.get('post_logout_redirect_uri'))})</script>`));
    }
    if (page === 'token') {
      const nonce = nonces.get(new URLSearchParams(route.request().postData() ?? '').get('code') ?? '');
      const now = Math.floor(Date.now() / 1000);
      const token = [part({ alg: 'none' }), part({ ...claims, sub: 'u', sid: 's', nonce, iat: now, exp: now + 3600 }), 'x'].join('.');
      return route.fulfill({ headers: cors, json: { access_token: token, id_token: token, refresh_token: token, expires_in: 3600 } });
    }
    if (!state.silent && url.searchParams.get('prompt') === 'none') return route.fulfill(html(''));
    const code = 'code-' + nonces.size;
    nonces.set(code, url.searchParams.get('nonce') ?? '');
    const answer = (result: string) => `${url.searchParams.get('redirect_uri')}#state=${url.searchParams.get('state')}&${result}`;
    if (url.searchParams.has('signed')) state.signedIn = true;
    if (state.signedIn) return route.fulfill(html(`<script>location.replace(${JSON.stringify(answer('code=' + code))})</script>`));
    if (url.searchParams.get('prompt') === 'none') return route.fulfill(html(`<script>location.replace(${JSON.stringify(answer('error=login_required'))})</script>`));
    state.forms++;
    url.searchParams.set('signed', '1');
    return route.fulfill(html(`<a id="sign-in" href="${url.href.replaceAll('&', '&amp;')}">Sign in</a>`));
  });
  await context.route('**/api/platform/access', route => state.signedIn
    ? route.fulfill({ json: [{ organizationId: ORGANIZATION, name: 'Cabinet Amal', role: 'AGENT' }] })
    : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } }));
  return state;
}
