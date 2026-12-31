import { useEffect, useRef, useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { QrCode, X } from 'lucide-react';
import { api, type TicketStatus, type WalkIn } from '../api';
import { formatDate, formatTime, useT, type TKey } from '../i18n';
import { CustomerLink, ErrorNote, Pill, type Tone } from '../shared/ui';
import { useApi } from '../shared/use-api';
import { useLiveUpdates } from '../shared/use-live-updates';
import { customerAddress } from '../spaces';
import { useOrg } from './OrgSpace';

const TONES: Record<TicketStatus, Tone> = { WAITING: 'green', CALLED: 'amber', IN_SERVICE: 'amber', SERVED: 'gray', NO_SHOW: 'red', CANCELLED: 'gray' };
const ACTIVE: TicketStatus[] = ['WAITING', 'CALLED', 'IN_SERVICE'];

function requestUuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

type GivenTicket = { id: string; code: string; queueName: string };

/** The customer scans it and follows the ticket live: the ticket's page asks for no account. */
function TicketQrCode({ ticket, onClose }: { ticket: GivenTicket; onClose: () => void }) {
  const t = useT();
  const { workspace } = useOrg();
  const path = '/ticket/' + ticket.id;
  const url = customerAddress(path, workspace?.publicUrl);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="overlay">
    <div className="confirm-modal glass ticket-qr" role="dialog" aria-modal="true" aria-labelledby="ticket-qr-code" data-testid="ticket-qr">
      <button type="button" className="modal-x" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
      <div className="label">{ticket.queueName}</div>
      <h2 id="ticket-qr-code">{t('org.walkIn.ticket', { code: ticket.code })}</h2>
      {url ? <>
        <QRCodeSVG className="qr-box" size={260} marginSize={4} value={url} role="img" aria-label={t('org.walkIn.qrLabel')} data-url={url} />
        <p>{t('org.walkIn.scan')}</p>
        <CustomerLink className="text-link" path={path} publicUrl={workspace?.publicUrl}>{t('org.walkIn.openTicket')}</CustomerLink>
      </> : <p role="alert">{t('org.walkIn.noAddress')}</p>}
      <button type="button" ref={close} className="btn-dark" onClick={onClose}>{t('org.walkIn.done')}</button>
    </div>
  </div>;
}

/** Gives a ticket to a customer without appointment, then shows its QR code by itself. */
export function WalkInForm() {
  const t = useT();
  const { sites, session } = useOrg();
  const queues = useApi(async () => (await Promise.all(sites.map(site => api.queues(site.id)))).flat(), [sites]);
  const [busy, setBusy] = useState(false);
  const [given, setGiven] = useState<GivenTicket | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [requestId, setRequestId] = useState(requestUuid);
  const available = queues.data?.filter(queue => queue.publicCode && queue.open) ?? [];

  async function give(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      setGiven(await api.assistedArrival(String(data.get('queue')), String(data.get('name') ?? ''), requestId));
      setRequestId(requestUuid());
      form.reset();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <section className="soft-card book-card" data-testid="walk-in-form">
    <h2>{t('org.walkIn.title')}</h2>
    <p>{t('org.walkIn.help')}</p>
    <form className="walk-in-form" onSubmit={give}>
      <label className="field">{t('org.walkIn.service')}<select name="queue" required defaultValue="">
        <option value="">{t('org.walkIn.chooseService')}</option>
        {available.map(queue => <option key={queue.id} value={queue.publicCode}>{queue.name}</option>)}
      </select></label>
      <label className="field">{t('org.walkIn.name')}<input name="name" maxLength={80} autoComplete="off" /></label>
      <button className="btn-dark" disabled={busy || !available.length || session.user.readOnly}><QrCode size={16} /> {t('org.walkIn.give')}</button>
    </form>
    {queues.data && !available.length && <p>{t('org.walkIn.noQueue')}</p>}
    <ErrorNote error={error ?? queues.error} />
    {given && <TicketQrCode ticket={given} onClose={() => setGiven(null)} />}
  </section>;
}

/** Every visit without appointment, for the administrators and the agents alike. */
export function WalkInList() {
  const t = useT();
  const { sites, session, workspace } = useOrg();
  const visits = useApi(async () => (await Promise.all(sites.map(site => api.walkIns(site.id)))).flat()
    .sort((first, second) => Date.parse(second.createdAt) - Date.parse(first.createdAt)), [sites]);
  const [shown, setShown] = useState<WalkIn | null>(null);
  useLiveUpdates(session.user.readOnly ? null : '/api/live/organization', visits.reload, true);
  const rows = visits.data ?? [];
  return <>
    <ErrorNote error={visits.error} />
    <div className="table-card soft-card" data-testid="walk-in-list">
      <div className="table-caption"><span>{t('org.walkIn.list')}</span><span>{workspace?.name ?? session.org.name} · {t('org.walkIn.count', { n: rows.length })}</span></div>
      <table>
        <thead><tr><th>{t('org.appointments.when')}</th><th>{t('org.walkIn.ticketHead')}</th><th>{t('org.appointments.customer')}</th><th>{t('org.walkIn.serviceHead')}</th><th>{t('org.appointments.status')}</th><th>{t('org.walkIn.byHead')}</th><th aria-label={t('org.walkIn.qr')} /></tr></thead>
        <tbody>
          {rows.length ? rows.map(visit => <tr key={visit.id}>
            <td className="table-time">{formatDate(visit.createdAt, 'short')} · {formatTime(visit.createdAt)}</td>
            <td><b>{visit.code}</b></td>
            <td>{visit.customerName || t('org.counter.anonymous')}</td>
            <td>{visit.queueName}{visit.counter && <small className="cell-sub">{visit.counter}</small>}</td>
            <td><Pill tone={TONES[visit.status]}>{t(`ticket.status.${visit.status}` as TKey)}</Pill></td>
            <td>{visit.registeredBy ?? '—'}</td>
            <td>{ACTIVE.includes(visit.status) && <button type="button" className="outline-action" onClick={() => setShown(visit)}><QrCode size={15} /> {t('org.walkIn.qr')}</button>}</td>
          </tr>) : <tr><td colSpan={7} className="muted">{visits.data ? t('org.walkIn.empty') : t('common.loading')}</td></tr>}
        </tbody>
      </table>
    </div>
    {shown && <TicketQrCode ticket={shown} onClose={() => setShown(null)} />}
  </>;
}
