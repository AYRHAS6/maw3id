/**
 * One web app, three addresses:
 *   maw3id.lat          visitors: presentation and signup         ('site')
 *   app.maw3id.lat      staff: one sign-in, screens by role       ('staff')
 *   <handle>.maw3id.lat customers of one organization             ('organization')
 * Without VITE_APP_HOST (local development) the portal keeps serving every page ('all').
 * This only decides where a page opens: roles are checked by the api-gateway and the services.
 */
export type Space = 'all' | 'site' | 'staff' | 'organization';

type Hosts = { portal?: string; app?: string };
type Address = { protocol: string; hostname: string; port: string };

const configured: Hosts = { portal: import.meta.env.VITE_PORTAL_HOST, app: import.meta.env.VITE_APP_HOST };
const clean = (host?: string) => host?.trim().toLowerCase() ?? '';
const isLocal = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1';

/** The provider's portal (localhost, the Tiko domain itself) serves no single organization. */
export function onPortal(hostname = window.location.hostname, portalHost = configured.portal) {
  return isLocal(hostname) || (!!clean(portalHost) && hostname === clean(portalHost));
}

export function spaceOf(hostname: string, hosts: Hosts = configured): Space {
  const app = clean(hosts.app);
  const portal = clean(hosts.portal);
  if (!app || app === portal) return onPortal(hostname, portal) ? 'all' : 'organization';
  if (hostname === app) return 'staff';
  if (hostname === portal) return 'site';
  return isLocal(hostname) ? 'all' : 'organization';
}

export const currentSpace = () => spaceOf(window.location.hostname);

const STAFF_PAGES = /^\/(app|access|login|join|platform)(\/|\?|#|$)/;
const SITE_PAGES = /^\/signup(\/|\?|#|$)/;
const CUSTOMER_PAGES = /^\/(citizen|o|queue|arrival|booking|ticket|q|t|rdv)(\/|\?|#|$)/;

/** Pages of one organization's customers: they only open at that organization's address. */
export const isCustomerPage = (path: string) => CUSTOMER_PAGES.test(path);

/** The full address of a page that belongs to another space, or null when it opens right here. */
export function addressElsewhere(path: string, at: Address = window.location, hosts: Hosts = configured): string | null {
  const space = spaceOf(at.hostname, hosts);
  const app = clean(hosts.app);
  if (space === 'all' || !app || app === clean(hosts.portal)) return null;
  const origin = (host: string) => `${at.protocol}//${host}${at.port ? ':' + at.port : ''}`;
  if (STAFF_PAGES.test(path) && space !== 'staff') return origin(app) + path;
  if (SITE_PAGES.test(path) && space !== 'site' && clean(hosts.portal)) return origin(clean(hosts.portal)) + path;
  return null;
}

/** The presentation site's home page, from any space. */
export function siteHome(at: Address = window.location, hosts: Hosts = configured): string {
  const signup = addressElsewhere('/signup', at, hosts);
  return signup ? signup.replace(/\/signup$/, '/') : '/';
}

/**
 * Where an organization's customers open `path`: its own address. The staff space has no customer
 * page, so null there until the organization's address is known (never a link that cannot work).
 */
export function customerAddress(path: string, publicUrl: string | null | undefined, at: Address & { origin: string } = window.location, hosts: Hosts = configured): string | null {
  if (publicUrl) return new URL(path, publicUrl).href;
  return spaceOf(at.hostname, hosts) === 'staff' ? null : new URL(path, at.origin).href;
}
