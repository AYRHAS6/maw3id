import { useEffect } from 'react';
import { ArrowLeft, ArrowRight, LockKeyhole } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { useT } from '../i18n';
import { Brand } from '../shared/ui';
import { login, startAuth } from '../auth';
import { currentSpace } from '../spaces';

/**
 * Staff sign-in: the Keycloak page (one realm). The organization and role come from the platform.
 * Someone already signed in goes to their space: only signing out leads back here. At the staff's own
 * address, nothing leads to the site.
 */
export function StaffLogin() {
  const t = useT();
  const [, go] = useLocation();
  const onPortal = currentSpace() === 'all';
  useEffect(() => {
    let current = true;
    void startAuth().then(signedIn => { if (current && signedIn) go('/access', { replace: true }); });
    return () => { current = false; };
  }, [go]);
  return (
    <main className="auth-layout">
      <aside className="auth-art landing-bg">
        <Brand />
        <div className="auth-art-copy"><span className="label">{t('login.artEyebrow')}</span><h1>{t('login.artTitle')}</h1><p>{t('login.artText')}</p></div>
        <span className="auth-foot">{t('common.tagline')}</span>
      </aside>
      <section className="auth-form-area">
        <div className="auth-form-wrap">
          {onPortal && <Link href="/" className="back-link"><ArrowLeft size={15} /> {t('common.backHome')}</Link>}
          <div className="auth-icon"><LockKeyhole size={21} /></div>
          <div className="label">{t('org.eyebrow')}</div>
          <h2>{t('login.title')}</h2>
          <p className="muted">{t('login.text')}</p>
          <button className="btn-dark form-submit" onClick={() => login('/access')} data-testid="button-login">{t('login.enter')} <ArrowRight size={16} /></button>
          {onPortal && <div className="auth-signup">{t('login.noAccount')} <Link href="/signup">{t('login.signup')}</Link></div>}
        </div>
      </section>
    </main>
  );
}
