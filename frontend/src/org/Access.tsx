import { useEffect, useState } from 'react';
import { Building2, MailCheck } from 'lucide-react';
import { useLocation } from 'wouter';
import { api, ApiError } from '../api';
import { login, logout, registerCitizen, resumeDestination, startAuth, switchAccount, switchingAccount } from '../auth';
import { Landing } from '../landing/Landing';
import { StaffLogin } from './StaffLogin';
import { PublicWorkspacePage } from '../customer/PublicWorkspace';
import { currentSpace } from '../spaces';
import { useApi } from '../shared/use-api';
import { CenteredPage } from '../shared/CenteredPage';
import { ErrorNote } from '../shared/ui';
import { useT } from '../i18n';

function destination(role: string) { return role === 'AGENT' ? '/app/station' : '/app/operations'; }

export function HostHome() {
  const space = currentSpace();
  if (space === 'staff') return <StaffLogin />;
  if (space === 'site') return <Landing />;
  return <OrganizationHome portal={space === 'all'} />;
}

function OrganizationHome({ portal }: { portal: boolean }) {
  const resolved = useApi(api.tenantAtHost, []);
  if (resolved.data) return <PublicWorkspacePage slug={resolved.data.slug} />;
  if (portal) return <Landing />;
  // an organization's address: never the Maw3id home page, even when the organization cannot be served
  if (resolved.loading) return <CenteredPage brand={false}><p role="status">Recherche de l’organisation…</p></CenteredPage>;
  return <CenteredPage brand={false} testId="organization-unavailable">
    {resolved.error instanceof ApiError && resolved.error.status === 404
      ? <><h1>Espace indisponible</h1><p>Cette adresse ne correspond à aucun espace ouvert pour le moment. Réessayez plus tard ou contactez l’organisation.</p></>
      : <ErrorNote error={resolved.error} />}
  </CenteredPage>;
}

export function AuthReturn() {
  const [, go] = useLocation();
  useEffect(() => {
    let current = true;
    // a customer who loses the way back stays at the organization's address
    const home = currentSpace() === 'organization' ? '/citizen' : '/access';
    void startAuth().then(authenticated => {
      if (!current) return;
      // signed out to change accounts: straight to the sign-in form, then back where the person was
      const switching = authenticated ? null : switchingAccount();
      if (switching) return (switching === 'create' ? registerCitizen : login)(resumeDestination(home));
      go(authenticated ? resumeDestination(home) : home, { replace: true });
    });
    return () => { current = false; };
  }, [go]);
  return <CenteredPage brand={currentSpace() !== 'organization'}><p role="status">Connexion…</p></CenteredPage>;
}

export function AccessPage() {
  const t = useT();
  const access = useApi(api.myAccess, []);
  const [, go] = useLocation();
  const only = access.data?.length === 1 ? access.data[0] : undefined;
  const none = access.data?.length === 0;
  const staffOnly = currentSpace() === 'staff';
  useEffect(() => {
    if (only) {
      sessionStorage.setItem('tiko.staff-tenant', only.organizationId);
      go(destination(only.role), { replace: true });
    } else if (none && !staffOnly) {
      // no staff role: a citizen, whose space is at the organization's address
      go('/citizen', { replace: true });
    }
  }, [only, none, staffOnly, go]);
  const choose = (id: string, role: string) => {
    sessionStorage.setItem('tiko.staff-tenant', id);
    go(destination(role));
  };
  const signedOut = access.error instanceof ApiError && access.error.status === 401;
  return <CenteredPage icon={<Building2 size={21} />} eyebrow={t('org.eyebrow')} testId="access-page">
    <h1>Accès à mon organisation</h1>
    {signedOut && <p>Connectez-vous avec votre compte pour ouvrir l’espace de votre organisation.</p>}
    {access.data && access.data.length > 1 && <p>Choisissez l’espace à ouvrir.</p>}
    {access.loading && <p role="status">Vérification de votre accès…</p>}
    {signedOut
      ? <button className="btn-dark" onClick={() => login('/access')}>Se connecter</button>
      : <ErrorNote error={access.error} />}
    {access.data && access.data.length > 1 && access.data.map(item => <button className="btn-light" key={item.organizationId}
      onClick={() => choose(item.organizationId, item.role)}>{item.name} · {item.role === 'AGENT' ? 'Mon poste' : 'Administration'}</button>)}
    {none && staffOnly && <div data-testid="no-staff-access">
      <p>Ce compte n’est rattaché à aucune équipe. Votre espace client se trouve à l’adresse de votre organisation.</p>
      <button className="btn-light" onClick={logout}>Se déconnecter</button>
    </div>}
  </CenteredPage>;
}

export function JoinPage() {
  const [, go] = useLocation();
  const t = useT();
  const token = new URLSearchParams(window.location.search).get('token');
  const path = '/join?token=' + encodeURIComponent(token ?? '');
  const access = useApi(api.myAccess, []);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  return <CenteredPage icon={<MailCheck size={21} />} eyebrow={t('org.eyebrow')}>
    <h1>Accepter votre invitation</h1>
    <p>Utilisez le compte dont l’adresse e-mail figure sur l’invitation.</p>
    {!token ? <p role="alert">Lien d’invitation invalide.</p> : access.loading ? <p>Chargement…</p> : !access.data
      ? <><button className="btn-dark" onClick={() => login(path)}>Se connecter</button>
        <button className="btn-light" onClick={() => registerCitizen(path)}>Créer un compte</button>
        {access.error instanceof ApiError && access.error.status !== 401 && <ErrorNote error={access.error}/>}</>
      : <button className="btn-dark" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          const result = await api.acceptInvite(token);
          sessionStorage.setItem('tiko.staff-tenant', result.organizationId);
          go(destination(result.role), { replace: true });
        } catch (error) { setFailure(error); }
        finally { setBusy(false); }
      }}>Accepter et ouvrir mon espace</button>}
    {failure instanceof ApiError && failure.code === 'INVITATION_OTHER_ACCOUNT'
      ? <div role="alert" data-testid="invitation-other-account">
          <p>{t('error.INVITATION_OTHER_ACCOUNT')}</p>
          <button className="btn-dark" onClick={() => switchAccount(path)}>Changer de compte</button>
          <p>L’adresse invitée n’a pas encore de compte ?</p>
          <button className="btn-light" onClick={() => switchAccount(path, true)}>Créer le compte de l’adresse invitée</button>
        </div>
      : <ErrorNote error={failure} />}
  </CenteredPage>;
}
