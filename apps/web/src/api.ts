import { copy } from './i18n/id.js';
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

export async function api<T>(path: string, method = 'GET', data?: unknown, headers = {}): Promise<T> {
  const form = data instanceof FormData;
  const response = await fetch(`/api/v1${path}`, {
    method, headers: { ...(data !== undefined && !form ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: data === undefined ? undefined : form ? data : JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { message?: string; fields?: { field: string; message: string }[] };
    const detail = error.fields?.map(issue => `${issue.field}: ${issue.message}`).join(', ');
    throw new ApiError(response.status, detail || error.message || copy.permintaanGagal);
  }
  return response.json() as Promise<T>;
}

export function errorMessage(error: unknown) {
  if (error instanceof TypeError && !navigator.onLine) return copy.sedangOfflineSambungkanKembaliUntukMelanjutkan;
  return error instanceof Error ? error.message : copy.terjadiKesalahan;
}

export const jakarta = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
