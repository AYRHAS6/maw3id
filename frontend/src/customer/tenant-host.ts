import { api } from '../api';
import { currentSpace } from '../spaces';

/** The organization whose own address (fit.tiko.ma, rendezvous.clinique.ma) serves this page. */
export type TenantHost = { slug: string; name: string; logoUrl?: string; color?: string };

let lookup: Promise<TenantHost | null> | null = null;

/**
 * Resolves the organization from the address bar, once per page load. On an organization's
 * address the citizen space acts for that organization only, under its own name and colors.
 */
export function tenantHost(): Promise<TenantHost | null> {
  if (currentSpace() !== 'organization') return Promise.resolve(null);
  lookup ??= api.tenantAtHost()
    .then(async tenant => {
      sessionStorage.setItem('tiko.citizen-tenant', tenant.tenantId);
      const profile = await api.publicWorkspace(tenant.slug);
      return { slug: tenant.slug, name: profile.name, logoUrl: profile.logoUrl || undefined, color: profile.color || undefined };
    })
    .catch(() => null);
  return lookup;
}
