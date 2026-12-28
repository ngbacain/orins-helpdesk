import { describe, expect, it } from 'vitest';
import { approvalPolicy, exampleApprovalPolicy, ticketInput } from '../../packages/contracts.js';
import { imageType } from '../../apps/api/storage.js';
import { needsApproval, nextStatus, validateTicket } from '../../apps/api/ticket-domain.js';
import { png } from '../support/fixture.js';

const input = ticketInput.parse({ categoryId: 'pos-void', title: 'CONTOH transaksi', description: 'CONTOH detail',
  pos: { pic: 'CONTOH Crew', happenedAt: '2026-01-10T08:00:00+07:00', channel: 'takeaway', voidKind: 'replace',
    voidNo: 'sm123', replacementNo: 'sm456' } });
const now = new Date('2026-01-10T09:00:00+07:00');

describe('aturan alur POS', () => {
  it('mewajibkan approval sesuai kanal dan jenis menu', () => {
    for (const channel of ['takeaway', 'delivery']) expect(needsApproval('void', channel)).toBe(true);
    for (const channel of ['gofood', 'grabfood', 'shopeefood']) expect(needsApproval('void', channel)).toBe(false);
    expect(needsApproval('menu_open')).toBe(true);
    expect(needsApproval('menu_close')).toBe(true);
    expect(needsApproval('incident')).toBe(false);
  });
  it('menolak nomor pengganti sama, bukti hilang, dan waktu masa depan', () => {
    expect(() => validateTicket('void', input, ['void', 'replacement'], true, now)).not.toThrow();
    expect(() => validateTicket('void', input, ['void'], true, now)).toThrow('bukti transaksi pengganti');
    expect(() => validateTicket('void', { ...input, pos: { ...input.pos!, replacementNo: 'SM123' } },
      ['void', 'replacement'], true, now)).toThrow('harus berbeda');
    expect(() => validateTicket('void', input, ['void', 'replacement'], true, new Date('2026-01-01'))).toThrow('masa depan');
  });
  it('mewajibkan bukti dan alasan khusus untuk GoFood/GrabFood', () => {
    for (const channel of ['gofood', 'grabfood'] as const) {
      const exceptional = { ...input, pos: { ...input.pos!, channel, exception: 'other' as const } };
      expect(() => validateTicket('void', exceptional, ['void', 'replacement'], true, now)).toThrow('Lainnya');
      expect(() => validateTicket('void', { ...exceptional, pos: { ...exceptional.pos, exceptionDetail: 'CONTOH' } },
        ['void', 'replacement'], true, now)).not.toThrow();
      expect(() => validateTicket('void', { ...exceptional, pos: { ...exceptional.pos, exception: 'no_driver' } },
        ['replacement'], true, now)).toThrow('bukti transaksi Void');
    }
  });
  it('memisahkan koreksi Selesai dari reopen dan menolak transisi final', () => {
    expect(nextStatus('resolved', 'unresolved', 'incident', 'CONTOH belum beres')).toBe('processing');
    expect(() => nextStatus('resolved', 'unresolved', 'incident')).toThrow('Alasan wajib');
    expect(() => nextStatus('resolved', 'reopen', 'incident', 'CONTOH')).toThrow('tidak berlaku');
    expect(nextStatus('closed', 'reopen', 'incident', 'CONTOH terulang')).toBe('reopened');
    expect(() => nextStatus('rejected_it', 'start', 'void')).toThrow('tidak berlaku');
    expect(() => nextStatus('processing', 'resolve', 'void')).toThrow('Solusi wajib');
    expect(nextStatus('approval_pending', 'cancel', 'void', 'CONTOH batal')).toBe('cancelled');
  });
  it('memvalidasi tipe bukti dan urutan ambang eskalasi', () => {
    expect(imageType(png)).toBe('image/png');
    expect(() => imageType(Buffer.from('<svg/>'))).toThrow();
    expect(approvalPolicy.safeParse(exampleApprovalPolicy).success).toBe(true);
    expect(approvalPolicy.safeParse({ ...exampleApprovalPolicy, substitute: 15 }).success).toBe(false);
  });
});
