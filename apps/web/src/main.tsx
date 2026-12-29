import { channelLabels, copy, exceptionLabels, menuScopeLabels, statusLabels, unreadNotificationsLabel, voidKindLabels } from './i18n/id.js';
import { lazy, StrictMode, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, Dialog, Heading, I18nProvider, Modal } from 'react-aria-components';
import { argbFromHex, hexFromArgb, themeFromSourceColor } from '@material/material-color-utilities';
import { statuses } from '../../../packages/ticket-values.js';
import { api, errorMessage, jakarta, type Approval, type Identity, type Ticket, type TicketDetail, type Viewer } from './api.js';
import { compress } from './evidence.js';
import { Admin } from './admin.js';
import { Credentials } from './credentials.js';
import './style.css';

const TicketForm = lazy(() => import('./ticket-form.js').then(module => ({ default: module.TicketForm })));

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
}
setTheme(window.matchMedia('(prefers-color-scheme: dark)').matches);

function ErrorLine({ message }: { message: string }) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}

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
    <div className="brand-mark" aria-hidden="true">O</div>
    <section className="panel login">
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
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api<Identity[]>('/auth/outlet/identities').then(setIdentities).catch(error => setError(errorMessage(error))); }, []);
  async function identify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const data = new FormData(event.currentTarget);
    const identity = identities.find(item => item.id + ':' + item.role === data.get('identity'));
    if (!identity) { setBusy(false); return; }
    try { await api('/auth/outlet/identify', 'POST', { identityId: identity.id, role: identity.role, pin: data.get('pin') }); await onDone(); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <section className="panel form-panel"><h1>{copy.pilihIdentitasOutlet}</h1><form onSubmit={identify}>
    <label>{copy.identitas}<select name="identity" required>
      {identities.map(person => <option key={person.id + person.role} value={person.id + ':' + person.role}>{person.display_name} ({person.role === 'so' ? 'SO' : copy.crew})</option>)}
    </select></label>
    <label>PIN<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{6,12}" required /></label>
    <ErrorLine message={error} />
    <Button className="button primary" type="submit" isDisabled={!identities.length || busy}>{copy.lanjutkan}</Button>
  </form></section>;
}

function TicketIcon({ priority, status }: { priority?: number; status?: Ticket['status'] }) {
  const paths = {
    ok: 'M3 8l3 3 7-7', wait: 'M6 3v10M10 3v10', stop: 'M4 4l8 8m0-8l-8 8',
    progress: 'M4 8h8m-4-4 4 4-4 4', alert: 'M8 3v6m0 3v1', regular: 'M4 8h8',
  };
  const variant = priority ? (priority <= 2 ? 'alert' : 'regular') :
    ['closed', 'resolved'].includes(status ?? '') ? 'ok' :
      ['approval_rejected','rejected_it','cancelled'].includes(status ?? '') ? 'stop' :
        status?.startsWith('waiting') || status === 'approval_pending' ? 'wait' : 'progress';
  return <svg aria-hidden="true" className="ticket-icon" width="16" height="16" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[variant]} /></svg>;
}

function TicketState({ ticket }: { ticket: Pick<Ticket, 'status' | 'priority'> }) {
  return <span className="chip" data-testid="ticket-state">
    <TicketIcon priority={ticket.priority} />P{ticket.priority} · <TicketIcon status={ticket.status} />{statusLabels[ticket.status]}
  </span>;
}

