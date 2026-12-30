import { channelLabels, copy, exceptionLabels, menuScopeLabels, statusLabels, unreadNotificationsLabel, voidKindLabels } from './i18n/id.js';
import { lazy, StrictMode, Suspense, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Dialog, Heading, I18nProvider, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { ArrowRight, Bell, ChevronDown, ClipboardCheck, Ellipsis, Headset, ListTodo, Plus, Search, Settings2, UserRound } from 'lucide-react';
import { argbFromHex, hexFromArgb, themeFromSourceColor } from '@material/material-color-utilities';
import { api, errorMessage, jakarta, type Approval, type Identity, type TicketDetail, type Viewer } from './api.js';
import { compress } from './evidence.js';
import { Credentials } from './credentials.js';
import { TicketIcon, TicketState } from './ticket-status.js';
import { ChoiceSelect, ErrorLine, ResponsiveSelect, SearchPicker, TicketSearch, icon, useMobile } from './ui.js';
import { AnimatePresence, AppMotion, ButtonMotion as Button, ListItemMotion, ModalMotion, ScreenMotion, useDesktopScroll } from './animation.js';
import './style.css';

const TicketForm = lazy(() => import('./ticket-form.js').then(module => ({ default: module.TicketForm })));
const TicketList = lazy(() => import('./ticket-list.js').then(module => ({ default: module.TicketList })));
const Admin = lazy(() => import('./admin.js').then(module => ({ default: module.Admin })));

const colors = [themeFromSourceColor(argbFromHex('#5B338A')), themeFromSourceColor(argbFromHex('#FFCE00')),
  themeFromSourceColor(argbFromHex('#FF009C'))];
function setTheme(dark: boolean) {
  const key = dark ? 'dark' : 'light';
  const primary = colors[0]!.schemes[key].toJSON();
  const secondary = colors[1]!.schemes[key].toJSON();
  const tertiary = colors[2]!.schemes[key].toJSON();
  for (const [name, value] of Object.entries(primary)) {
    const source = /secondary/i.test(name) ? secondary : /tertiary/i.test(name) ? tertiary : primary;
    document.documentElement.style.setProperty('--' + name.replace(/[A-Z]/g, part => '-' + part.toLowerCase()),
      hexFromArgb(source[name as keyof typeof source] ?? value));
  }
  document.documentElement.style.colorScheme = key;
  document.documentElement.dataset.theme = key;
  const neutral = dark
    ? { background: '#14131a', surface: '#1e1c24', 'on-surface': '#f5f2fa', 'on-background': '#f5f2fa', 'on-surface-variant': '#cfc8da', 'outline-variant': '#494452' }
    : { background: '#f6f6fa', surface: '#ffffff', 'on-surface': '#24212c', 'on-background': '#24212c', 'on-surface-variant': '#57515f', 'outline-variant': '#dedbe5', primary: '#5B338A' };
  for (const [name, value] of Object.entries(neutral)) document.documentElement.style.setProperty('--' + name, value);
}
setTheme(window.matchMedia('(prefers-color-scheme: dark)').matches);

function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const values = new FormData(event.currentTarget);
    try {
      await api('/auth/login', 'POST', { email: values.get('email'), password: values.get('password') });
      await onDone();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <main className="signed-out">
    <section className="panel login">
      <div className="brand-mark"><Headset {...icon} size={24} /></div>
      <h1>{copy.masukKeOrinsHelpdesk}</h1>
      <form onSubmit={login}>
        <label>{copy.email}<input name="email" type="email" autoComplete="username" required /></label>
        <label>{copy.kataSandi}<input name="password" type="password" autoComplete="current-password" required /></label>
        <ErrorLine message={error} />
        <Button className="button primary" type="submit" isDisabled={busy}>{busy ? 'Memeriksa…' : copy.masuk}</Button>
      </form>
    </section>
  </main>;
}

function Identify({ onDone }: { onDone: () => Promise<void> }) {
  const [identities, setIdentities] = useState<Identity[]>([]);
  const [identityId, setIdentity] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api<Identity[]>('/auth/outlet/identities').then(setIdentities).catch(error => setError(errorMessage(error))); }, []);
  async function identify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const data = new FormData(event.currentTarget);
    const identity = identities.find(item => item.id + ':' + item.role === selected);
    if (!identity) { setBusy(false); return; }
    try { await api('/auth/outlet/identify', 'POST', { identityId: identity.id, role: identity.role, pin: data.get('pin') }); await onDone(); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  const options = identities.map(person => ({ id: person.id + ':' + person.role, name: `${person.display_name} (${person.role === 'so' ? 'SO' : copy.crew})` }));
  const selected = identityId ?? options[0]?.id ?? '';
  return <section className="panel form-panel"><h1>{copy.pilihIdentitasOutlet}</h1><form onSubmit={identify}>
    <ResponsiveSelect label={copy.identitas} required items={options} value={selected} onChange={setIdentity} />
    <label>PIN<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{6,12}" required /></label>
    <ErrorLine message={error} />
    <Button className="button primary" type="submit" isDisabled={!identities.length || busy}>{copy.lanjutkan}</Button>
  </form></section>;
}

