import { describe, expect, it } from 'vitest';
import { canSeeInvoices, canSettleInvoices, createInvoiceSchema, filesUnlocked, formatMoney, invoiceState } from './index.js';

const today = '2027-01-15';
const invoice = (over: object = {}) => ({ dueOn: '2027-01-15', paidOn: null, cancelled: false, ...over });
const paid = invoice({ paidOn: '2027-01-10' });
const input = { clientId: '01a2b914-9ef3-707a-a29a-f8c961ffd5f3', month: '2027-01', number: 'CDS-1', amount: 5_000_000, issuedOn: '2027-01-01', dueOn: '2027-01-15' };

describe('file lock', () => {
  it('stays_locked_without_an_invoice', () => expect(filesUnlocked([])).toBe(false));
  it('stays_locked_while_any_invoice_is_unpaid', () => expect(filesUnlocked([paid, invoice()])).toBe(false));
  it('unlocks_when_every_invoice_is_paid', () => expect(filesUnlocked([paid, paid])).toBe(true));
  it('ignores_a_cancelled_invoice', () => expect(filesUnlocked([paid, invoice({ cancelled: true })])).toBe(true));
  it('stays_locked_when_the_only_invoice_is_cancelled', () => expect(filesUnlocked([invoice({ cancelled: true })])).toBe(false));
});

describe('invoices', () => {
  it('is_not_overdue_on_its_due_day', () => expect(invoiceState(invoice(), today)).toBe('due'));
  it('is_overdue_the_day_after', () => expect(invoiceState(invoice(), '2027-01-16')).toBe('overdue'));
  it('is_never_overdue_once_paid', () => expect(invoiceState(paid, '2027-12-31')).toBe('paid'));
  it('shows_rupees_with_indian_grouping', () => expect(formatMoney(12_345_650)).toBe('₹1,23,456.50'));
  it('refuses_a_due_date_before_the_invoice_date', () => expect(createInvoiceSchema.safeParse({ ...input, dueOn: '2026-12-31' }).success).toBe(false));
  it('refuses_a_zero_amount', () => expect(createInvoiceSchema.safeParse({ ...input, amount: 0 }).success).toBe(false));
  it('lets_the_account_manager_see_invoices', () =>
    expect(canSeeInvoices({ id: 'a', role: 'employee' }, { responsibilities: ['servicing'], headReach: false })).toBe(true));
  it('hides_invoices_from_a_designer', () =>
    expect(canSeeInvoices({ id: 'a', role: 'employee' }, { responsibilities: ['design'], headReach: false })).toBe(false));
  it('lets_only_founders_settle_invoices', () => expect([canSettleInvoices('founder'), canSettleInvoices('head')]).toEqual([true, false]));
});
