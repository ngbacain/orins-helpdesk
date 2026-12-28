import { lazy, StrictMode, Suspense, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, Dialog, Heading, I18nProvider, Modal } from 'react-aria-components';
import { argbFromHex, hexFromArgb, themeFromSourceColor } from '@material/material-color-utilities';
import { channelLabels, exceptionLabels, menuScopeLabels, statusLabels, statuses, voidKindLabels } from '../../../packages/ticket-values.js';
import { api, errorMessage, jakarta, type Approval, type Identity, type Ticket, type TicketDetail, type Viewer } from './api.js';
import { compress } from './evidence.js';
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
      <h1>Masuk ke Orins Helpdesk</h1>
      <form onSubmit={login}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Kata sandi<input name="password" type="password" autoComplete="current-password" required /></label>
        <ErrorLine message={error} />
        <Button className="button primary" type="submit" isDisabled={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</Button>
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
  return <section className="panel form-panel"><h1>Pilih identitas outlet</h1><form onSubmit={identify}>
    <label>Identitas<select name="identity" required>
      {identities.map(person => <option key={person.id + person.role} value={person.id + ':' + person.role}>{person.display_name} ({person.role === 'so' ? 'SO' : 'Crew'})</option>)}
    </select></label>
    <label>PIN<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{6,12}" required /></label>
    <ErrorLine message={error} />
    <Button className="button primary" type="submit" isDisabled={!identities.length || busy}>Lanjutkan</Button>
  </form></section>;
}

function TicketList({ select, title, workQueue }: { select: (id: string) => void; title: string; workQueue: boolean }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [status, setStatus] = useState('');
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState<'table' | 'kanban'>('table');
  async function load(filter: string, before?: string) {
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams();
      if (filter) query.set('status', filter);
      if (before) query.set('before', before);
      const result = await api<{ items: Ticket[]; next: string | null }>('/tickets?' + query.toString());
      setTickets(current => before ? [...current, ...result.items] : result.items);
      setNext(result.next);
    } catch (error) { setError(errorMessage(error)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(''); }, []);
  const ticketList = (items: Ticket[]) => <ul className="ticket-list">
    {items.map(ticket => <li key={ticket.id}><Button className="ticket-row" onPress={() => select(ticket.id)}>
      <span><small>{ticket.number} · {jakarta.format(new Date(ticket.created_at))}</small><strong>{ticket.title}</strong></span>
      <span className="chip">P{ticket.priority} · {statusLabels[ticket.status]}</span>
    </Button></li>)}
  </ul>;
  const lanes = statuses.map(state => ({ state, tickets: tickets.filter(ticket => ticket.status === state) }))
    .filter(lane => lane.tickets.length > 0);
  return <section>
    <div className="section-title"><h1>{title}</h1>
      <label className="inline">Status<select value={status} onChange={event => {
        setStatus(event.target.value); void load(event.target.value);
      }}><option value="">Semua status</option>
        {statuses.map(item => <option key={item} value={item}>{statusLabels[item]}</option>)}
      </select></label>
    </div>
    {workQueue && <div className="actions" role="group" aria-label="Tampilan antrean">
      <Button className="button" aria-pressed={layout === 'table'} onPress={() => setLayout('table')}>Tabel</Button>
      <Button className="button" aria-pressed={layout === 'kanban'} onPress={() => setLayout('kanban')}>Kanban</Button>
    </div>}
    <ErrorLine message={error} />
    {loading && <p role="status">Memuat tiket…</p>}
    {!loading && !error && !tickets.length && <p className="panel">Belum ada tiket pada daftar ini.</p>}
    {!workQueue && ticketList(tickets)}
    {workQueue && layout === 'kanban' && lanes.length > 0 && <div className="kanban" aria-label="Kanban status tiket">
      {lanes.map(lane => <section className="panel" key={lane.state}><h2>{statusLabels[lane.state]}</h2>{ticketList(lane.tickets)}</section>)}
    </div>}
    {workQueue && layout === 'table' && tickets.length > 0 && <div className="table-wrap">
      <table><caption className="sr-only">Daftar antrean IT</caption><thead><tr><th scope="col">Tiket</th><th scope="col">Status</th>
        <th scope="col">Prioritas</th></tr></thead><tbody>
        {tickets.map(ticket => <tr key={ticket.id}><td><small>{ticket.number}</small>
          <Button className="button quiet ticket-link" onPress={() => select(ticket.id)}>{ticket.title}</Button>
        </td><td>{statusLabels[ticket.status]}</td><td>P{ticket.priority}</td></tr>)}
      </tbody></table>
    </div>}
    {next && <Button className="button" isDisabled={loading} onPress={() => void load(status, next)}>Muat lagi</Button>}
  </section>;
}