const taskLabels: Record<string, string> = {
  assign: 'Tugaskan', start: copy.mulaiProses, wait_reporter: copy.tungguPelapor, wait_parts: copy.tungguSparepart,
  wait_vendor: copy.tungguVendor, continue: copy.lanjutkanProses, resolve: 'Selesaikan', confirm: copy.konfirmasiSelesai,
  unresolved: copy.masalahBelumBeres, reopen: copy.bukaLagi, cancel: 'Batalkan', return: 'Kembalikan', reject: 'Tolak',
  approve: 'Setujui', deny: copy.tolakApproval, priority: copy.ubahPrioritas,
  submitted: copy.pengajuanDibuat, resubmitted: copy.pengajuanDikirimUlang, assigned: copy.penugasanDiperbarui,
  approval_reassigned: copy.approvalDialihkan, approval_reminder: copy.pengingatApproval, approval_escalated: copy.approvalDieskalasi,
  priority_overridden: copy.prioritasDiperbarui, auto_closed: copy.ditutupOtomatis, evidence_expired: copy.retensiBuktiBerakhir,
  evidence_hold_changed: copy.pengecualianRetensiDiperbarui,
  photo_added: copy.fotoPendukungDitambahkan,
};
const withReason = ['wait_reporter', 'wait_parts', 'wait_vendor', 'unresolved', 'reopen', 'cancel', 'return', 'reject', 'deny', 'priority', 'reassign_approval'];

