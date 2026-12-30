import * as id from './id.js';
import { english } from './en.js';

export type Language = 'id' | 'en';
const storageKey = 'orins-language';
export const language: Language = localStorage.getItem(storageKey) === 'en' ? 'en' : 'id';
export const locale = language === 'en' ? 'en-GB' : 'id-ID';

export function changeLanguage(next: Language) {
  if (next === language) return;
  localStorage.setItem(storageKey, next);
  window.location.reload();
}

export const copy = language === 'en' ? english : id.copy;
export const channelLabels = id.channelLabels;
export const statusLabels: typeof id.statusLabels = language === 'id' ? id.statusLabels : {
  new: 'New', approval_pending: 'Awaiting approval', approval_rejected: 'Approval rejected',
  assigned: 'Assigned', processing: 'In progress', waiting_reporter: 'Waiting for reporter',
  waiting_parts: 'Waiting for spare parts', waiting_vendor: 'Waiting for vendor', needs_correction: 'Needs revision',
  rejected_it: 'Rejected by IT', resolved: 'Resolved', closed: 'Closed', cancelled: 'Cancelled', reopened: 'Reopened',
};
export const menuScopeLabels = language === 'id' ? id.menuScopeLabels : { all: 'All sales', online: 'Online', offline: 'Offline' };
export const voidKindLabels = language === 'id' ? id.voidKindLabels : {
  replace: 'Replace transaction', cancel: 'Cancel transaction', stored_menu: 'Remove saved menu item',
};
export const exceptionLabels = language === 'id' ? id.exceptionLabels : {
  no_driver: 'No driver available', rain: 'Rain', other: 'Other',
};
export const unreadNotificationsLabel = (count: number) => language === 'id'
  ? id.unreadNotificationsLabel(count) : `Notifications, ${count} unread`;

const notificationTranslations: Record<string, string> = {
  'Keputusan approval tersedia.': 'An approval decision is available.',
  'Ada pengajuan POS yang dialihkan.': 'A POS request was reassigned.',
  'Pengajuan POS masih menunggu approval.': 'A POS request is still awaiting approval.',
  'Tiket ditutup setelah masa konfirmasi.': 'The ticket closed after the confirmation window.',
  'Approval POS memerlukan tindak lanjut.': 'A POS approval needs follow-up.',
  'Ada pengajuan POS menunggu approval.': 'A POS request is awaiting approval.',
  'Pengajuan tiket diterima.': 'Your ticket was received.',
  'Tiket baru di antrean tim.': 'A new ticket is in the team queue.',
  'Ada tanggapan pada tiket Anda.': 'There is a reply on your ticket.',
  'Ada komentar dari pelapor.': 'The reporter added a comment.',
  'Revisi pengajuan diterima.': 'Your revised request was received.',
  'Pengajuan dikirim ulang dan siap ditangani.': 'The request was resubmitted and is ready for review.',
  'Tiket selesai dikerjakan.': 'The ticket was resolved.',
  'Pengajuan perlu perbaikan.': 'The request needs revision.',
  'Status tiket Anda diperbarui.': 'Your ticket status was updated.',
  'Tiket dibuka lagi dan perlu ditangani.': 'The ticket was reopened and needs attention.',
  'Ada tiket yang perlu ditangani kembali.': 'A ticket needs attention again.',
  'Ada tiket yang ditugaskan kepada Anda.': 'A ticket was assigned to you.',
};

export function notificationText(message: string) {
  if (language === 'id') return message;
  const separator = message.indexOf(' · ');
  const prefix = separator === -1 ? '' : message.slice(0, separator + 3);
  const text = message.slice(prefix.length);
  return prefix + (notificationTranslations[text] ?? text);
}