function TicketList({ select, title, workQueue }: { select: (id: string) => void; title: string; workQueue: boolean }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [status, setStatus] = useState('');
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState<'table' | 'kanban'>('table');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [outlet, setOutlet] = useState('');
  const [assignment, setAssignment] = useState('');
  const [outlets, setOutlets] = useState<{ id: string; name: string }[]>([]);
  const querySequence = useRef(0);
  async function load(before?: string) {
    const sequence = ++querySequence.current;
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams();
      if (status) query.set('status', status);
      if (appliedSearch) query.set('q', appliedSearch);
      if (outlet) query.set('outletId', outlet);
      if (assignment) query.set('assignment', assignment);
      if (before) query.set('before', before);
      const result = await api<{ items: Ticket[]; next: string | null }>('/tickets?' + query.toString());
      if (sequence !== querySequence.current) return;
      setTickets(current => before ? [...current, ...result.items] : result.items);
      setNext(result.next);
    } catch (error) { if (sequence === querySequence.current) setError(errorMessage(error)); }
    finally { if (sequence === querySequence.current) setLoading(false); }
  }
  useEffect(() => { void load(); }, [status, appliedSearch, outlet, assignment]);
  useEffect(() => {
    if (workQueue) void api<typeof outlets>('/outlets').then(setOutlets).catch(error => setError(errorMessage(error)));
  }, [workQueue]);
  const ticketList = (items: Ticket[]) => <ul className="ticket-list">
    {items.map(ticket => <li key={ticket.id}><Button className="ticket-row" onPress={() => select(ticket.id)}>
      <span><small>{ticket.number} · {jakarta.format(new Date(ticket.created_at))}</small><strong>{ticket.title}</strong>
        {workQueue && <small>{copy.pelapor}: {ticket.reporter_name}</small>}
      </span>
      <TicketState ticket={ticket} />
    </Button></li>)}
  </ul>;
  const lanes = statuses.map(state => ({ state, tickets: tickets.filter(ticket => ticket.status === state) }))
    .filter(lane => lane.tickets.length > 0);
  return <section>
    <div className="section-title"><h1>{title}</h1>
      <label className="inline">{copy.status}<select value={status} onChange={event => setStatus(event.target.value)}><option value="">{copy.semuaStatus}</option>
        {statuses.map(item => <option key={item} value={item}>{statusLabels[item]}</option>)}
      </select></label>
    </div>
    {workQueue && <form className="queue-filters" onSubmit={event => { event.preventDefault(); setAppliedSearch(search.trim()); }}>
      <label>{copy.cariTiket}<input type="search" value={search} maxLength={100} onChange={event => {
        setSearch(event.target.value);
        if (!event.target.value) setAppliedSearch('');
      }} placeholder={copy.nomorTiketNomorSmAtauOutlet} /></label>
      <Button className="button" type="submit">{copy.cari}</Button>
      <label>{copy.outlet}<select value={outlet} onChange={event => setOutlet(event.target.value)}>
        <option value="">{copy.semuaOutlet}</option>{outlets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>{copy.penugasan}<select value={assignment} onChange={event => setAssignment(event.target.value)}>
        <option value="">{copy.semuaTiket}</option><option value="mine">{copy.tiketSaya}</option><option value="unassigned">{copy.belumDitugaskan}</option>
      </select></label>
    </form>}
    {workQueue && <div className="actions" role="group" aria-label={copy.tampilanAntrean}>
      <Button className="button" aria-pressed={layout === 'table'} onPress={() => setLayout('table')}>{copy.tabel}</Button>
      <Button className="button" aria-pressed={layout === 'kanban'} onPress={() => setLayout('kanban')}>{copy.kanban}</Button>
    </div>}
    <ErrorLine message={error} />
    {loading && <p role="status">{copy.memuatTiket}</p>}
    {!loading && !error && !tickets.length && <p className="panel">{copy.belumAdaTiketPadaDaftarIni}</p>}
    {!workQueue && ticketList(tickets)}
    {workQueue && layout === 'kanban' && lanes.length > 0 && <div className="kanban" aria-label={copy.kanbanStatusTiket}>
      {lanes.map(lane => <section className="panel" key={lane.state}><h2>{statusLabels[lane.state]}</h2>{ticketList(lane.tickets)}</section>)}
    </div>}
    {workQueue && layout === 'table' && tickets.length > 0 && <div className="table-wrap">
      <table><caption className="sr-only">{copy.daftarAntreanIt}</caption><thead><tr><th scope="col">{copy.tiket}</th><th scope="col">{copy.outletDepartemen}</th>
        <th scope="col">{copy.pelapor}</th><th scope="col">{copy.kategori}</th><th scope="col">{copy.petugas}</th>
        <th scope="col">{copy.umur}</th><th scope="col">{copy.status}</th>
        <th scope="col">{copy.prioritas}</th></tr></thead><tbody>
        {tickets.map(ticket => <tr key={ticket.id}><td><small>{ticket.number}</small>
          <Button className="button quiet ticket-link" onPress={() => select(ticket.id)}>{ticket.title}</Button>
        </td><td>{ticket.outlet_name ?? ticket.department_name ?? '—'}</td><td>{ticket.reporter_name}</td><td>{ticket.category_name}</td>
          <td>{ticket.assignee_name ?? copy.belumDitugaskan}</td><td>{ticketAge(ticket.created_at)}</td>
          <td><TicketIcon status={ticket.status} />{statusLabels[ticket.status]}</td>
          <td><TicketIcon priority={ticket.priority} />P{ticket.priority}</td></tr>)}
      </tbody></table>
    </div>}
    {next && <Button className="button" isDisabled={loading} onPress={() => void load(next)}>{copy.muatLagi}</Button>}
  </section>;
}