function ActionDialog({ ticket, viewer, action, approval, onClose, onDone }: {
  ticket: TicketDetail; viewer: Viewer; action: string; approval?: Approval; onClose: () => void; onDone: () => void;
}) {
  const so = viewer.role === 'outlet' && (['confirm', 'unresolved'].includes(action)
    || (['cancel', 'reopen'].includes(action) && (viewer.identity_role === 'so' || viewer.crew_id !== ticket.outlet_identity_id)));
  const [people, setPeople] = useState<{ id: string; display_name: string }[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pinChange, setPinChange] = useState(false);
  const [person, setPerson] = useState<string | null>(null);
  const [supervisorIdentity, setSupervisorIdentity] = useState<string | null>(null);
  const [priority, setPriority] = useState('1');
  const selectedSo = supervisorIdentity ?? (people.some(item => item.id === viewer.crew_id) ? viewer.crew_id : people[0]?.id) ?? '';
  const choosePerson = action === 'assign' || action === 'reassign_approval';
  const actionLabel = action === 'reassign_approval' ? copy.alihkanApproval : taskLabels[action];
  useEffect(() => {
    if (so) void api<Identity[]>('/auth/outlet/identities').then(items => setPeople(items.filter(item => item.role === 'so'))).catch(error => setError(errorMessage(error)));
    if (action === 'assign') void api<{ id: string; display_name: string; team_id: string }[]>('/agents')
      .then(items => setPeople(items.filter(item => item.team_id === ticket.team_id))).catch(error => setError(errorMessage(error)));
    if (action === 'reassign_approval' && approval) void api<typeof people>(`/approvals/${approval.id}/candidates`)
      .then(setPeople).catch(error => setError(errorMessage(error)));
  }, [so, action, ticket.team_id, approval]);
  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const data = new FormData(event.currentTarget);
    const reason = String(data.get('reason') || '').trim() || undefined;
    const assigneeId = person ?? people[0]?.id;
    try {
      if (action === 'assign') await api(`/tickets/${ticket.id}/assignments`, 'POST', { version: ticket.version, assigneeId });
      else if (action === 'reassign_approval') await api(`/approvals/${approval!.id}/assignments`, 'POST', { assigneeId, reason });
      else if (action === 'priority') await api(`/tickets/${ticket.id}/priority-overrides`, 'POST', { version: ticket.version, priority: Number(priority), reason });
      else if (action === 'approve' || action === 'deny') await api(`/approvals/${approval!.id}/decisions`, 'POST',
        { version: ticket.version, decision: action === 'approve' ? 'approve' : 'reject', reason });
      else {
        const verification = so ? await api<{ verification?: string; pinChangeRequired?: boolean }>('/auth/outlet/verify-supervisor', 'POST', {
          ticketId: ticket.id, version: ticket.version, action, identityId: selectedSo, pin: data.get('pin'),
          newPin: data.get('newPin') || undefined,
        }) : undefined;
        if (verification?.pinChangeRequired) { setPinChange(true); return; }
        await api(`/tickets/${ticket.id}/${['return', 'reject'].includes(action) ? 'pos/reviews' : 'transitions'}`, 'POST', {
          version: ticket.version, action, reason, solution: data.get('solution') || undefined, soVerification: verification?.verification,
        });
      }
      onDone();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <ModalMotion isOpen onOpenChange={open => { if (!open) onClose(); }} isDismissable className="modal">
    <Dialog className="panel dialog">
      <Heading slot="title">{actionLabel}</Heading>
      <form onSubmit={run}>
        {withReason.includes(action) && <label>{copy.alasan}<textarea name="reason" maxLength={2000} required /></label>}
        {action === 'resolve' && <label>{copy.solusi}<textarea name="solution" maxLength={2000} required /></label>}
        {choosePerson && <SearchPicker label={action === 'assign' ? copy.agentIt : copy.supervisorAreaBaru}
          items={people.map(item => ({ id: item.id, name: item.display_name }))} value={person ?? people[0]?.id ?? ''} onChange={setPerson} required />}
        {action === 'priority' && <ChoiceSelect label={copy.prioritas} value={priority} onChange={setPriority}
          items={['1', '2', '3', '4'].map(id => ({ id, name: 'P' + id }))} />}
        {so && <><ResponsiveSelect label={copy.identitasSo} required value={selectedSo} onChange={setSupervisorIdentity}
          items={people.map(item => ({ id: item.id, name: item.display_name }))} />
          <label>{copy.pinSo}<input name="pin" type="password" pattern="[0-9]{6,12}" inputMode="numeric" required /></label></>}
        {pinChange && <label>{copy.pinSoBaru}<input name="newPin" type="password" pattern="[0-9]{6,12}" inputMode="numeric" required /></label>}
        <ErrorLine message={error} />
        <div className="actions"><Button className="button" onPress={onClose}>{copy.kembali}</Button>
          <Button className="button primary" type="submit" isDisabled={busy || (so && !people.length) || (choosePerson && !(person ?? people[0]?.id))}>{actionLabel}</Button></div>
      </form>
    </Dialog>
  </ModalMotion>;
}

function workflowActions(ticket: TicketDetail, viewer: Viewer, approval?: Approval) {
  const acts: string[] = [];
  const internal = viewer.role === 'agent' || viewer.role === 'it_supervisor';
  const assigned = internal && (ticket.assignee_id === viewer.id || viewer.role === 'it_supervisor');
  const requester = (viewer.role === 'office' || viewer.role === 'sa') && ticket.account_id === viewer.id;
  const outletAuthor = viewer.role === 'outlet' && (viewer.crew_id === ticket.outlet_identity_id || viewer.identity_role === 'so');
  if (viewer.role === 'it_supervisor' && ['new', 'reopened', 'assigned', 'processing', 'waiting_reporter', 'waiting_parts', 'waiting_vendor'].includes(ticket.status)) acts.push('assign', 'priority');
  if (assigned && ticket.status === 'assigned') acts.push('start');
  if (assigned && ticket.status === 'processing') acts.push('resolve', 'wait_reporter', 'wait_parts', 'wait_vendor');
  if (assigned && ['waiting_reporter', 'waiting_parts', 'waiting_vendor'].includes(ticket.status)) acts.push('continue');
  if (internal && !['incident', 'request'].includes(ticket.kind) && ['assigned', 'processing', 'waiting_reporter', 'waiting_parts', 'waiting_vendor'].includes(ticket.status)) acts.push('return', 'reject');
  if ((viewer.role === 'outlet' || (requester && viewer.role === 'office')) && ticket.status === 'resolved') acts.push('confirm', 'unresolved');
  if ((outletAuthor || requester) && ticket.status === 'closed') acts.push('reopen');
  if ((outletAuthor || requester) && ['new', 'approval_pending', 'needs_correction'].includes(ticket.status)) acts.push('cancel');
  if (viewer.role === 'sa' && approval?.assigned_to === viewer.id && ticket.status === 'approval_pending') acts.push('approve', 'deny');
  if (viewer.role === 'admin' && approval && ticket.status === 'approval_pending') acts.push('reassign_approval');
  return acts;
}

function TicketView({ id, viewer, warning, onDone }: { id: string; viewer: Viewer; warning: boolean; onDone: (id: string, warning: boolean) => void }) {
  const [ticket, setTicket] = useState<TicketDetail>();
  const [events, setEvents] = useState<{ event_type: string; detail: { reason?: string; status?: keyof typeof statusLabels }; created_at: string }[]>([]);
  const [comments, setComments] = useState<{ id: string; body: string; author: string; internal: boolean }[]>([]);
  const [approval, setApproval] = useState<Approval>();
  const [action, setAction] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [uploading, setUploading] = useState(false);
  async function load() {
    const result = await Promise.all([
      api<TicketDetail>(`/tickets/${id}`),
      api<typeof events>(`/tickets/${id}/activity`),
      api<typeof comments>(`/tickets/${id}/comments`),
      ['sa', 'admin'].includes(viewer.role) ? api<Approval[]>('/approvals') : [],
    ]);
    setTicket(result[0]); setEvents(result[1]); setComments(result[2]); setApproval(result[3].find(item => item.ticket_id === id));
  }
  useEffect(() => { void load().catch(error => setError(errorMessage(error))); }, [id, viewer.role]);
  async function comment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await api(`/tickets/${id}/comments`, 'POST', { body: data.get('body'), internal: data.has('internal') });
      form.reset(); await load();
    } catch (error) { setError(errorMessage(error)); }
  }
  async function addPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('photo');
    if (!(file instanceof File) || !file.size) return;
    setUploading(true);
    try {
      const upload = new FormData();
      upload.append('file', await compress(file));
      await api(`/tickets/${id}/attachments`, 'POST', upload);
      form.reset(); await load();
    } catch (error) { setError(errorMessage(error)); }
    finally { setUploading(false); }
  }
  if (!ticket) return error ? <ErrorLine message={error} /> : <p role="status">{copy.memuatDetailTiket}</p>;
  if (editing) return <TicketForm viewer={viewer} edit={ticket} onDone={(id, warning) => {
    setEditing(false); onDone(id, warning); void load().catch(error => setError(errorMessage(error)));
  }} />;
  const internal = viewer.role === 'agent' || viewer.role === 'it_supervisor';
  const isVoid = ticket.kind === 'void';
  const isMenu = ticket.kind === 'menu_open' || ticket.kind === 'menu_close';
  const canUpload = !['management', 'admin'].includes(viewer.role)
    && !['approval_pending', 'approval_rejected', 'needs_correction', 'rejected_it', 'cancelled', 'closed'].includes(ticket.status);
  const availableActions = workflowActions(ticket, viewer, approval);
  const mainActions = availableActions.filter(item => ['assign', 'start', 'resolve', 'continue', 'confirm', 'unresolved', 'approve', 'reopen'].includes(item));
  const extraActions = availableActions.filter(item => !mainActions.includes(item));
  const f = ticket.form;
  const replacementNo = String(f.replacementNo ?? '').trim();
  const posSummary = isVoid || isMenu ? [
    isVoid ? copy.formatVoid : copy.formatMenu,
    isVoid ? `${copy.jenisVoid}: ${voidKindLabels[f.voidKind as keyof typeof voidKindLabels] ?? ''}`
      : `${copy.jenisPengajuan}: ${ticket.kind === 'menu_open' ? copy.bukaMenu : copy.tutupMenu}`,
    `${copy.namaOutletRingkasan}: ${ticket.outlet_name ?? ''}`, `${copy.namaPic}: ${String(f.pic ?? '')}`,
    `${copy.waktuKejadian}: ${f.happenedAt ? jakarta.format(new Date(String(f.happenedAt))) : ''} ${copy.zonaWaktuWib}`,
    `${copy.jenisTransaksi}: ${isVoid ? channelLabels[f.channel as keyof typeof channelLabels] ?? '' : menuScopeLabels[f.menuScope as keyof typeof menuScopeLabels] ?? ''}`,
    ...(f.exception ? [`${copy.kondisiKhusus}: ${exceptionLabels[f.exception as keyof typeof exceptionLabels]} ${String(f.exceptionDetail ?? '')}`] : []),
    `${copy.detailMasalah}: ${ticket.description}`,
    ...(isVoid ? [`${copy.nomorVoidRingkasan}: ${String(f.voidNo ?? '')}`] : []),
    ...(isVoid && replacementNo ? [`${copy.nomorPenggantiRingkasan}: ${replacementNo}`] : []),
  ].join('\n') : '';
  return <div className="detail-grid">
    <section className="panel">
      <div className="section-title"><small>{ticket.number}</small><TicketState ticket={ticket} /></div>
      <h1>{ticket.title}</h1><p>{ticket.description}</p>
      <dl className="ticket-meta">
        {Object.entries({
          [ticket.outlet_name ? copy.outlet : copy.departemen]: ticket.outlet_name ?? ticket.department_name,
          [copy.pelapor]: ticket.reporter_name, [copy.kontak]: ticket.contact, [copy.kategori]: ticket.category_name,
          [copy.labelTim]: ticket.team_name, [copy.petugas]: ticket.assignee_name ?? copy.belumDitugaskan,
        }).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
        {Object.entries((ticket.form?.fields ?? {}) as Record<string, string>).map(([key, value]) => <div key={key}>
          <dt>{ticket.category_fields.find(field => field.key === key)?.label ?? key}</dt><dd>{value}</dd>
        </div>)}
      </dl>
      {(warning || notice) && <p className="notice" role="status">{warning ? copy.nomorTransaksiJugaDigunakanPadaPengajuanLain : notice}</p>}
      {ticket.solution && <p><strong>{copy.solusi} </strong>{ticket.solution}</p>}
      {posSummary && <details open><summary>{copy.ringkasanPos}</summary><pre>{posSummary}</pre>
        <Button className="button" onPress={() => void navigator.clipboard.writeText(posSummary).then(() => setNotice(copy.ringkasanTersalin), error => setError(errorMessage(error)))}>{copy.salinRingkasan}</Button>
      </details>}
      {ticket.attachments.length > 0 && <div className="evidence">{ticket.attachments.map(file => <figure key={file.id}>
        {file.purged_at ? <p>{copy.buktiTelahDihapusSesuaiRetensi}</p> : <a href={`/api/v1/attachments/${file.id}/content`} target="_blank" rel="noreferrer">
          <img src={`/api/v1/attachments/${file.id}/content`} alt={file.slot === 'replacement' ? copy.buktiPengganti : copy.buktiTiket} /></a>}
        <figcaption>{file.slot === 'replacement' ? copy.buktiPengganti : file.slot === 'void' ? copy.buktiVoid : copy.fotoPendukung}</figcaption>
      </figure>)}</div>}
      {canUpload && <details><summary>{copy.tambahFotoPendukung}</summary><form onSubmit={addPhoto}>
        <label>{copy.fotoBaru}<input type="file" name="photo" required accept="image/png,image/jpeg,image/webp" /></label>
        <Button className="button" isDisabled={uploading} type="submit">{uploading ? 'Mengunggah…' : copy.unggahFoto}</Button>
      </form></details>}
      <ErrorLine message={error} />
      <div className="actions ticket-actions">{mainActions.map((item, index) => <Button key={item} className={index === 0 ? 'button primary' : 'button'}
        onPress={() => setAction(item)}>{item === 'reassign_approval' ? copy.alihkanApproval : taskLabels[item]}</Button>)}
        {ticket.status === 'needs_correction' && ['outlet', 'sa'].includes(viewer.role)
          && <Button className="button primary" onPress={() => setEditing(true)}>{copy.perbaikiPengajuan}</Button>}
        {extraActions.length > 0 && <MenuTrigger>
          <Button className="icon-button" aria-label={copy.aksiTiket}><Ellipsis {...icon} /></Button>
          <Popover className="menu-popover"><Menu className="action-menu" onAction={key => setAction(String(key))}>
            {extraActions.map(item => <MenuItem id={item} key={item}>{item === 'reassign_approval' ? copy.alihkanApproval : taskLabels[item]}</MenuItem>)}
          </Menu></Popover>
        </MenuTrigger>}
      </div>
    </section>
    <section className="panel">
      <h2>{copy.aktivitas}</h2>
      <ol className="timeline">{events.map((item, index) => <li key={item.created_at + index}>
        <span>{item.detail.status ? statusLabels[item.detail.status] : taskLabels[item.event_type] ?? item.event_type.replaceAll('_', ' ')}</span>
        <small>{jakarta.format(new Date(item.created_at))}</small>
        {item.detail.reason && <p>{item.detail.reason}</p>}
      </li>)}</ol>
      <h2>{copy.komentar}</h2>
      {comments.map(item => <div className="comment" key={item.id}><strong>{item.author}{item.internal && ' · Internal'}</strong><p>{item.body}</p></div>)}
      {!['management', 'admin'].includes(viewer.role) && <form onSubmit={comment}>
        <label>{copy.komentarBaru}<textarea name="body" required maxLength={4000} /></label>
        {internal && <label className="check"><input type="checkbox" name="internal" /> {copy.catatanInternal}</label>}
        <Button className="button" type="submit">{copy.kirimKomentar}</Button>
      </form>}
    </section>
    <AnimatePresence>{action && <ActionDialog key={action} ticket={ticket} viewer={viewer} action={action} approval={approval} onClose={() => setAction('')}
      onDone={() => { setAction(''); void load().catch(error => setError(errorMessage(error))); }} />}</AnimatePresence>
  </div>;
}

