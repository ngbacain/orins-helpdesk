export const ticketKinds = ['incident', 'request', 'void', 'menu_open', 'menu_close'] as const;
export type TicketKind = typeof ticketKinds[number];
export const roles = ['outlet', 'office', 'sa', 'agent', 'it_supervisor', 'management', 'admin'] as const;
export type Role = typeof roles[number];
export const statuses = ['new', 'approval_pending', 'approval_rejected', 'assigned', 'processing',
  'waiting_reporter', 'waiting_parts', 'waiting_vendor', 'needs_correction', 'rejected_it', 'resolved',
  'closed', 'cancelled', 'reopened'] as const;
export type Status = typeof statuses[number];
export const channels = ['takeaway', 'delivery', 'gofood', 'grabfood', 'shopeefood'] as const;
export const menuScopes = ['all', 'online', 'offline'] as const;
export const voidKinds = ['replace', 'cancel', 'stored_menu'] as const;
export const slots = ['void', 'replacement', 'photo'] as const;
export type Slot = typeof slots[number];
