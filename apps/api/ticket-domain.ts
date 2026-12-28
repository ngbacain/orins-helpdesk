import type { z } from 'zod';
import { type Slot, type Status, type TicketKind, type ticketInput, type Action } from '../../packages/contracts.js';
import { ensure } from './errors.js';

export type TicketForm = z.infer<typeof ticketInput>;
export const activeStatuses: readonly Status[] = ['assigned', 'processing', 'waiting_reporter', 'waiting_parts', 'waiting_vendor'];

export function isPos(kind: TicketKind) {
  return kind === 'void' || kind === 'menu_open' || kind === 'menu_close';
}

export function needsApproval(kind: TicketKind, channel?: string) {
  return kind === 'menu_open' || kind === 'menu_close' || (kind === 'void' && (channel === 'delivery' || channel === 'takeaway'));
}

export function validateTicket(kind: TicketKind, input: TicketForm, evidence: Slot[], photoRequired: boolean, now = new Date()) {
  if (!isPos(kind)) {
    ensure(!input.pos, 400, 'Kategori ini tidak memakai formulir POS');
    if (photoRequired) ensure(evidence.includes('photo'), 400, 'Foto wajib dilampirkan');
    return;
  }
  const form = input.pos;
  ensure(form && new Date(form.happenedAt) <= now, 400, 'Waktu kejadian POS wajib dan tidak boleh di masa depan');
  if (kind !== 'void') {
    ensure(form.menuScope && !form.voidKind && !form.channel && !form.voidNo && !form.replacementNo && !form.exception,
      400, 'Pilih cakupan penjualan untuk pengajuan menu');
    if (photoRequired) ensure(evidence.includes('photo'), 400, 'Foto wajib dilampirkan');
    return;
  }
  ensure(form.channel && form.voidKind && form.voidNo && !form.menuScope, 400, 'Jenis dan nomor transaksi Void wajib');
  ensure(evidence.filter(slot => slot === 'void').length === 1, 400, 'Satu bukti transaksi Void wajib');
  if (form.voidKind === 'replace') {
    ensure(form.replacementNo && form.replacementNo !== form.voidNo, 400, 'Nomor pengganti wajib dan harus berbeda');
    ensure(evidence.filter(slot => slot === 'replacement').length === 1, 400, 'Satu bukti transaksi pengganti wajib');
  } else {
    ensure(!form.replacementNo && !evidence.includes('replacement'), 400, 'Jenis Void ini tidak memakai transaksi pengganti');
  }
  if (form.channel === 'gofood' || form.channel === 'grabfood') {
    ensure(form.exception, 400, 'Pilih kondisi khusus GoFood/GrabFood');
    ensure(form.exception !== 'other' || form.exceptionDetail, 400, 'Keterangan kondisi Lainnya wajib');
  } else {
    ensure(!form.exception && !form.exceptionDetail, 400, 'Kondisi khusus hanya berlaku untuk GoFood/GrabFood');
  }
}

const workflow: Record<Action, { from: readonly Status[]; to: Status; reason?: true }> = {
  start: { from: ['assigned'], to: 'processing' },
  wait_reporter: { from: ['processing'], to: 'waiting_reporter', reason: true },
  wait_parts: { from: ['processing'], to: 'waiting_parts', reason: true },
  wait_vendor: { from: ['processing'], to: 'waiting_vendor', reason: true },
  continue: { from: ['waiting_reporter', 'waiting_parts', 'waiting_vendor'], to: 'processing' },
  resolve: { from: ['processing'], to: 'resolved' },
  confirm: { from: ['resolved'], to: 'closed' },
  unresolved: { from: ['resolved'], to: 'processing', reason: true },
  reopen: { from: ['closed'], to: 'reopened', reason: true },
  cancel: { from: ['new', 'approval_pending', 'needs_correction'], to: 'cancelled', reason: true },
  return: { from: activeStatuses, to: 'needs_correction', reason: true },
  reject: { from: activeStatuses, to: 'rejected_it', reason: true },
};

export function nextStatus(current: Status, action: Action, kind: TicketKind, reason?: string, solution?: string) {
  const rule = workflow[action];
  ensure(rule.from.includes(current), 409, 'Tindakan tidak berlaku pada status ini');
  if (rule.reason) ensure(reason?.trim(), 400, 'Alasan wajib diisi');
  if (action === 'resolve') ensure(solution?.trim(), 400, 'Solusi wajib diisi');
  if (action === 'return' || action === 'reject') ensure(isPos(kind), 409, 'Tindakan hanya untuk pengajuan POS');
  return rule.to;
}