function ticketAge(created: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(created).valueOf()) / 60000));
  const [unit, divisor] = minutes >= 1440 ? ['day', 1440] : minutes >= 60 ? ['hour', 60] : ['minute', 1];
  return new Intl.NumberFormat('id-ID', { style: 'unit', unit, unitDisplay: 'long' }).format(Math.floor(minutes / Number(divisor)));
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
    try {
      if (action === 'assign') await api(`/tickets/${ticket.id}/assignments`, 'POST', { version: ticket.version, assigneeId: data.get('agent') });
      else if (action === 'reassign_approval') await api(`/approvals/${approval!.id}/assignments`, 'POST', { assigneeId: data.get('agent'), reason });
      else if (action === 'priority') await api(`/tickets/${ticket.id}/priority-overrides`, 'POST', { version: ticket.version, priority: Number(data.get('priority')), reason });
      else if (action === 'approve' || action === 'deny') await api(`/approvals/${approval!.id}/decisions`, 'POST',
        { version: ticket.version, decision: action === 'approve' ? 'approve' : 'reject', reason });
      else {
        const verification = so ? await api<{ verification?: string; pinChangeRequired?: boolean }>('/auth/outlet/verify-supervisor', 'POST', {
          ticketId: ticket.id, version: ticket.version, action, identityId: data.get('identity'), pin: data.get('pin'),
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
  return <Modal isOpen onOpenChange={open => { if (!open) onClose(); }} isDismissable className="modal">
    <Dialog className="panel dialog">
      <Heading slot="title">{actionLabel}</Heading>
      <form onSubmit={run}>
        {withReason.includes(action) && <label>{copy.alasan}<textarea name="reason" maxLength={2000} required /></label>}
        {action === 'resolve' && <label>{copy.solusi}<textarea name="solution" maxLength={2000} required /></label>}
        {choosePerson && <label>{action === 'assign' ? copy.agentIt : copy.supervisorAreaBaru}<select name="agent" required>
          {people.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}
        </select></label>}
        {action === 'priority' && <label>{copy.prioritas}<select name="priority" defaultValue={ticket.priority}>
          {[1, 2, 3, 4].map(value => <option key={value} value={value}>P{value}</option>)}
        </select></label>}
        {so && <><label>{copy.identitasSo}<select name="identity" defaultValue={viewer.crew_id ?? ''} required>
          {people.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}
        </select></label><label>{copy.pinSo}<input name="pin" type="password" pattern="[0-9]{6,12}" inputMode="numeric" required /></label></>}
        {pinChange && <label>{copy.pinSoBaru}<input name="newPin" type="password" pattern="[0-9]{6,12}" inputMode="numeric" required /></label>}
        <ErrorLine message={error} />
        <div className="actions"><Button className="button" onPress={onClose}>{copy.kembali}</Button>
          <Button className="button primary" type="submit" isDisabled={busy || ((so || choosePerson) && !people.length)}>{actionLabel}</Button></div>
      </form>
    </Dialog>
  </Modal>;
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
  const f = ticket.form;
  const posSummary = isVoid || isMenu ? [
    isVoid ? copy.formatVoid : copy.formatMenu,
    isVoid ? `${copy.jenisVoid}: ${voidKindLabels[f.voidKind as keyof typeof voidKindLabels] ?? ''}`
      : `${copy.jenisPengajuan}: ${ticket.kind === 'menu_open' ? copy.bukaMenu : copy.tutupMenu}`,
    `${copy.namaOutletRingkasan}: ${ticket.outlet_name ?? ''}`, `${copy.namaPic}: ${String(f.pic ?? '')}`,
    `${copy.waktuKejadian}: ${f.happenedAt ? jakarta.format(new Date(String(f.happenedAt))) : ''} ${copy.zonaWaktuWib}`,
    `${copy.jenisTransaksi}: ${isVoid ? channelLabels[f.channel as keyof typeof channelLabels] ?? '' : menuScopeLabels[f.menuScope as keyof typeof menuScopeLabels] ?? ''}`,
    ...(f.exception ? [`${copy.kondisiKhusus}: ${exceptionLabels[f.exception as keyof typeof exceptionLabels]} ${String(f.exceptionDetail ?? '')}`] : []),
    `${copy.detailMasalah}: ${ticket.description}`, ...(isVoid ? [`${copy.nomorVoidRingkasan}: ${String(f.voidNo ?? '')}`,
      `${copy.nomorPenggantiRingkasan}: ${String(f.replacementNo ?? '')}`] : []),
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
      <div className="actions">{workflowActions(ticket, viewer, approval).map(item => <Button key={item} className="button"
        onPress={() => setAction(item)}>{item === 'reassign_approval' ? copy.alihkanApproval : taskLabels[item]}</Button>)}
        {ticket.status === 'needs_correction' && ['outlet', 'sa'].includes(viewer.role)
          && <Button className="button primary" onPress={() => setEditing(true)}>{copy.perbaikiPengajuan}</Button>}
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
    {action && <ActionDialog ticket={ticket} viewer={viewer} action={action} approval={approval} onClose={() => setAction('')}
      onDone={() => { setAction(''); void load().catch(error => setError(errorMessage(error))); }} />}
  </div>;
}

function Queue({ select }: { select: (id: string) => void }) {
  const [items, setItems] = useState<Approval[]>();
  const [error, setError] = useState('');
  useEffect(() => { void api<Approval[]>('/approvals').then(setItems).catch(error => setError(errorMessage(error))); }, []);
  return <section><h1>{copy.approvalPos}</h1><ErrorLine message={error} />
    {!items && !error && <p role="status">{copy.memuatApproval}</p>}
    {items?.length === 0 && <p className="panel">{copy.tidakAdaPengajuanYangMenungguApproval}</p>}
    <ul className="ticket-list">{items?.map(item => <li key={item.id}><Button className="ticket-row" onPress={() => select(item.ticket_id)}>
      <span><small>{item.number} · {item.outlet_name}</small><strong>{item.title}</strong><small>{copy.pelapor}: {item.reporter_name}</small></span>
      <span className="chip">{copy.menungguApproval}</span>
    </Button></li>)}</ul>
  </section>;
}

function Inbox({ select, refreshUnread }: { select: (id: string) => void; refreshUnread: () => void }) {
  const [items, setItems] = useState<{ id: string; ticket_id: string; href: string; message: string; read_at: string | null }[]>();
  const [error, setError] = useState('');
  useEffect(() => { void api<NonNullable<typeof items>>('/notifications').then(setItems).catch(error => setError(errorMessage(error))); }, []);
  return <section><h1>{copy.notifikasi}</h1><ErrorLine message={error} />{items?.length === 0 && <p>{copy.belumAdaNotifikasi}</p>}
    <ul className="ticket-list">{items?.map(item => <li key={item.id}>
      <a href={item.href} className="ticket-row" onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(item.ticket_id);
        void api(`/notifications/${item.id}`, 'PATCH').then(refreshUnread).catch(error => setError(errorMessage(error)));
      }}>
        {item.message}{!item.read_at && <span className="chip">{copy.baru}</span>}
      </a>
    </li>)}</ul></section>;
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
  if (!viewer) return <Login onDone={who} />;
  const identify = viewer.role === 'outlet' && (pickIdentity || !viewer.crew_id);
  const mustChangePin = viewer.pin_change_required && !identify;
  const canCreate = ['outlet', 'office', 'sa'].includes(viewer.role) && !identify;
  const workQueue = viewer.role === 'it_supervisor' || viewer.role === 'agent';
  const nav = [{ id: 'tickets', label: copy.tiket }, { id: 'inbox', label: copy.notifikasi },
    ...(['sa', 'admin'].includes(viewer.role) ? [{ id: 'approval', label: copy.approval }] : []),
    ...(viewer.role === 'admin' ? [{ id: 'admin', label: 'Admin' }] : [])];
  return <>
    <header><div className="app-bar"><Button className="brand" onPress={() => navigate('tickets')}>{copy.orinsHelpdesk}</Button>
      <div className="actions"><span className="viewer">{viewer.crew_name ?? viewer.display_name}</span>
        <Button className="button quiet" onPress={() => { setDark(!dark); setTheme(!dark); }}>{dark ? copy.temaTerang : copy.temaGelap}</Button>
        <Button className="button quiet" onPress={() => void logout()}>{copy.keluar}</Button>
      </div></div></header>
    <div className="shell">
      {!identify && !mustChangePin && <nav aria-label={copy.navigasiUtama}>
        {nav.map(item => <Button key={item.id} className="nav-button" aria-current={item.id === page ? 'page' : undefined}
          aria-label={item.id === 'inbox' ? unreadNotificationsLabel(unread) : undefined}
          onPress={() => navigate(item.id)}>{item.label}{item.id === 'inbox' && unread > 0 && <span className="chip" aria-hidden="true">{unread}</span>}</Button>)}
        <Button className="nav-button" onPress={() => navigate('credentials')}>{copy.kredensial}</Button>
        {viewer.role === 'outlet' && <Button className="nav-button" onPress={() => setPickIdentity(true)}>{copy.gantiIdentitas}</Button>}
      </nav>}
      <main>
        <ErrorLine message={error} />
        <Suspense fallback={<p role="status">{copy.memuatFormulir}</p>}>{identify ? <Identify onDone={who} /> :
          mustChangePin || page === 'credentials' ? <Credentials viewer={viewer} onPinChanged={who}
            onPasswordChanged={() => { setUnread(0); setViewer(null); }} /> : <>
          {page === 'tickets' && <TicketList select={select} workQueue={workQueue} title={workQueue ? copy.antreanIt : copy.tiket} />}
          {page === 'new' && <TicketForm viewer={viewer} onDone={select} />}
          {page === 'detail' && <TicketView key={id} id={id} viewer={viewer} warning={duplicate} onDone={select} />}
          {page === 'approval' && <Queue select={select} />}
          {page === 'inbox' && <Inbox select={select} refreshUnread={refreshUnread} />}
          {page === 'admin' && <Admin />}
        </>}</Suspense>
      </main>
    </div>
    {canCreate && !mustChangePin && page !== 'new' && <Button className="button primary fab" onPress={() => navigate('new')}>{copy.buatTiket}</Button>}
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><I18nProvider locale="id-ID"><Application /></I18nProvider></StrictMode>);
