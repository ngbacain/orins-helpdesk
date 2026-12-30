import type { Status } from '../../../packages/ticket-values.js';
import { language, statusLabels } from './i18n/index.js';

export const ticketGroups = {
  new: statusLabels.new,
  processing: statusLabels.processing,
  waiting: language === 'id' ? 'Menunggu' : 'Waiting',
  resolved: statusLabels.resolved,
  closed: statusLabels.closed,
  stopped: language === 'id' ? 'Ditolak / Batal' : 'Rejected / Cancelled',
};

export type TicketGroup = keyof typeof ticketGroups;
export const ticketGroupIds = Object.keys(ticketGroups) as TicketGroup[];

export const ticketGroupFor: Record<Status, TicketGroup> = {
  new: 'new',
  assigned: 'processing',
  processing: 'processing',
  reopened: 'processing',
  approval_pending: 'waiting',
  waiting_reporter: 'waiting',
  waiting_parts: 'waiting',
  waiting_vendor: 'waiting',
  needs_correction: 'waiting',
  resolved: 'resolved',
  closed: 'closed',
  approval_rejected: 'stopped',
  rejected_it: 'stopped',
  cancelled: 'stopped',
};

export const ticketCaptions: Record<Status, string> = {
  ...statusLabels,
  new: language === 'id' ? 'Belum ditugaskan' : 'Not yet assigned',
  processing: language === 'id' ? 'Sedang ditangani IT' : 'IT is working on it',
  resolved: language === 'id' ? 'Menunggu konfirmasi' : 'Awaiting confirmation',
  closed: language === 'id' ? 'Penanganan berakhir' : 'Work completed',
};
