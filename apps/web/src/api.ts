import { copy, language, locale } from './i18n/index.js';
import type { Role, Slot, Status, TicketKind } from '../../../packages/contracts.js';

export interface Viewer {
  id: string; role: Role; display_name: string; outlet_id: string | null;
  department_id: string | null; department_name: string | null;
  crew_id: string | null; crew_name: string | null; identity_role: 'crew' | 'so' | null;
  pin_change_required: boolean;
}
export interface Identity { id: string; display_name: string; role: 'crew' | 'so' }
export interface Category {
  id: string; name: string; kind: TicketKind; photo_required: boolean;
  form_fields: { key: string; label: string; required: boolean }[];
}
export interface Ticket {
  id: string; number: string; account_id: string; outlet_identity_id: string | null; team_id: string;
  assignee_id: string | null; outlet_id: string | null; title: string; description: string;
  priority: number; status: Status; category_id: string; kind: TicketKind;
  version: number; revision: number; created_at: string; solution: string | null;
  outlet_name: string | null; department_name: string | null; category_name: string; assignee_name: string | null; reporter_name: string;
}
export interface Evidence { id: string; slot: Slot; filename: string; purged_at?: string | null; supplemental?: boolean }
export type TicketDetail = Ticket & { team_name: string; contact: string | null;
  category_fields: { key: string; label: string }[]; form: Record<string, unknown>; attachments: Evidence[] };
export interface Approval { id: string; ticket_id: string; number: string; assigned_to: string | null; outlet_name: string;
  title: string; version: number; created_at: string; reporter_name: string }

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const englishErrors: Record<string, string> = {
  'Email atau kredensial salah': 'Incorrect email or credentials.',
  'Masuk terlebih dahulu': 'Sign in to continue.',
  'Sesi kedaluwarsa atau sudah dicabut': 'Your session ended. Sign in again.',
  'Terlalu banyak percobaan. Coba lagi sebentar.': 'Too many attempts. Try again shortly.',
  'Terlalu banyak percobaan. Coba lagi dalam 15 menit': 'Too many attempts. Try again in 15 minutes.',
  'PIN atau identitas outlet salah': 'Incorrect PIN or outlet identity.',
  'Identitas, PIN SO, atau sasaran tidak berlaku': 'The outlet supervisor identity or PIN could not be verified for this action.',
  'Ganti PIN awal Supervisor Outlet': 'Change the initial outlet supervisor PIN.',
  'PIN saat ini salah': 'Incorrect current PIN.',
  'Kata sandi saat ini salah': 'Incorrect current password.',
  'Pilih PIN baru yang berbeda': 'Choose a different PIN.',
  'Pilih kata sandi baru yang berbeda': 'Choose a different password.',
  'Tiket tidak ditemukan': 'Ticket not found.',
  'Notifikasi tidak ditemukan': 'Notification not found.',
  'Kategori tidak tersedia': 'This category is unavailable.',
  'Alasan wajib diisi': 'A reason is required.',
  'Solusi wajib diisi': 'A resolution is required.',
  'Foto wajib dilampirkan': 'Attach a photo.',
  'Satu bukti transaksi Void wajib': 'Attach one photo as void transaction evidence.',
  'Satu bukti transaksi pengganti wajib': 'Attach one photo as replacement transaction evidence.',
  'Nomor pengganti wajib dan harus berbeda': 'Enter a different replacement transaction number.',
  'Waktu kejadian POS wajib dan tidak boleh di masa depan': 'Enter a POS incident time that is not in the future.',
  'Ukuran bukti melebihi batas': 'The evidence file exceeds the size limit.',
  'Bukti harus berupa PNG, JPEG, atau WebP yang valid': 'Upload a valid PNG, JPEG, or WebP image.',
  'Tindakan tidak berlaku pada status ini': 'This action is unavailable for the current status.',
};
const englishErrorByStatus: Record<number, string> = {
  400: 'Check the values and try again.',
  401: 'Sign in to continue.',
  403: 'You do not have permission for this action.',
  404: 'The requested item was not found.',
  409: 'The request conflicts with the current data. Refresh and try again.',
  410: 'The requested item is no longer available.',
  413: 'The upload exceeds the size limit.',
  429: 'Too many requests. Try again shortly.',
};

export async function api<T>(path: string, method = 'GET', data?: unknown, headers = {}): Promise<T> {
  const form = data instanceof FormData;
  const response = await fetch(`/api/v1${path}`, {
    method, headers: { ...(data !== undefined && !form ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: data === undefined ? undefined : form ? data : JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { message?: string; fields?: { field: string; message: string }[] };
    const detail = error.fields?.map(issue => `${issue.field}: ${issue.message}`).join(', ');
    const message = language === 'en'
      ? englishErrors[error.message ?? ''] ?? detail ?? englishErrorByStatus[response.status] ?? copy.permintaanGagal
      : detail || error.message || copy.permintaanGagal;
    throw new ApiError(response.status, message);
  }
  return response.json() as Promise<T>;
}

export function errorMessage(error: unknown) {
  if (error instanceof TypeError && !navigator.onLine) return copy.sedangOfflineSambungkanKembaliUntukMelanjutkan;
  return error instanceof Error ? error.message : copy.terjadiKesalahan;
}

export const jakarta = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
