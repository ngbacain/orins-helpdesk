import { ArrowRight, CircleAlert, CircleCheck, CirclePause, CircleX, Minus } from 'lucide-react';
import type { Ticket } from './api.js';
import { ticketCaptions, ticketGroupFor, ticketGroups } from './ticket-groups.js';
import { icon } from './ui.js';

export function TicketIcon({ priority, status }: { priority?: number; status?: Ticket['status'] }) {
  const group = status && ticketGroupFor[status];
  const Symbol = priority ? (priority <= 2 ? CircleAlert : Minus) :
    group === 'closed' || group === 'resolved' ? CircleCheck :
      group === 'stopped' ? CircleX : status === 'needs_correction' ? CircleAlert :
        group === 'waiting' ? CirclePause : ArrowRight;
  return <Symbol {...icon} className="ticket-icon" />;
}

export function TicketState({ status, priority, reason }: { status: Ticket['status']; priority?: number; reason?: string }) {
  const group = ticketGroupFor[status];
  const note = reason && (reason.length > 140 ? reason.slice(0, 137).trimEnd() + '…' : reason);
  return <span className="ticket-state" data-status-group={group} data-needs-correction={status === 'needs_correction' || undefined}>
    <span className="chip" data-testid="ticket-state">
      {priority !== undefined && <><TicketIcon priority={priority} />P{priority} · </>}
      <TicketIcon status={status} />{ticketGroups[group]}
    </span>
    <small className="ticket-state-caption">{ticketCaptions[status]}{note && <> · {note}</>}</small>
  </span>;
}
