/**
 * Browser test of the organization's screens and of its customers' pages: access, settings with the
 * logo, counters and services, profile menu. The API and Keycloak are simulated.
 *   npx playwright test tests/screens.spec.ts
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { keycloak, ORGANIZATION } from './fake-keycloak';

test.skip(!!process.env.BASE_URL, 'needs the addresses of the Vite server started by the test');
test.use({ launchOptions: { args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1', '--disable-features=LocalNetworkAccessChecks'] } });

const STAFF = 'http://app.localhost:4173';
const CABINET = 'http://cabinet-amal.localhost:4173';
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

const modules = ['MANAGER_ROLE', 'TICKET_TRANSFER', 'BRANDING', 'EXPORT', 'REMINDERS', 'FULL_STATS'];
const plan = { code: 'PRO', rank: 2, maxSites: 3, maxStaff: 10, modules, monthlyPrice: 49900 };
const service = (id: string, name: string, queueCode: string | null) => ({ id, code: id.toUpperCase(), name, description: '', prefix: 'A',
  durationMinutes: 15, appointmentEnabled: true, walkInEnabled: true, active: true, queueCode });
const counters = [
  { id: 'c1', code: 'G1', name: 'Guichet accueil', active: true, maintenance: false, serviceIds: ['depot'], queueIds: [1] },
  { id: 'c2', code: 'G2', name: 'Guichet caisse', active: true, maintenance: true, serviceIds: [], queueIds: [] },
];

/** One organization: its administrator at the staff address, its customers at its own. */
async function organization(context: BrowserContext, options: { modules?: string[] } = {}) {
  const session = await keycloak(context, { name: 'Salma Bennani', email: 'salma@example.test' });
  const state = {
    session,
    workspace: { name: 'Cabinet Amal', logoUrl: '', color: '#1fa38a', contactEmail: 'contact@example.test', contactPhone: '', address: 'Guéliz, Marrakech',
      opensAt: '09:00', closesAt: '17:00', tenantSlug: 'org-' + ORGANIZATION, publicUrl: CABINET },
    bookings: [{ id: 'b1', startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), status: 'BOOKED', ticketId: null, serviceName: 'Dépôt de dossier' }],
  };
  const answers: Record<string, () => unknown> = {
    '/api/platform/me': () => ({ user: { id: 'u', name: 'Salma Bennani', initials: 'SB', role: 'ORG_ADMIN', readOnly: false },
      org: { id: ORGANIZATION, name: 'Cabinet Amal', type: 'counter', status: 'ACTIVE' }, plan: { ...plan, modules: options.modules ?? modules },
      billing: { notice: null, dueDate: null, suspendOn: null } }),
    '/api/platform/access': () => [{ organizationId: ORGANIZATION, name: 'Cabinet Amal', role: 'ORG_ADMIN' }],
    '/api/platform/sites': () => [{ id: 's1', name: 'Cabinet Amal', city: 'Marrakech', address: '', opensAt: '09:00', closesAt: '17:00', color: '#1fa38a', readOnly: false }],
    '/api/platform/workspace': () => state.workspace,
    '/api/platform/workspace/address': () => ({ handle: 'cabinet-amal', url: CABINET }),
    '/api/platform/workspace/domain': () => ({ state: 'NONE', host: null, dnsName: null, dnsValue: null }),
    '/api/platform/workspace/services': () => [service('depot', 'Dépôt de dossier', 'q1'), service('caisse', 'Paiement', 'q2')],
    '/api/platform/workspace/counters': () => counters,
    '/api/platform/workspace/counter-stations': () => counters,
    '/api/platform/workspace/agents': () => [{ id: 'a1', name: 'Karim', active: true, assignments: { serviceIds: [], counterIds: [] } }],
    '/api/queues/counter-presence': () => [{ counterId: 'c1', paused: false }],
    '/api/public/tenant': () => ({ tenantId: ORGANIZATION, slug: 'org-' + ORGANIZATION }),
    [`/api/public/organizations/org-${ORGANIZATION}`]: () => state.workspace,
    [`/api/public/organizations/org-${ORGANIZATION}/queues`]: () => [{ code: 'q1', name: 'Dépôt de dossier', open: true }, { code: 'q2', name: 'Paiement', open: true }],
    '/api/citizen/me': () => ({ email: 'salma@example.test' }),
    '/api/citizen/appointments': () => state.bookings,
    '/api/citizen/tickets': () => [{ id: 't1', code: 'A-007', status: 'SERVED', createdAt: new Date().toISOString() }],
    '/api/platform/plans': () => [plan],
  };
  await context.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/slots')) return route.fulfill({ json: { queueName: 'Dépôt de dossier', available: [], color: '#1fa38a' } });
    if (path.includes('/live/')) return route.fulfill({ status: 503 });
    if (!session.signedIn && !/\/api\/(public|platform\/plans)/.test(path)) return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    if (path === '/api/platform/workspace' && route.request().method() === 'PUT') Object.assign(state.workspace, route.request().postDataJSON());
    return route.fulfill({ json: answers[path]?.() ?? [] });
  });
  return state;
}

