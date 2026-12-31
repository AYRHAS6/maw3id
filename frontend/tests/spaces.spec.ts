/**
 * Browser test: one web app, three addresses. The site shows the presentation and the signup, the
 * staff address one sign-in, an organization's address its own customers' pages.
 *   npx playwright test tests/spaces.spec.ts
 * The Vite server of playwright.config.ts is built for site.localhost and app.localhost; the API
 * is simulated here. Skipped with BASE_URL: a running stack has its own addresses.
 */
import { expect, test, type BrowserContext } from '@playwright/test';

test.skip(!!process.env.BASE_URL, 'needs the addresses of the Vite server started by the test');
test.use({ launchOptions: { args: [
  '--host-resolver-rules=MAP *.localhost 127.0.0.1',
  // the simulated Keycloak is not on this computer for Chrome, which would refuse its way back here
  '--disable-features=LocalNetworkAccessChecks',
] } });

const SITE = 'http://site.localhost:4173';
const STAFF = 'http://app.localhost:4173';
const CABINET = 'http://cabinet-amal.localhost:4173';
const ID = 'f93bd7d9-892e-401a-a0e3-72b15aa03c62';

async function api(page: BrowserContext) {
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const answer = url.pathname === '/api/public/tenant'
      ? (url.hostname === 'cabinet-amal.localhost' ? { tenantId: ID, slug: 'org-' + ID } : null)
      : url.pathname === `/api/public/organizations/org-${ID}`
        ? { name: 'Cabinet Amal', logoUrl: '', color: '#0f766e', contactEmail: '', contactPhone: '', address: '', opensAt: '09:00', closesAt: '17:00' }
        : url.pathname.endsWith('/queues') || url.pathname === '/api/platform/plans' ? [] : null;
    return answer ? route.fulfill({ json: answer }) : route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
}

test.beforeEach(({ context }) => api(context));

test('the site presents Maw3id and sends the staff to their own address', async ({ page }) => {
  await page.goto(SITE + '/');
  await expect(page).toHaveTitle(/^Maw3id/);
  await expect(page.locator('body')).not.toContainText(/tiko/i);
  await expect(page.getByRole('link', { name: 'Créer votre espace' }).first()).toBeVisible();
  const opened = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Connexion' }).first().click();
  const staff = await opened;
  await expect(staff).toHaveURL(STAFF + '/login');
  await expect(staff.getByTestId('button-login')).toBeVisible();
  // its own tab: no history that leads back to the site, and no link either
  expect(await staff.evaluate(() => window.opener)).toBeNull();
  await expect(staff.locator('a[href*="site.localhost"], a[href="/signup"]')).toHaveCount(0);
  await staff.locator('h2').click();
  await staff.evaluate(() => history.back());
  await staff.waitForTimeout(500);
  await expect(staff).toHaveURL(STAFF + '/login');
});

test('the site and the signup show the same offers, and the signup starts with them', async ({ page, context }) => {
  const shared = ['MANAGER_ROLE', 'TICKET_TRANSFER', 'BRANDING', 'EXPORT', 'REMINDERS', 'FULL_STATS'];
  await context.route('**/api/platform/plans', route => route.fulfill({ json: [
    { code: 'ESSENTIEL', rank: 1, maxSites: 1, maxStaff: 3, modules: [], monthlyPrice: null },
    { code: 'PRO', rank: 2, maxSites: 3, maxStaff: 10, modules: shared, monthlyPrice: null },
    { code: 'MULTI_SITES', rank: 3, maxSites: null, maxStaff: null, modules: [...shared, 'AUDIT'], monthlyPrice: null },
  ] }));
  const offers = async () => {
    await expect(page.locator('.plan-card')).toHaveCount(3);
    return (await page.locator('.plan-card').allInnerTexts()).map(text => text.replace(/\s*(Choisir|Offre choisie)$/, '').trim());
  };
  await page.goto(SITE + '/');
  const onSite = await offers();
  // from the title to the last line: the same spacing on both pages
  const spacing = () => page.getByTestId('plan-MULTI_SITES').evaluate(card =>
    Math.round(card.querySelector('.plan-plus + .plan-feature')!.getBoundingClientRect().bottom - card.getBoundingClientRect().top));
  const siteSpacing = await spacing();
  expect(onSite.join(' ')).not.toMatch(/agence|SMS/i);
  await expect(page.locator('.plan-card').locator('a, button')).toHaveCount(0);
  await expect(page.locator('.type-card')).toHaveText(/^Guichet ou service public/);
  await expect(page.getByText('POUR LES ORGANISATIONS ET AGENCES À GUICHETS')).toBeVisible();

  await page.getByRole('link', { name: 'Créer votre espace' }).first().click();
  await expect(page.getByText('ÉTAPE 1 SUR 6')).toBeVisible();
  expect(await offers()).toEqual(onSite);
  expect(await spacing()).toBe(siteSpacing);
  await expect(page.getByTestId('signup-next')).toBeDisabled();
  // same size, same style and same level on the three cards, before and after a choice
  const buttons = () => page.locator('.plan-choose button').evaluateAll(all => all.map(b => {
    const { y, width, height } = b.getBoundingClientRect(), { backgroundColor, color, fontSize, justifyContent } = getComputedStyle(b);
    return JSON.stringify([y, width, height].map(Math.round)) + [backgroundColor, color, fontSize, justifyContent];
  }));
  expect(new Set(await buttons()).size).toBe(1);
  await page.getByTestId('plan-PRO').getByRole('button', { name: 'Choisir' }).click();
  await expect(page.getByTestId('plan-PRO').getByRole('button')).toHaveText('Offre choisie');
  await page.mouse.move(0, 0);
  await expect.poll(async () => new Set(await buttons()).size).toBe(1);
  await page.getByTestId('signup-next').click();
  await expect(page.locator('input[name=orgName]')).toBeVisible();
  // the organization is created with the only type the site presents
  const created = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/platform/signup'));
  for (const [name, value] of [['orgName', 'Mairie'], ['adminName', 'Amal'], ['email', 'amal@example.test'], ['password', 'test-only-1'], ['password2', 'test-only-1']])
    await page.locator(`input[name=${name}]`).fill(value);
  await page.getByTestId('signup-create').click();
  expect((await created).postDataJSON()).toMatchObject({ type: 'counter', plan: 'PRO' });
  // the address of the step that no longer exists; on a phone, the offers fit the screen
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ['/signup/type', '/']) {
    await page.goto(SITE + path);
    await expect(page.locator('.plan-card')).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});

