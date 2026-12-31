import { useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../api';
import { useT } from '../i18n';
import { ErrorNote } from '../shared/ui';
import { useApi } from '../shared/use-api';
import { WalkInForm } from './WalkIns';

export function ArrivalScreen() {
  const t = useT();
  const { data, error, reload } = useApi(api.organizationArrivalCode, []);
  const delay = data ? data.lifetimeSeconds * 500 : 5000;
  useEffect(() => {
    const timer = window.setInterval(reload, delay);
    return () => window.clearInterval(timer);
  }, [reload, delay]);
  // the code opens the organization's own address, wherever the staff screen is shown
  const url = data ? new URL('/arrival/' + data.proof, data.address ?? window.location.origin) : null;
  if (url && data) url.searchParams.set('organization', data.tenantSlug);
  return <><section className="soft-card book-card">
    <p>{t('org.counter.arrivalInstructions')}</p>
    {url && <QRCodeSVG className="qr-box" size={320} marginSize={4} value={url.href} />}
    <ErrorNote error={error} />
  </section>
    <WalkInForm />
  </>;
}