const signedIn = async (context: BrowserContext, options?: { modules?: string[] }) => {
  const state = await organization(context, options);
  state.session.signedIn = true;
  return state;
};
/** Text boxes and buttons never run over each other or out of the page. */
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const box = async (page: Page, name: string) => (await page.getByRole('main').last().getByRole('button', { name }).or(page.getByRole('link', { name })).first().boundingBox())!;

test('the access page is one card in the middle of the screen', async ({ page, context }) => {
  await organization(context);
  await page.goto(STAFF + '/access');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  for (const [width, height] of [[1280, 800], [375, 740]]) {
    await page.setViewportSize({ width, height });
    const card = (await page.locator('.centered-card').boundingBox())!;
    expect(Math.abs(card.x + card.width / 2 - width / 2)).toBeLessThanOrEqual(8);
    expect(Math.abs(card.y + card.height / 2 - height / 2)).toBeLessThanOrEqual(60);
    expect(await fits(page)).toBe(true);
    await shot(page, 'access-' + width);
  }
});

test('the administrator imports a logo, which takes the place of the initials', async ({ page, context }) => {
  const state = await signedIn(context);
  await page.goto(STAFF + '/app/workspace');
  const mark = page.locator('.tenant-switch .org-mark');
  await expect(mark).toHaveText('CA');
  await shot(page, 'settings-initials');

  // a large JPG drawn by the browser itself
  const jpg = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1200, height: 600 });
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#0b5ed7'; pen.fillRect(0, 0, 1200, 600); pen.fillStyle = '#fff'; pen.fillRect(300, 200, 600, 200);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  await page.getByTestId('logo-file').setInputFiles({ name: 'logo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg, 'base64') });
  await expect(page.getByTestId('logo-preview')).toBeVisible();
  expect(await page.getByTestId('logo-preview').evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([256, 128]);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
  expect(state.workspace.logoUrl).toMatch(/^data:image\/(webp|png);base64,/);
  expect(state.workspace.logoUrl.length).toBeLessThan(400_000);
  await expect(page.locator('.tenant-switch img.org-mark')).toHaveAttribute('src', state.workspace.logoUrl);
  await shot(page, 'settings-logo');

  // not a picture: said so, and the logo stays
  await page.getByTestId('logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(page.getByText('Ce fichier n’est pas une image lisible.', { exact: false })).toBeVisible();
  await expect(page.getByTestId('logo-preview')).toHaveAttribute('src', state.workspace.logoUrl);

  // the customers see it too
  await page.goto(CABINET + '/');
  await expect(page.getByTestId('tenant-brand').locator('img')).toHaveAttribute('src', state.workspace.logoUrl);

  await page.goto(STAFF + '/app/workspace');
  await page.getByRole('button', { name: 'Retirer', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(mark).toHaveText('CA');
});

test('the settings are aligned, on a computer and on a phone', async ({ page, context }) => {
  await signedIn(context);
  await page.goto(STAFF + '/app/workspace');
  const place = async (name: string) => (await page.locator(`input[name=${name}]`).boundingBox())!;
  const [mail, phone, open, close, address] = [await place('contactEmail'), await place('contactPhone'), await place('opensAt'), await place('closesAt'), await place('address')];
  expect([mail.y, open.y]).toEqual([phone.y, close.y]);
  expect([mail.x, phone.x, mail.width]).toEqual([open.x, close.x, open.width]);
  expect(Math.round(address.x + address.width)).toBe(Math.round(phone.x + phone.width));
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await fits(page)).toBe(true);
  await shot(page, 'settings-phone');
});

test('without the branding module, the logo cannot be changed', async ({ page, context }) => {
  await signedIn(context, { modules: [] });
  await page.goto(STAFF + '/app/workspace');
  await expect(page.getByRole('button', { name: 'Importer un logo' })).toBeDisabled();
  await expect(page.getByTestId('locked-badge').first()).toBeVisible();
});

test('counters and services: every action is a button, away from the list below', async ({ page, context }) => {
  await signedIn(context);
  await page.goto(STAFF + '/app/operations/services');
  await expect(page.locator('.list-row')).toHaveCount(2);
  const outlined = (name: string) => page.getByRole('link', { name }).first().evaluate(link => {
    const { borderTopWidth, borderTopColor, backgroundColor } = getComputedStyle(link);
    return borderTopWidth === '1px' && borderTopColor !== backgroundColor;
  });
  expect(await outlined('Gérer les créneaux de réservation')).toBe(true);
  const [hours, add] = [await box(page, 'Gérer les créneaux de réservation'), await box(page, 'Ajouter une prestation')];
  expect(hours.height).toBe(add.height);
  const first = (await page.locator('.list-row').first().boundingBox())!;
  expect(first.y - (add.y + add.height)).toBeGreaterThanOrEqual(16);
  await shot(page, 'services');

  await page.goto(STAFF + '/app/operations/counters');
  await expect(page.locator('.list-row')).toHaveCount(2);
  await shot(page, 'counters');
  await page.goto(STAFF + '/app/operations/supervision');
  await expect(page.getByRole('link', { name: 'Configurer' })).toHaveCount(3);
  expect(await outlined('Configurer')).toBe(true);
  const summary = (await page.locator('.operations-summary').boundingBox())!;
  const refreshed = (await page.getByText('Actualisé à').boundingBox())!;
  expect(refreshed.y).toBeGreaterThanOrEqual(summary.y + summary.height);
  await shot(page, 'supervision');
  await page.goto(STAFF + '/app/operations/sharing');
  await expect(page.getByRole('table')).toBeVisible();
  await shot(page, 'sharing');
  await page.setViewportSize({ width: 375, height: 800 });
  for (const tab of ['services', 'counters', 'supervision']) {
    await page.goto(STAFF + '/app/operations/' + tab);
    await expect(page.locator('.list-row').first()).toBeVisible();
    expect(await fits(page), tab).toBe(true);
    await shot(page, tab + '-phone');
  }
});

test('a customer books appointments, and signs out from the profile icon only', async ({ page, context }) => {
  const state = await organization(context);
  await page.goto(CABINET + '/');
  await expect(page.getByRole('link', { name: 'Prendre rendez-vous' })).toHaveCount(2);
  await expect(page.getByTestId('profile')).toHaveCount(0);
  await shot(page, 'customer-signed-out');

  state.session.signedIn = true;
  for (const path of ['/', '/citizen/services', '/citizen', '/citizen/arrival']) {
    await page.goto(CABINET + path);
    await expect(page.getByTestId('profile')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mes rendez-vous' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/Prendre un ticket|Mon espace|Se déconnecter|Prendre un rendez-vous|salma@example\.test/);
  }
  await page.goto(CABINET + '/citizen');
  await expect(page.getByTestId('my-bookings')).toContainText('Dépôt de dossier');
  await expect(page.getByTestId('my-tickets')).toContainText('A-007');
  await expect(page.getByRole('link', { name: 'Prendre rendez-vous' })).toHaveCount(0);
  await shot(page, 'customer-bookings');

  // the QR code of a queue books an appointment too
  await page.goto(CABINET + '/queue/q1');
  await expect(page.getByRole('button', { name: 'Confirmer le rendez-vous' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Prendre un ticket');

  await page.goto(CABINET + '/');
  await shot(page, 'customer-services');
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await page.getByTestId('profile').click();
    const [icon, card] = [(await page.getByTestId('profile').boundingBox())!, (await page.getByTestId('profile-card').boundingBox())!];
    expect(icon.x).toBeGreaterThan(width / 2);
    expect(card.y).toBeGreaterThan(icon.y + icon.height);
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(width);
    await expect(page.getByTestId('profile-card')).toContainText('Salma Bennani');
    await expect(page.getByTestId('profile-card')).toContainText('salma@example.test');
    await shot(page, 'profile-' + width);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('profile-card')).toHaveCount(0);
  }
  await page.getByTestId('profile').click();
  await page.getByTestId('customer-sign-out').click();
  await expect(page).toHaveURL(CABINET + '/');
  await expect(page.getByTestId('profile')).toHaveCount(0);
});
