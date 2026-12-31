/**
 * Browser test of the visits without appointment: the ticket's QR code, the page it opens without an
 * account, the staff's list, an unanswered call, the audit log. The API and Keycloak are simulated.
 *   npx playwright test tests/walk-in.spec.ts
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { keycloak, ORGANIZATION } from './fake-keycloak';

test.skip(!!process.env.BASE_URL, 'needs the addresses of the Vite server started by the test');
test.use({ launchOptions: { args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1', '--disable-features=LocalNetworkAccessChecks'] } });

const STAFF = 'http://app.localhost:4173';
const CABINET = 'http://cabinet-amal.localhost:4173';
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

type Role = 'AGENT' | 'ORG_ADMIN';
type Visit = { id: string; code: string; customerName: string | null; queueName: string; status: string; counter: string | null; createdAt: string; calledAt: string | null; closedAt: string | null; registeredBy: string | null };

async function desk(context: BrowserContext, role: Role) {
  const session = await keycloak(context, { name: 'Salma Bennani', email: 'salma@example.test' });
  session.signedIn = true;
  const state = {
    session, noShows: 0, given: [] as { queueCode: string; name: string; requestId: string }[],
    call: { id: 't9', code: 'A-009', serviceName: 'Dépôt de dossier', customerName: 'Aya', status: 'CALLED', callExpiresAt: ago(3) } as object | null,
    visits: [
      { id: 'v1', code: 'A-001', customerName: 'Omar', queueName: 'Dépôt de dossier', status: 'SERVED', counter: 'Guichet accueil', createdAt: ago(90), calledAt: ago(80), closedAt: ago(70), registeredBy: 'karim@example.test' },
    ] as Visit[],
  };
  const plan = { code: 'PRO', rank: 2, maxSites: 3, maxStaff: 10, modules: ['AUDIT', 'EXPORT'], monthlyPrice: 49900 };
  const workspace = { name: 'Cabinet Amal', logoUrl: '', color: '#1fa38a', contactEmail: '', contactPhone: '', address: '', opensAt: '09:00', closesAt: '17:00', tenantSlug: 'org-' + ORGANIZATION, publicUrl: CABINET };
  const station = { id: 'c1', code: 'G1', name: 'Guichet accueil', active: true, maintenance: false, serviceIds: ['depot'], queueIds: [1] };
  const answers: Record<string, () => unknown> = {
    '/api/platform/me': () => ({ user: { id: 'u', name: 'Salma Bennani', initials: 'SB', role, readOnly: false },
      org: { id: ORGANIZATION, name: 'Cabinet Amal', type: 'counter', status: 'ACTIVE' }, plan, billing: { notice: null, dueDate: null, suspendOn: null } }),
    '/api/platform/sites': () => [{ id: 's1', name: 'Cabinet Amal', city: '', address: '', opensAt: '09:00', closesAt: '17:00', color: '#1fa38a', readOnly: false }],
    '/api/platform/workspace': () => workspace,
    [`/api/public/organizations/org-${ORGANIZATION}`]: () => workspace,
    '/api/public/tenant': () => ({ tenantId: ORGANIZATION, slug: 'org-' + ORGANIZATION }),
    '/api/platform/plans': () => [plan],
    '/api/platform/workspace/counter-stations': () => [station],
    '/api/platform/workspace/arrival-code': () => ({ proof: 'p', tenantSlug: 'org-' + ORGANIZATION, address: CABINET, lifetimeSeconds: 60 }),
    '/api/platform/audit': () => [
      { id: '1', at: ago(5), actor: 'karim', code: 'STAFF_INVITATION_ACCEPTED', detail: 'AGENT' },
      { id: '2', at: ago(6), actor: 'x', code: 'A_CODE_FROM_THE_FUTURE', detail: '' }],
    '/api/queues': () => [
      { id: 1, siteId: 's1', name: 'Dépôt de dossier', prefix: 'A', counter: 'G1', avgServiceMinutes: 15, waiting: 1, estimatedWaitMinutes: 15, open: true, publicCode: 'q1' },
      { id: 2, siteId: 's1', name: 'Paiement', prefix: 'P', counter: 'G2', avgServiceMinutes: 15, waiting: 0, estimatedWaitMinutes: 0, open: false, publicCode: 'q2' }],
    '/api/queues/agent-desk': () => ({ state: state.call ? 'RESERVED' : 'AVAILABLE', counterId: 'c1', current: state.call, queues: [], history: [], checkedAt: new Date().toISOString() }),
    '/api/queues/walk-ins': () => state.visits,
  };
  await context.route('**/api/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.includes('/live/')) return route.fulfill({ status: 503 });
    if (!session.signedIn && !path.startsWith('/api/public')) return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    if (path === '/api/queues/assisted-arrivals') {
      const input = request.postDataJSON();
      state.given.push(input);
      state.visits.unshift({ id: 'new-ticket', code: 'A-010', customerName: input.name, queueName: 'Dépôt de dossier', status: 'WAITING', counter: null, createdAt: ago(0), calledAt: null, closedAt: null, registeredBy: 'salma@example.test' });
      return route.fulfill({ json: { id: 'new-ticket', code: 'A-010', queueName: 'Dépôt de dossier', status: 'WAITING' } });
    }
    if (path === '/api/tickets/t9/no-show') { state.noShows++; state.call = null; return route.fulfill({ json: {} }); }
    if (path === '/api/public/tickets/new-ticket') {
      return route.fulfill({ json: { id: 'new-ticket', code: 'A-010', status: state.visits[0].status, queueName: 'Dépôt de dossier', counter: state.visits[0].counter, position: 2, estimatedWaitMinutes: 15, createdAt: ago(1), calledAt: null, readOnly: false, departedAt: null } });
    }
    return route.fulfill({ json: answers[path]?.() ?? [] });
  });
  return state;
}