const taskLabels: Record<string, string> = {
  assign: 'Tugaskan', start: 'Mulai proses', wait_reporter: 'Tunggu pelapor', wait_parts: 'Tunggu sparepart',
  wait_vendor: 'Tunggu vendor', continue: 'Lanjutkan proses', resolve: 'Selesaikan', confirm: 'Konfirmasi selesai',
  unresolved: 'Masalah belum beres', reopen: 'Buka lagi', cancel: 'Batalkan', return: 'Kembalikan', reject: 'Tolak',
  approve: 'Setujui', deny: 'Tolak approval', priority: 'Ubah prioritas',
  submitted: 'Pengajuan dibuat', resubmitted: 'Pengajuan dikirim ulang', assigned: 'Penugasan diperbarui',
  approval_reassigned: 'Approval dialihkan', approval_reminder: 'Pengingat approval', approval_escalated: 'Approval dieskalasi',
  priority_overridden: 'Prioritas diperbarui', auto_closed: 'Ditutup otomatis', evidence_expired: 'Retensi bukti berakhir',
  evidence_hold_changed: 'Pengecualian retensi diperbarui',
  photo_added: 'Foto pendukung ditambahkan',
};
const withReason = ['wait_reporter', 'wait_parts', 'wait_vendor', 'unresolved', 'reopen', 'cancel', 'return', 'reject', 'deny', 'priority'];

