import { ArrowRight, CircleAlert, CircleCheck, CirclePause, CircleX, Minus } from 'lucide-react';
import type { Ticket } from './api.js';
import { statusLabels } from './i18n/id.js';
import { icon } from './ui.js';

export function TicketIcon({ priority, status }: { priority?: number; status?: Ticket['status'] }) {
  const Symbol = priority ? (priority <= 2 ? CircleAlert : Minus) :
    ['closed', 'resolved'].includes(status ?? '') ? CircleCheck :
      ['approval_rejected','rejected_it','cancelled'].includes(status ?? '') ? CircleX :
        status?.startsWith('waiting') || status === 'approval_pending' ? CirclePause : ArrowRight;
  return <Symbol {...icon} className="ticket-icon" />;
}

export function TicketState({ ticket }: { ticket: Pick<Ticket, 'status' | 'priority'> }) {
  return <span className="chip" data-testid="ticket-state">
    <TicketIcon priority={ticket.priority} />P{ticket.priority} · <TicketIcon status={ticket.status} />{statusLabels[ticket.status]}
  </span>;
}