async function give(page: Page) {
  const form = page.getByTestId('walk-in-form');
  await expect(form.getByRole('option')).toHaveText(['Choisir une prestation', 'Dépôt de dossier']); // a closed queue gives no ticket
  await form.getByLabel('Prestation').selectOption('q1');
  await form.getByLabel('Nom (facultatif)').fill('Nadia');
  await form.getByRole('button', { name: 'Créer le ticket' }).click();
  await expect(page.getByTestId('ticket-qr').getByRole('heading')).toHaveText('Ticket A-010');
  return page.getByRole('img', { name: 'QR code du ticket' });
}

test('the agent gives a ticket: its QR code shows by itself and opens the live ticket without an account', async ({ page, context }) => {
  const state = await desk(context, 'AGENT');
  await page.goto(STAFF + '/app/station');
  const code = await give(page);
  await expect(code).toHaveAttribute('data-url', CABINET + '/ticket/new-ticket');
  expect(state.given).toMatchObject([{ queueCode: 'q1', name: 'Nadia' }]);
  await shot(page, 'walkin-qr');
  await page.setViewportSize({ width: 375, height: 740 });
  expect(await fits(page)).toBe(true);
  await shot(page, 'walkin-qr-phone');

  // the customer's phone: nobody is signed in
  state.session.signedIn = false;
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 375, height: 740 });
  await phone.goto((await code.getAttribute('data-url'))!);
  await expect(phone.getByTestId('ticket-code')).toHaveText('A-010');
  await expect(phone).toHaveURL(CABINET + '/ticket/new-ticket');
  await expect(phone.getByRole('link', { name: 'Mes rendez-vous' })).toHaveCount(0); // it would ask for an account
  await shot(phone, 'walkin-customer');
  Object.assign(state.visits[0], { status: 'CALLED', counter: 'Guichet accueil' });
  await expect(phone.getByRole('status')).toContainText('Guichet accueil', { timeout: 10_000 }); // without reloading
});

for (const role of ['AGENT', 'ORG_ADMIN'] as const) {
  test(`${role} finds the visits without appointment, and the QR code of a ticket still active`, async ({ page, context }) => {
    await desk(context, role);
    await page.goto(STAFF + '/app/appointments');
    await page.getByRole('button', { name: 'Sans rendez-vous' }).click();
    const list = page.getByTestId('walk-in-list');
    await expect(list.getByRole('row').nth(1)).toContainText(/A-001.*Omar.*Dépôt de dossier.*Servi.*karim@example.test/);
    await expect(list.getByRole('button', { name: 'QR code' })).toHaveCount(0);
    await give(page);
    await page.getByRole('button', { name: 'Terminé' }).click();
    await expect(list.getByRole('row').nth(1)).toContainText(/A-010.*Nadia.*En attente/, { timeout: 10_000 });
    await shot(page, 'walkin-list-' + role);
    await list.getByRole('button', { name: 'QR code' }).click();
    await expect(page.getByTestId('ticket-qr')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('ticket-qr')).toHaveCount(0);
    await page.setViewportSize({ width: 375, height: 740 });
    expect(await fits(page)).toBe(true);
    await shot(page, 'walkin-list-phone-' + role);
  });
}

test('an unanswered call waits for the agent, who alone declares the absence', async ({ page, context }) => {
  const state = await desk(context, 'AGENT');
  await page.goto(STAFF + '/app/station');
  await expect(page.getByText('Le délai de présentation est dépassé')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Démarrer la prise en charge' })).toBeEnabled();
  await shot(page, 'walkin-station');
  expect(state.noShows).toBe(0);
  await page.getByRole('button', { name: 'Déclarer absent' }).click();
  await expect(page.getByText('En attente d’une affectation automatique.')).toBeVisible();
  expect(state.noShows).toBe(1);
});

test('the audit log opens with an accepted invitation, and with a code it does not know', async ({ page, context }) => {
  await desk(context, 'ORG_ADMIN');
  await page.goto(STAFF + '/app/audit');
  await expect(page.getByRole('cell', { name: 'Invitation acceptée' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'A_CODE_FROM_THE_FUTURE' })).toBeVisible();
  await expect(page.getByText('Une erreur est survenue')).toHaveCount(0);
  await shot(page, 'walkin-audit');
});
