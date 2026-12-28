export const ticketKinds = ['incident', 'request', 'void', 'menu_open', 'menu_close'] as const;
export type TicketKind = typeof ticketKinds[number];
export const roles = ['outlet', 'office', 'sa', 'agent', 'it_supervisor', 'management', 'admin'] as const;
export type Role = typeof roles[number];
export const statuses = ['new', 'approval_pending', 'approval_rejected', 'assigned', 'processing',
  'waiting_reporter', 'waiting_parts', 'waiting_vendor', 'needs_correction', 'rejected_it', 'resolved',
  'closed', 'cancelled', 'reopened'] as const;
export type Status = typeof statuses[number];
export const statusLabels: Record<Status, string> = {
  new: 'Baru', approval_pending: 'Menunggu Approval', approval_rejected: 'Approval Ditolak',
  assigned: 'Ditugaskan', processing: 'Diproses', waiting_reporter: 'Menunggu Pelapor',
  waiting_parts: 'Menunggu Sparepart', waiting_vendor: 'Menunggu Vendor', needs_correction: 'Perlu Perbaikan',
  rejected_it: 'Ditolak IT', resolved: 'Selesai', closed: 'Ditutup', cancelled: 'Dibatalkan', reopened: 'Dibuka Lagi',
};

export const channels = ['takeaway', 'delivery', 'gofood', 'grabfood', 'shopeefood'] as const;
export const channelLabels = { takeaway: 'Takeaway', delivery: 'Delivery', gofood: 'GoFood', grabfood: 'GrabFood', shopeefood: 'ShopeeFood' };
export const menuScopes = ['all', 'online', 'offline'] as const;
export const menuScopeLabels = { all: 'Semua penjualan', online: 'Online', offline: 'Offline' };
export const voidKinds = ['replace', 'cancel', 'stored_menu'] as const;
export const voidKindLabels = { replace: 'Pengganti transaksi', cancel: 'Batal transaksi', stored_menu: 'Hapus menu tersimpan' };
export const exceptionLabels = { no_driver: 'Tidak dapat driver', rain: 'Hujan', other: 'Lainnya' };
export const slots = ['void', 'replacement', 'photo'] as const;
export type Slot = typeof slots[number];