function Queue({ select }: { select: (id: string) => void }) {
  const [items, setItems] = useState<Approval[]>();
  const [error, setError] = useState('');
  useEffect(() => { void api<Approval[]>('/approvals').then(setItems).catch(error => setError(errorMessage(error))); }, []);
  return <section><h1>{copy.approvalPos}</h1><ErrorLine message={error} />
    {!items && !error && <p role="status">{copy.memuatApproval}</p>}
    {items?.length === 0 && <p className="panel">{copy.tidakAdaPengajuanYangMenungguApproval}</p>}
    <ul className="ticket-list">{items?.map(item => <ListItemMotion key={item.id}><Button className="ticket-row" onPress={() => select(item.ticket_id)}>
      <span><small>{item.number} · {item.outlet_name}</small><strong>{item.title}</strong><small>{copy.pelapor}: {item.reporter_name}</small></span>
      <span className="chip"><TicketIcon status="approval_pending" />{copy.menungguApproval}</span>
    </Button></ListItemMotion>)}</ul>
  </section>;
}

function Inbox({ select, refreshUnread }: { select: (id: string) => void; refreshUnread: () => void }) {
  const [items, setItems] = useState<{ id: string; ticket_id: string; href: string; message: string; read_at: string | null }[]>();
  const [error, setError] = useState('');
  useEffect(() => { void api<NonNullable<typeof items>>('/notifications').then(setItems).catch(error => setError(errorMessage(error))); }, []);
  return <section><h1>{copy.notifikasi}</h1><ErrorLine message={error} />{items?.length === 0 && <p>{copy.belumAdaNotifikasi}</p>}
    <ul className="ticket-list">{items?.map(item => <ListItemMotion key={item.id}>
      <a href={item.href} className="ticket-row" onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(item.ticket_id);
        void api(`/notifications/${item.id}`, 'PATCH').then(refreshUnread).catch(error => setError(errorMessage(error)));
      }}>
        {item.message}{!item.read_at && <span className="chip">{copy.baru}</span>}
      </a>
    </ListItemMotion>)}</ul></section>;
}