test('the staff address opens the sign-in, and the signup goes back to the site', async ({ page }) => {
  await page.goto(STAFF + '/');
  await expect(page.getByTestId('button-login')).toBeVisible();
  await page.goto(STAFF + '/signup');
  await expect(page).toHaveURL(new RegExp('^' + SITE + '/signup'));
});

test('a staff link of an old e-mail still works', async ({ page }) => {
  await page.goto(SITE + '/join?token=abc');
  await expect(page).toHaveURL(STAFF + '/join?token=abc');
});

test('customers stay at the address of their organization', async ({ page }) => {
  await page.goto(CABINET + '/');
  await expect(page.getByRole('heading', { name: 'Cabinet Amal' })).toBeVisible();
  await page.goto(CABINET + '/app/dashboard');
  await expect(page).toHaveURL(new RegExp('^' + STAFF + '/app'));
  for (const origin of [SITE, STAFF]) {
    await page.goto(origin + '/citizen');
    await expect(page.getByTestId('customer-address-needed')).toBeVisible();
  }
});

/** A Keycloak that signs in anyone who presses its button, and remembers it until the sign-out. */
async function keycloak(context: BrowserContext) {
  const state = { signedIn: false, forms: 0, silent: true };
  const nonces = new Map<string, string>();
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const html = (body: string) => ({ contentType: 'text/html', headers: { 'Cache-Control': 'no-store' }, body: '<!doctype html><body>' + body });
  await context.route('http://localhost:8080/**', route => {
    const url = new URL(route.request().url());
    const page = url.pathname.split('/protocol/openid-connect/')[1] ?? '';
    const cors = { 'Access-Control-Allow-Origin': STAFF, 'Access-Control-Allow-Credentials': 'true' };
    if (page.startsWith('3p-cookies')) return route.fulfill(html('<script>parent.postMessage("supported", "*")</script>'));
    if (page === 'logout') {
      state.signedIn = false;
      return route.fulfill(html(`<script>location.replace(${JSON.stringify(url.searchParams.get('post_logout_redirect_uri'))})</script>`));
    }
    if (page === 'token') {
      const nonce = nonces.get(new URLSearchParams(route.request().postData() ?? '').get('code') ?? '');
      const now = Math.floor(Date.now() / 1000);
      const token = [part({ alg: 'none' }), part({ sub: 'u', sid: 's', nonce, iat: now, exp: now + 3600 }), 'x'].join('.');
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
    ? route.fulfill({ json: [{ organizationId: ID, name: 'Cabinet Amal', role: 'AGENT' }] })
    : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } }));
  return state;
}

test('once signed in, only signing out leads back to the sign-in page', async ({ page, context }) => {
  const session = await keycloak(context);
  // the worst case: the staff address typed in a tab that showed the site
  await page.goto(SITE + '/');
  await page.goto(STAFF + '/login');
  await page.getByTestId('button-login').click();
  await page.locator('#sign-in').click();
  await expect(page).toHaveURL(STAFF + '/app/station');
  expect(session.forms).toBe(1);

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => history.back());
    await page.waitForTimeout(400);
    await expect(page).toHaveURL(STAFF + '/app/station');
  }
  // skipping the entry (no click yet in the page): Keycloak answers with the open session
  await page.evaluate(() => history.go(-2));
  await expect(page).toHaveURL(STAFF + '/app/station');
  expect(session.forms).toBe(1);
  // typed again: still the space
  for (const path of ['/', '/login']) {
    await page.goto(STAFF + path);
    await expect(page).toHaveURL(STAFF + '/app/station');
  }

  session.signedIn = false; // what the sign-out does at Keycloak
  await page.goto(STAFF + '/');
  await expect(page.getByTestId('button-login')).toBeVisible();
  await page.locator('h2').click();
  await page.evaluate(() => history.back());
  await page.waitForTimeout(400);
  await expect(page.getByTestId('button-login'), 'the closed space does not come back').toBeVisible();
});

test('the arrows still work between the pages of the staff space', async ({ page, context }) => {
  await keycloak(context);
  await page.goto(STAFF + '/login');
  await page.evaluate(() => history.pushState(null, '', '/access'));
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(STAFF + '/login');
  await page.reload();
  await page.evaluate(() => history.back());
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(STAFF + '/login');
});

test('the sign-in button works even when the open session cannot be checked', async ({ page, context }) => {
  (await keycloak(context)).silent = false;
  await page.goto(STAFF + '/login');
  await page.getByTestId('button-login').click();
  await expect(page.locator('#sign-in')).toBeVisible();
});
