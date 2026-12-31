import { useEffect, useRef, useState } from 'react';
import { LogOut, UserRound } from 'lucide-react';
import { logout, signedInPerson, startAuth } from '../auth';
import { useT } from '../i18n';
import { useApi } from '../shared/use-api';

/** The signed-in customer: an icon at the top right, which opens the name, the e-mail and the only sign-out. */
export function ProfileMenu() {
  const t = useT();
  const person = useApi(() => startAuth().then(signedIn => (signedIn ? signedInPerson() : null)), []);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  if (!person.data) return null;
  const { name, email } = person.data;
  return <div className="profile-menu" ref={menu}>
    <button ref={button} type="button" className="profile-button" aria-label={t('customer.profile.open')} title={t('customer.profile.open')}
      aria-expanded={open} aria-controls="profile-card" onClick={() => setOpen(!open)} data-testid="profile"><UserRound size={20} /></button>
    {open && <div className="profile-card" id="profile-card" data-testid="profile-card">
      {name && <b>{name}</b>}
      {email && <span>{email}</span>}
      <button type="button" className="btn-light" onClick={logout} data-testid="customer-sign-out"><LogOut size={16} /> {t('customer.citizen.logout')}</button>
    </div>}
  </div>;
}
