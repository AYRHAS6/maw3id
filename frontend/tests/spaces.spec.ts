/**
 * Browser test: one web app, three addresses. The site shows the presentation and the signup, the
 * staff address one sign-in, an organization's address its own customers' pages.
 *   npx playwright test tests/spaces.spec.ts
 * The Vite server of playwright.config.ts is built for site.localhost and app.localhost; the API
 * is simulated here. Skipped with BASE_URL: a running stack has its own addresses.
 */
import { expect, test, type Page } from '@playwright/test';

test.skip(!!process.env.BASE_URL, 'needs the addresses of the Vite server started by the test');
test.use({ launchOptions: { args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1'] } });

const SITE = 'http://site.localhost:4173';
const STAFF = 'http://app.localhost:4173';
const CABINET = 'http://cabinet-amal.localhost:4173';
const ID = 'f93bd7d9-892e-401a-a0e3-72b15aa03c62';

async function api(page: Page) {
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

test.beforeEach(({ page }) => api(page));

test('the site presents Tiko and sends the staff to their own address', async ({ page }) => {
  await page.goto(SITE + '/');
  await expect(page.getByRole('link', { name: 'Créer votre espace' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Connexion' }).first().click();
  await expect(page).toHaveURL(STAFF + '/login');
  await expect(page.getByTestId('button-login')).toBeVisible();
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