function readRoute() {
  const id = window.location.pathname.match(/^\/tickets\/([\da-f-]{36})$/i)?.[1];
  const page = new URLSearchParams(window.location.search).get('halaman');
  return id ? { page: 'detail', id } : { page: page && ['inbox','admin','approval','new','credentials'].includes(page) ? page : 'tickets', id: '' };
}

function Application() {
  const [viewer, setViewer] = useState<Viewer | null>();
  const [{ page, id }, setRoute] = useState(readRoute);
  const [duplicate, setDuplicate] = useState(false);
  const [pickIdentity, setPickIdentity] = useState(false);
  const [dark, setDark] = useState(window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [error, setError] = useState('');
  const [unread, setUnread] = useState(0);
  const [palette, setPalette] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const mobile = useMobile();
  useDesktopScroll(Boolean(viewer));
  const workQueue = viewer?.role === 'it_supervisor' || viewer?.role === 'agent';
  const showPalette = workQueue && !mobile && window.matchMedia('(pointer: fine)').matches;
  useEffect(() => {
    if (!showPalette) return;
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault(); setPaletteQuery(''); setPalette(open => !open);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [showPalette]);
  async function who() {
    setViewer(await api<Viewer>('/me'));
    setPickIdentity(false);
  }
  useEffect(() => { void who().catch(() => setViewer(null)); }, []);
  useEffect(() => {
    const refreshRoute = () => { setRoute(readRoute()); setDuplicate(false); };
    window.addEventListener('popstate', refreshRoute);
    return () => window.removeEventListener('popstate', refreshRoute);
  }, []);
  const refreshUnread = () => {
    void api<{ count: number }>('/notifications/unread-count').then(value => setUnread(value.count)).catch(() => {});
  };
  useEffect(() => {
    if (!viewer || (viewer.role === 'outlet' && (!viewer.crew_id || viewer.pin_change_required))) return;
    refreshUnread();
    const timer = window.setInterval(refreshUnread, 45000);
    return () => window.clearInterval(timer);
  }, [viewer]);
  function navigate(page: string, id = '') {
    setPalette(false);
    const href = page === 'detail' ? '/tickets/' + id : page === 'tickets' ? '/' : '/?halaman=' + page;
    if (window.location.pathname + window.location.search !== href) window.history.pushState(null, '', href);
    setRoute({ page, id });
  }
  function select(id: string, warning = false) {
    setDuplicate(warning); navigate('detail', id);
  }
  async function logout() {
    try { await api('/auth/logout', 'POST'); setViewer(null); }
    catch (error) { setError(errorMessage(error)); }
  }
  if (viewer === undefined) return <main className="signed-out"><p role="status">{copy.memuatAplikasi}</p></main>;
  if (!viewer) return <ScreenMotion><Login onDone={who} /></ScreenMotion>;
  const identify = viewer.role === 'outlet' && (pickIdentity || !viewer.crew_id);
  const mustChangePin = viewer.pin_change_required && !identify;
  const canCreate = ['outlet', 'office', 'sa'].includes(viewer.role) && !identify;
  const nav = [{ id: 'tickets', label: copy.tiket, glyph: ListTodo }, { id: 'inbox', label: copy.notifikasi, glyph: Bell },
    ...(['sa', 'admin'].includes(viewer.role) ? [{ id: 'approval', label: copy.approval, glyph: ClipboardCheck }] : []),
    ...(viewer.role === 'admin' ? [{ id: 'admin', label: 'Admin', glyph: Settings2 }] : [])];
  const toggleTheme = () => { setDark(!dark); setTheme(!dark); };
  return <>
    <header><div className="app-bar"><Button className="brand" onPress={() => navigate('tickets')}><span className="brand-icon"><Headset {...icon} /></span>{copy.orinsHelpdesk}</Button>
      <div className="header-actions">
        {showPalette && <Button className="button command-trigger" onPress={() => { setPaletteQuery(''); setPalette(true); }}>
          <Search {...icon} />{copy.cariPerintah}<kbd>Ctrl K</kbd>
        </Button>}
        {!mobile && <Button className="button quiet desktop-theme-toggle" onPress={toggleTheme}>{dark ? copy.temaTerang : copy.temaGelap}</Button>}
        <MenuTrigger>
          <Button className="account-trigger" aria-label={copy.akunSaya}><span className="account-avatar"><UserRound {...icon} /></span>
            <span className="viewer">{viewer.crew_name ?? viewer.display_name}</span><ChevronDown {...icon} />
          </Button>
          <Popover className="menu-popover"><Menu className="action-menu" onAction={key => {
            if (key === 'theme') toggleTheme();
            if (key === 'identity') setPickIdentity(true);
            if (key === 'credentials') navigate('credentials');
            if (key === 'logout') void logout();
          }}>
            <MenuItem id="theme">{dark ? copy.temaTerang : copy.temaGelap}</MenuItem>
            {viewer.role === 'outlet' && <MenuItem id="identity">{copy.gantiIdentitas}</MenuItem>}
            {!identify && !mustChangePin && <MenuItem id="credentials">{copy.kredensial}</MenuItem>}
            <MenuItem id="logout">{copy.keluar}</MenuItem>
          </Menu></Popover>
        </MenuTrigger>
      </div></div></header>
    <div className="shell">
      {!identify && !mustChangePin && <nav aria-label={copy.navigasiUtama}>
        {nav.map(item => <Button key={item.id} className="nav-button" aria-current={item.id === page ? 'page' : undefined}
          aria-label={item.id === 'inbox' ? unreadNotificationsLabel(unread) : undefined}
          onPress={() => navigate(item.id)}><item.glyph {...icon} /><span>{item.label}</span>
          {item.id === 'inbox' && unread > 0 && <span className="nav-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}</Button>)}
      </nav>}
      <main>
        <ErrorLine message={error} />
        <ScreenMotion key={identify ? 'identity' : mustChangePin ? 'pin' : page + id}>
        <Suspense fallback={<p role="status">{page === 'tickets' ? copy.memuatTiket : copy.memuatFormulir}</p>}>{identify ? <Identify onDone={who} /> :
          mustChangePin || page === 'credentials' ? <Credentials viewer={viewer} onPinChanged={who}
            onPasswordChanged={() => { setUnread(0); setViewer(null); }} /> : <>
          {page === 'tickets' && <TicketList select={select} workQueue={workQueue} title={workQueue ? copy.antreanIt : copy.tiket} />}
          {page === 'new' && <TicketForm viewer={viewer} onDone={select} />}
          {page === 'detail' && <TicketView key={id} id={id} viewer={viewer} warning={duplicate} onDone={select} />}
          {page === 'approval' && <Queue select={select} />}
          {page === 'inbox' && <Inbox select={select} refreshUnread={refreshUnread} />}
          {page === 'admin' && <Admin />}
        </>}</Suspense>
        </ScreenMotion>
      </main>
    </div>
    {canCreate && !mustChangePin && page !== 'new' && <Button className="button primary fab" onPress={() => navigate('new')}><Plus {...icon} />{copy.buatTiket}</Button>}
    <AnimatePresence>{showPalette && palette && <ModalMotion key="palette" isOpen onOpenChange={setPalette} isDismissable className="modal command-modal">
      <Dialog className="panel dialog"><Heading slot="title">{copy.pintasanIt}</Heading>
        <TicketSearch value={paletteQuery} setValue={setPaletteQuery} select={select} autoFocus />
        <div className="command-pages">{[{ id: 'tickets', label: copy.antreanIt }, { id: 'inbox', label: copy.notifikasi },
          { id: 'credentials', label: copy.kredensial }].map(item => <Button key={item.id} className="button quiet" onPress={() => navigate(item.id)}>
          {item.label}<ArrowRight {...icon} />
        </Button>)}</div>
      </Dialog>
    </ModalMotion>}</AnimatePresence>
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><I18nProvider locale="id-ID"><AppMotion><Application /></AppMotion></I18nProvider></StrictMode>);