function ActionDialog({ ticket, viewer, action, approval, onClose, onDone }: {
  ticket: TicketDetail; viewer: Viewer; action: string; approval?: Approval; onClose: () => void; onDone: () => void;
}) {
  const so = viewer.role === 'outlet' && (['confirm', 'unresolved'].includes(action)
    || (['cancel', 'reopen'].includes(action) && (viewer.identity_role === 'so' || viewer.crew_id !== ticket.outlet_identity_id)));
  const [people, setPeople] = useState<{ id: string; display_name: string }[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (so) void api<Identity[]>('/auth/outlet/identities').then(items => setPeople(items.filter(item => item.role === 'so'))).catch(error => setError(errorMessage(error)));
    if (action === 'assign') void api<{ id: string; display_name: string; team_id: string }[]>('/agents')
      .then(items => setPeople(items.filter(item => item.team_id === ticket.team_id))).catch(error => setError(errorMessage(error)));
  }, [so, action, ticket.team_id]);
  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const data = new FormData(event.currentTarget);
    const reason = String(data.get('reason') || '').trim() || undefined;
    try {
      if (action === 'assign') await api(`/tickets/${ticket.id}/assignments`, 'POST', { version: ticket.version, assigneeId: data.get('agent') });
      else if (action === 'priority') await api(`/tickets/${ticket.id}/priority-overrides`, 'POST', { version: ticket.version, priority: Number(data.get('priority')), reason });
      else if (action === 'approve' || action === 'deny') await api(`/approvals/${approval!.id}/decisions`, 'POST',
        { version: ticket.version, decision: action === 'approve' ? 'approve' : 'reject', reason });
      else {
        const verification = so ? await api<{ verification: string }>('/auth/outlet/verify-supervisor', 'POST', {
          ticketId: ticket.id, version: ticket.version, action, identityId: data.get('identity'), pin: data.get('pin'),
        }) : undefined;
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
      <Heading slot="title">{taskLabels[action]}</Heading>
      <form onSubmit={run}>
        {withReason.includes(action) && <label>Alasan<textarea name="reason" maxLength={2000} required /></label>}
        {action === 'resolve' && <label>Solusi<textarea name="solution" maxLength={2000} required /></label>}
        {action === 'assign' && <label>Agent IT<select name="agent" required>
          {people.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}
        </select></label>}
        {action === 'priority' && <label>Prioritas<select name="priority" defaultValue={ticket.priority}>
          {[1, 2, 3, 4].map(value => <option key={value} value={value}>P{value}</option>)}
        </select></label>}
        {so && <><label>Identitas SO<select name="identity" defaultValue={viewer.crew_id ?? ''} required>
          {people.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}
        </select></label><label>PIN SO<input name="pin" type="password" pattern="[0-9]{6,12}" inputMode="numeric" required /></label></>}
        <ErrorLine message={error} />
        <div className="actions"><Button className="button" onPress={onClose}>Kembali</Button>
          <Button className="button primary" type="submit" isDisabled={busy || ((so || action === 'assign') && !people.length)}>{taskLabels[action]}</Button></div>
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
      viewer.role === 'sa' ? api<Approval[]>('/approvals') : [],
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
  if (!ticket) return error ? <ErrorLine message={error} /> : <p role="status">Memuat detail tiket…</p>;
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
    isVoid ? 'Format Void' : 'Format Menu',
    isVoid ? `Jenis void: ${voidKindLabels[f.voidKind as keyof typeof voidKindLabels] ?? ''}`
      : `Jenis pengajuan: ${ticket.kind === 'menu_open' ? 'Buka Menu' : 'Tutup Menu'}`,
    `Nama Outlet: ${ticket.outlet_name ?? ''}`, `Nama PIC: ${String(f.pic ?? '')}`,
    `Waktu kejadian: ${f.happenedAt ? jakarta.format(new Date(String(f.happenedAt))) : ''} WIB`,
    `Jenis transaksi: ${isVoid ? channelLabels[f.channel as keyof typeof channelLabels] ?? '' : menuScopeLabels[f.menuScope as keyof typeof menuScopeLabels] ?? ''}`,
    ...(f.exception ? [`Kondisi khusus: ${exceptionLabels[f.exception as keyof typeof exceptionLabels]} ${String(f.exceptionDetail ?? '')}`] : []),
    `Detail masalah: ${ticket.description}`, ...(isVoid ? [`Nomor Void: ${String(f.voidNo ?? '')}`, `Nomor pengganti: ${String(f.replacementNo ?? '')}`] : []),
  ].join('\n') : '';
  return <div className="detail-grid">
    <section className="panel">
      <div className="section-title"><small>{ticket.number}</small><span className="chip">P{ticket.priority} · {statusLabels[ticket.status]}</span></div>
      <h1>{ticket.title}</h1><p>{ticket.description}</p>
      {ticket.department_name && <p><strong>Departemen </strong>{ticket.department_name}</p>}
      {(warning || notice) && <p className="notice" role="status">{warning ? 'Nomor transaksi juga digunakan pada pengajuan lain.' : notice}</p>}
      {ticket.solution && <p><strong>Solusi </strong>{ticket.solution}</p>}
      {posSummary && <details open><summary>Ringkasan POS</summary><pre>{posSummary}</pre>
        <Button className="button" onPress={() => void navigator.clipboard.writeText(posSummary).then(() => setNotice('Ringkasan tersalin.'), error => setError(errorMessage(error)))}>Salin ringkasan</Button>
      </details>}
      {ticket.attachments.length > 0 && <div className="evidence">{ticket.attachments.map(file => <figure key={file.id}>
        {file.purged_at ? <p>Bukti telah dihapus sesuai retensi.</p> : <a href={`/api/v1/attachments/${file.id}/content`} target="_blank" rel="noreferrer">
          <img src={`/api/v1/attachments/${file.id}/content`} alt={file.slot === 'replacement' ? 'Bukti pengganti' : 'Bukti tiket'} /></a>}
        <figcaption>{file.slot === 'replacement' ? 'Bukti pengganti' : file.slot === 'void' ? 'Bukti Void' : 'Foto pendukung'}</figcaption>
      </figure>)}</div>}
      {canUpload && <details><summary>Tambah foto pendukung</summary><form onSubmit={addPhoto}>
        <label>Foto baru<input type="file" name="photo" required accept="image/png,image/jpeg,image/webp" /></label>
        <Button className="button" isDisabled={uploading} type="submit">{uploading ? 'Mengunggah…' : 'Unggah foto'}</Button>
      </form></details>}
      <ErrorLine message={error} />
      <div className="actions">{workflowActions(ticket, viewer, approval).map(item => <Button key={item} className="button"
        onPress={() => setAction(item)}>{taskLabels[item]}</Button>)}
        {ticket.status === 'needs_correction' && ['outlet', 'sa'].includes(viewer.role)
          && <Button className="button primary" onPress={() => setEditing(true)}>Perbaiki pengajuan</Button>}
      </div>
    </section>
    <section className="panel">
      <h2>Aktivitas</h2>
      <ol className="timeline">{events.map((item, index) => <li key={item.created_at + index}>
        <span>{item.detail.status ? statusLabels[item.detail.status] : taskLabels[item.event_type] ?? item.event_type.replaceAll('_', ' ')}</span>
        <small>{jakarta.format(new Date(item.created_at))}</small>
        {item.detail.reason && <p>{item.detail.reason}</p>}
      </li>)}</ol>
      <h2>Komentar</h2>
      {comments.map(item => <div className="comment" key={item.id}><strong>{item.author}{item.internal && ' · Internal'}</strong><p>{item.body}</p></div>)}
      {!['management', 'admin'].includes(viewer.role) && <form onSubmit={comment}>
        <label>Komentar baru<textarea name="body" required maxLength={4000} /></label>
        {internal && <label className="check"><input type="checkbox" name="internal" /> Catatan internal</label>}
        <Button className="button" type="submit">Kirim komentar</Button>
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
  return <section><h1>Approval POS</h1><ErrorLine message={error} />
    {!items && !error && <p role="status">Memuat approval…</p>}
    {items?.length === 0 && <p className="panel">Tidak ada pengajuan yang menunggu approval.</p>}
    <ul className="ticket-list">{items?.map(item => <li key={item.id}><Button className="ticket-row" onPress={() => select(item.ticket_id)}>
      <span><small>{item.number} · {item.outlet_name}</small><strong>{item.title}</strong></span>
      <span className="chip">Menunggu Approval</span>
    </Button></li>)}</ul>
  </section>;
}

function Inbox({ select }: { select: (id: string) => void }) {
  const [items, setItems] = useState<{ id: string; ticket_id: string; message: string; read_at: string | null }[]>();
  const [error, setError] = useState('');
  useEffect(() => { void api<NonNullable<typeof items>>('/notifications').then(setItems).catch(error => setError(errorMessage(error))); }, []);
  return <section><h1>Notifikasi</h1><ErrorLine message={error} />{items?.length === 0 && <p>Belum ada notifikasi.</p>}
    <ul className="ticket-list">{items?.map(item => <li key={item.id}>
      <Button className="ticket-row" onPress={() => void api(`/notifications/${item.id}`, 'PATCH').then(() => select(item.ticket_id)).catch(error => setError(errorMessage(error)))}>
        {item.message}{!item.read_at && <span className="chip">Baru</span>}
      </Button>
    </li>)}</ul></section>;
}

const adminExamples: Record<string, object> = {
  areas: { id: 'contoh-area', name: 'CONTOH Area' },
  outlets: { id: 'contoh-outlet', name: 'CONTOH Outlet', areaId: 'contoh-area' },
  departments: { id: 'contoh-dept', name: 'CONTOH Departemen' },
  teams: { id: 'contoh-tim', name: 'CONTOH Tim' },
  accounts: { id: 'contoh-akun-office', email: 'office@contoh.invalid', displayName: 'CONTOH Karyawan Office', role: 'office', departmentId: 'contoh-dept' },
  'outlet-identities': { id: 'contoh-identitas', displayName: 'CONTOH Identitas' },
  'outlet-roles': { identityId: 'contoh-identitas', outletId: 'contoh-outlet', role: 'so' },
  categories: { id: 'contoh-kategori', name: 'CONTOH IT Office', kind: 'incident', audience: 'office', teamId: 'contoh-tim', priority: 3, photoRequired: true },
  'category-area-routes': { categoryId: 'contoh-kategori', areaId: 'contoh-area', teamId: 'contoh-tim' },
  'approval-routes': { areaId: 'contoh-area', primaryId: 'contoh-akun', substituteId: null, escalationId: null },
  'approval-policy': { label: 'CONTOH', reminder: 30, escalation: 60, substitute: 120, repeat: 120, email: true },
  'workflow-policy': { label: 'CONTOH', closeDays: 3, reopenDays: 7, evidenceRetentionDays: 180 },
};
function Admin() {
  const [resource, setResource] = useState('areas');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [items, setItems] = useState<unknown>();
  const [payload, setPayload] = useState('');
  useEffect(() => {
    setSaved(false); setError(''); setItems(undefined); setPayload('');
    void api('/admin/' + resource).then(setItems).catch(error => setError(errorMessage(error)));
  }, [resource]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaved(false); setError('');
    try {
      await api('/admin/' + resource, 'PUT', JSON.parse(payload) as unknown);
      setPayload(''); setItems(await api('/admin/' + resource)); setSaved(true);
    } catch (error) { setError(errorMessage(error)); }
  }
  return <section className="panel form-panel"><h1>Konfigurasi admin</h1>
    <label>Jenis konfigurasi<select value={resource} onChange={event => setResource(event.target.value)}>
      {Object.keys(adminExamples).map(item => <option key={item}>{item}</option>)}
    </select></label>
    <details><summary>Data tersimpan</summary><pre>{JSON.stringify(items, null, 2)}</pre></details>
    <details><summary>Contoh format JSON</summary><pre>{JSON.stringify(adminExamples[resource], null, 2)}</pre></details>
    <form onSubmit={save}>
      <label>Nilai JSON<textarea rows={8} value={payload} onChange={event => setPayload(event.target.value)} required /></label>
      <ErrorLine message={error} />{saved && <p role="status">Konfigurasi tersimpan.</p>}
      <Button className="button primary" type="submit">Simpan konfigurasi</Button>
    </form>
  </section>;
}

function Application() {
  const [viewer, setViewer] = useState<Viewer | null>();
  const [page, setPage] = useState('tickets');
  const [id, setId] = useState('');
  const [duplicate, setDuplicate] = useState(false);
  const [pickIdentity, setPickIdentity] = useState(false);
  const [dark, setDark] = useState(window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [error, setError] = useState('');
  async function who() {
    setViewer(await api<Viewer>('/me'));
    setPage('tickets'); setPickIdentity(false);
  }
  useEffect(() => { void who().catch(() => setViewer(null)); }, []);
  function select(id: string, warning = false) {
    setId(id); setDuplicate(warning); setPage('detail');
  }
  async function logout() {
    try { await api('/auth/logout', 'POST'); setViewer(null); }
    catch (error) { setError(errorMessage(error)); }
  }
  if (viewer === undefined) return <main className="signed-out"><p role="status">Memuat aplikasi…</p></main>;
  if (!viewer) return <Login onDone={who} />;
  const identify = viewer.role === 'outlet' && (pickIdentity || !viewer.crew_id);
  const canCreate = ['outlet', 'office', 'sa'].includes(viewer.role) && !identify;
  const workQueue = viewer.role === 'it_supervisor' || viewer.role === 'agent';
  const nav = [{ id: 'tickets', label: 'Tiket' }, { id: 'inbox', label: 'Notifikasi' },
    ...(['sa', 'admin'].includes(viewer.role) ? [{ id: 'approval', label: 'Approval' }] : []),
    ...(viewer.role === 'admin' ? [{ id: 'admin', label: 'Admin' }] : [])];
  return <>
    <header><div className="app-bar"><Button className="brand" onPress={() => setPage('tickets')}>Orins Helpdesk</Button>
      <div className="actions"><span className="viewer">{viewer.crew_name ?? viewer.display_name}</span>
        <Button className="button quiet" onPress={() => { setDark(!dark); setTheme(!dark); }}>{dark ? 'Tema terang' : 'Tema gelap'}</Button>
        <Button className="button quiet" onPress={() => void logout()}>Keluar</Button>
      </div></div></header>
    <div className="shell">
      {!identify && <nav aria-label="Navigasi utama">
        {nav.map(item => <Button key={item.id} className="nav-button" aria-current={item.id === page ? 'page' : undefined}
          onPress={() => setPage(item.id)}>{item.label}</Button>)}
        {viewer.role === 'outlet' && <Button className="nav-button" onPress={() => setPickIdentity(true)}>Ganti identitas</Button>}
      </nav>}
      <main>
        <ErrorLine message={error} />
        <Suspense fallback={<p role="status">Memuat formulir…</p>}>{identify ? <Identify onDone={who} /> : <>
          {page === 'tickets' && <TicketList select={select} workQueue={workQueue} title={workQueue ? 'Antrean IT' : 'Tiket'} />}
          {page === 'new' && <TicketForm viewer={viewer} onDone={select} />}
          {page === 'detail' && <TicketView key={id} id={id} viewer={viewer} warning={duplicate} onDone={select} />}
          {page === 'approval' && <Queue select={select} />}
          {page === 'inbox' && <Inbox select={select} />}
          {page === 'admin' && <Admin />}
        </>}</Suspense>
      </main>
    </div>
    {canCreate && page !== 'new' && <Button className="button primary fab" onPress={() => setPage('new')}>Buat tiket</Button>}
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><I18nProvider locale="id-ID"><Application /></I18nProvider></StrictMode>);
