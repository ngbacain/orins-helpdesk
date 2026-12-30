import { useEffect, useRef, useState } from 'react';
import { Columns3, Ellipsis, List, Plus } from 'lucide-react';
import { Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { statuses } from '../../../packages/ticket-values.js';
import { api, errorMessage, jakarta, type Ticket } from './api.js';
import { ButtonMotion as Button, ListItemMotion, RevealOnHome } from './animation.js';
import { copy, locale } from './i18n/index.js';
import { ticketGroupFor, ticketGroupIds, ticketGroups, type TicketGroup } from './ticket-groups.js';
import { TicketIcon, TicketState } from './ticket-status.js';
import { ChoiceSelect, ErrorLine, SearchPicker, Segmented, TicketSearch, icon } from './ui.js';

export function TicketList({ select, title, workQueue, crewHome }: {
  select: (id: string) => void; title: string; workQueue: boolean;
  crewHome?: { name: string; createTicket: () => void };
}) {
  const scope = useRef<HTMLElement>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [group, setGroup] = useState<TicketGroup | 'all'>('all');
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState<'table' | 'kanban'>('table');
  const [order, setOrder] = useState('newest');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [outlet, setOutlet] = useState('');
  const [assignment, setAssignment] = useState('');
  const [outlets, setOutlets] = useState<{ id: string; name: string }[]>([]);
  const [rowMenu, setRowMenu] = useState<string | null>(null);
  const querySequence = useRef(0);
  const shownTickets = order === 'oldest' ? [...tickets].reverse() : tickets;
  async function load(before?: string) {
    const sequence = ++querySequence.current;
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams();
      if (group !== 'all') query.set('statuses', statuses.filter(status => ticketGroupFor[status] === group).join(','));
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
  useEffect(() => { void load(); }, [group, appliedSearch, outlet, assignment]);
  useEffect(() => {
    if (workQueue) void api<typeof outlets>('/outlets').then(setOutlets).catch(error => setError(errorMessage(error)));
  }, [workQueue]);
  const ticketList = (items: Ticket[]) => <ul className="ticket-list">
    {items.map(ticket => <ListItemMotion key={ticket.id}><Button className="ticket-row" onPress={() => select(ticket.id)}>
      <span><small>{ticket.number} · {jakarta.format(new Date(ticket.created_at))}</small><strong>{ticket.title}</strong>
        {workQueue && <small>{copy.pelapor}: {ticket.reporter_name}</small>}
      </span>
      <TicketState status={ticket.status} priority={ticket.priority} />
    </Button></ListItemMotion>)}
  </ul>;
  const lanes = ticketGroupIds.map(id => ({ id, tickets: shownTickets.filter(ticket => ticketGroupFor[ticket.status] === id) }));
  return <section ref={scope} className={crewHome ? 'crew-board' : 'workspace-board'}>
    <RevealOnHome scope={scope} />
    {crewHome && <div className="crew-overview">
      <div className="glass-card crew-intro">
        <div data-home-reveal=""><p>{crewHome.name}</p><h1>{title}</h1></div>
        <p className="crew-intro-description">{copy.pantauTiketOutlet}</p>
      </div>
      <div className="glass-card crew-create">
        <p>{copy.laporkanGangguanIt}</p>
        <Button className="button primary" onPress={crewHome.createTicket}><Plus {...icon} />{copy.buatTiket}</Button>
      </div>
    </div>}
    <div className={crewHome ? 'glass-card crew-tickets' : 'panel workspace-tickets'}>
    <div className={workQueue ? 'workspace-filters' : undefined}>
    <div className="section-title">{crewHome ? <h2>{copy.daftarTiket}</h2> : <h1 data-home-reveal="">{title}</h1>}
      <ChoiceSelect label={copy.status} value={group} onChange={value => setGroup(ticketGroupIds.find(id => id === value) ?? 'all')}
        items={[{ id: 'all', name: copy.semuaStatus }, ...ticketGroupIds.map(id => ({ id, name: ticketGroups[id] }))]} />
    </div>
    {workQueue && <form className="queue-filters" onSubmit={event => { event.preventDefault(); setAppliedSearch(search.trim()); }}>
      <TicketSearch value={search} setValue={value => { setSearch(value); if (!value) setAppliedSearch(''); }} select={select} />
      <Button className="button" type="submit">{copy.cari}</Button>
      <SearchPicker label={copy.outlet} items={[{ id: 'all', name: copy.semuaOutlet }, ...outlets]} value={outlet || 'all'}
        onChange={value => setOutlet(value === 'all' ? '' : value)} />
      <ChoiceSelect label={copy.penugasan} value={assignment || 'all'} onChange={value => setAssignment(value === 'all' ? '' : value)}
        items={[{ id: 'all', name: copy.semuaTiket }, { id: 'mine', name: copy.tiketSaya }, { id: 'unassigned', name: copy.belumDitugaskan }]} />
      <ChoiceSelect label={copy.urutan} value={order} onChange={setOrder}
        items={[{ id: 'newest', name: copy.terbaru }, { id: 'oldest', name: copy.terlama }]} />
    </form>}
    {workQueue && <div className="queue-toolbar">
      <Segmented label={copy.tampilanAntrean} value={layout}
        choices={[{ value: 'table', label: copy.tabel, glyph: <List {...icon} /> }, { value: 'kanban', label: copy.kanban, glyph: <Columns3 {...icon} /> }]}
        onChange={setLayout} />
    </div>}
    </div>
    <ErrorLine message={error} />
    {loading && <p role="status">{copy.memuatTiket}</p>}
    {!loading && !error && !shownTickets.length && <p className="panel empty-state">{copy.belumAdaTiketPadaDaftarIni}</p>}
    {!workQueue && ticketList(shownTickets)}
    {workQueue && layout === 'kanban' && <div className="kanban" role="region" tabIndex={0} aria-label={copy.kanbanStatusTiket}>
      {lanes.map(lane => <section className="panel" key={lane.id}><h2>{ticketGroups[lane.id]}</h2>{ticketList(lane.tickets)}</section>)}
    </div>}
    {workQueue && layout === 'table' && shownTickets.length > 0 && <div className="table-wrap" tabIndex={0} role="region" aria-label={copy.daftarAntreanIt}>
      <table><caption className="sr-only">{copy.daftarAntreanIt}</caption><thead><tr><th scope="col">{copy.tiket}</th><th scope="col">{copy.outletDepartemen}</th>
        <th scope="col">{copy.pelapor}</th><th scope="col">{copy.kategori}</th><th scope="col">{copy.petugas}</th>
        <th scope="col">{copy.umur}</th><th scope="col">{copy.status}</th>
        <th scope="col">{copy.prioritas}</th><th scope="col"><span className="sr-only">{copy.aksiTiket}</span></th></tr></thead><tbody>
        {shownTickets.map(ticket => <tr key={ticket.id} onContextMenu={event => {
          if (!window.matchMedia('(pointer: fine)').matches) return;
          event.preventDefault(); setRowMenu(ticket.id);
        }}><td><small>{ticket.number}</small>
          <Button className="button quiet ticket-link" onPress={() => select(ticket.id)}>{ticket.title}</Button>
        </td><td>{ticket.outlet_name ?? ticket.department_name ?? '—'}</td><td>{ticket.reporter_name}</td><td>{ticket.category_name}</td>
          <td>{ticket.assignee_name ?? copy.belumDitugaskan}</td><td>{ticketAge(ticket.created_at)}</td>
          <td><TicketState status={ticket.status} /></td>
          <td><span className="label-icon" data-priority={ticket.priority}><TicketIcon priority={ticket.priority} />P{ticket.priority}</span></td>
          <td><MenuTrigger isOpen={rowMenu === ticket.id} onOpenChange={open => setRowMenu(open ? ticket.id : null)}>
            <Button className="icon-button" aria-label={`${copy.aksiTiket} ${ticket.number}`}><Ellipsis {...icon} /></Button>
            <Popover className="menu-popover"><Menu className="action-menu" onAction={key => {
              if (key === 'open') select(ticket.id);
              if (key === 'copy') void navigator.clipboard.writeText(new URL('/tickets/' + ticket.id, window.location.origin).href)
                .catch(failure => setError(errorMessage(failure)));
            }}><MenuItem id="open">{copy.bukaDetail}</MenuItem><MenuItem id="copy">{copy.salinTautan}</MenuItem></Menu></Popover>
          </MenuTrigger></td></tr>)}
      </tbody></table>
    </div>}
    {next && <Button className="button" isDisabled={loading} onPress={() => void load(next)}>{copy.muatLagi}</Button>}
    </div>
  </section>;
}

function ticketAge(created: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(created).valueOf()) / 60000));
  const [unit, divisor] = minutes >= 1440 ? ['day', 1440] : minutes >= 60 ? ['hour', 60] : ['minute', 1];
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(Math.floor(minutes / Number(divisor)));
}
