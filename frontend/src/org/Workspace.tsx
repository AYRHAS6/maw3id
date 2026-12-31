import { useState, type FormEvent } from 'react';
import { CalendarClock } from 'lucide-react';
import { DomainSettings } from './DomainSettings';
import { api, type WorkspaceSettings } from '../api';
import { useT } from '../i18n';
import { ErrorNote, LockedBadge, lowestPlanWith } from '../shared/ui';
import { LogoField } from './LogoField';
import { hasModule, useOrg } from './OrgSpace';
import { ScheduleEditor } from './ScheduleEditor';

export function WorkspacePage() {
  const t = useT();
  const { workspace, session, plans, site } = useOrg();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [pickedLogo, setPickedLogo] = useState<string | null>(null); // null: the saved one
  const [schedule, setSchedule] = useState(() => new URLSearchParams(window.location.search).get('calendar') === '1');
  const branding = hasModule(session, 'BRANDING');

  if (!workspace) return <p>{t('org.workspace.unavailable')}</p>;
  const current = workspace;
  const logo = pickedLogo ?? current.logoUrl;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: keyof WorkspaceSettings) => String(fields.get(name) ?? current[name]);
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      await api.saveWorkspace({
        name: value('name'), logoUrl: logo, color: value('color'),
        contactEmail: value('contactEmail'), contactPhone: value('contactPhone'), address: value('address'),
        opensAt: value('opensAt'), closesAt: value('closesAt'),
      });
      setSaved(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <div className="settings-page">
    <form className="soft-card settings-card" onSubmit={save}>
      <header><h2>{t('org.workspace.identity')}</h2><p>{t('org.workspace.publicFields')}</p></header>
      <LogoField name={current.name} value={logo} disabled={!branding || session.user.readOnly} onChange={value => { setPickedLogo(value); setSaved(false); }} />
      {!branding && <LockedBadge plan={lowestPlanWith('BRANDING', plans)} />}
      <div className="field-grid">
        <label className="field">{t('org.workspace.displayName')}<input name="name" required maxLength={120} defaultValue={current.name} /></label>
        <label className="field">{t('org.sites.color')}<input name="color" type="color" disabled={!branding} defaultValue={current.color} /></label>
      </div>
      <h3>{t('org.workspace.contact')}</h3>
      <div className="field-grid">
        <label className="field">{t('org.workspace.email')}<input name="contactEmail" type="email" maxLength={254} defaultValue={current.contactEmail} /></label>
        <label className="field">{t('org.workspace.phone')}<input name="contactPhone" type="tel" maxLength={40} defaultValue={current.contactPhone} /></label>
        <label className="field field-wide">{t('org.sites.address')}<input name="address" maxLength={200} defaultValue={current.address} /></label>
      </div>
      <h3>{t('org.workspace.hours')}</h3>
      <div className="field-grid">
        <label className="field">{t('org.sites.opensAt')}<input name="opensAt" type="time" required defaultValue={current.opensAt} /></label>
        <label className="field">{t('org.sites.closesAt')}<input name="closesAt" type="time" required defaultValue={current.closesAt} /></label>
      </div>
      <ErrorNote error={error} />
      <footer>
        {saved && <p role="status">{t('org.workspace.saved')}</p>}
        <button className="btn-dark" disabled={busy || session.user.readOnly}>{t(busy ? 'common.saving' : 'common.save')}</button>
      </footer>
    </form>
    {site && !site.readOnly && <section className="soft-card settings-card settings-line">
      <header><h2>{t('org.sites.bookingSchedule')}</h2><p>{t('org.workspace.scheduleHint')}</p></header>
      <button className="btn-light" onClick={() => setSchedule(true)}><CalendarClock size={16} /> {t('org.workspace.scheduleEdit')}</button>
    </section>}
    <DomainSettings slug={current.tenantSlug} publicUrl={current.publicUrl} />
    {schedule && site && <ScheduleEditor site={{ ...site, name: current.name }} onClose={() => setSchedule(false)} />}
  </div>;
}
