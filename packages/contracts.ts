import { z } from 'zod';
import { channels, menuScopes, voidKinds } from './ticket-values.js';
export * from './ticket-values.js';

export const idSchema = z.string().trim().min(1).max(100);
export const uid = z.uuid();
export const categoryFields = z.array(z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().trim().min(1).max(80),
  required: z.boolean().default(false),
})).max(12).refine(fields => new Set(fields.map(field => field.key)).size === fields.length, 'Field ganda');

export const posForm = z.object({
  pic: z.string().trim().min(1).max(100),
  happenedAt: z.iso.datetime({ offset: true }),
  channel: z.enum(channels).optional(),
  voidKind: z.enum(voidKinds).optional(),
  voidNo: z.string().trim().toUpperCase().regex(/^SM[0-9]+$/).max(40).optional(),
  replacementNo: z.string().trim().toUpperCase().regex(/^SM[0-9]+$/).max(40).optional(),
  exception: z.enum(['no_driver', 'rain', 'other']).optional(),
  exceptionDetail: z.string().trim().max(500).optional(),
  menuScope: z.enum(menuScopes).optional(),
});

export const evidenceRefs = z.array(uid).max(8).refine(ids => new Set(ids).size === ids.length, 'Lampiran ganda');
export const ticketInput = z.object({
  categoryId: idSchema,
  outletId: idSchema.optional(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4000),
  contact: z.string().trim().max(150).optional(),
  impact: z.enum(['low', 'medium', 'high']).optional(),
  urgency: z.enum(['low', 'medium', 'high']).optional(),
  pos: posForm.optional(),
  fields: z.record(z.string().max(40), z.string().trim().max(500)).default({}),
  draftId: uid.optional(),
  attachmentIds: evidenceRefs.default([]),
});
export const resubmitInput = ticketInput.omit({ categoryId: true, outletId: true }).extend({
  version: z.number().int().positive(),
});
export const transitionActions = ['start', 'wait_reporter', 'wait_parts', 'wait_vendor', 'continue',
  'resolve', 'confirm', 'unresolved', 'reopen', 'cancel', 'return', 'reject'] as const;
export type Action = typeof transitionActions[number];

export const approvalPolicy = z.object({
  label: z.string().min(1).max(120),
  reminder: z.number().int().positive().max(10080),
  escalation: z.number().int().positive().max(10080),
  substitute: z.number().int().positive().max(10080),
  repeat: z.number().int().positive().max(10080),
  email: z.boolean().default(true),
}).refine(value => value.reminder < value.escalation && value.escalation < value.substitute,
  'Ambang harus berurutan');
export const exampleApprovalPolicy = { label: 'CONTOH', reminder: 30, escalation: 60, substitute: 120, repeat: 120, email: true };

export function priorityFor(impact: 'low' | 'medium' | 'high', urgency: 'low' | 'medium' | 'high'): number {
  const weight = { low: 1, medium: 2, high: 3 };
  const score = weight[impact] * weight[urgency];
  return score === 9 ? 1 : score >= 6 ? 2 : score >= 3 ? 3 : 4;
}
