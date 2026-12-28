import { z } from 'zod';
import { canApprove, type ClientLink, type Viewer } from './access.js';
import type { Role } from './roles.js';

interface Settled { paidOn: string | null; cancelled: boolean }
export type InvoiceState = 'due' | 'overdue' | 'paid' | 'cancelled';
export const INVOICE_STATE_LABELS: Record<InvoiceState, string> = { due: 'Due', overdue: 'Overdue', paid: 'Paid', cancelled: 'Cancelled' };

export function invoiceState({ paidOn, cancelled, dueOn }: Settled & { dueOn: string }, today: string): InvoiceState {
  if (cancelled) return 'cancelled';
  if (paidOn) return 'paid';
  return dueOn < today ? 'overdue' : 'due';
}

/** Locked by default: a month's final files open only when it has an invoice and none is unpaid. */
export function filesUnlocked(invoices: { paidOn: unknown; cancelled: boolean }[]) {
  const counted = invoices.filter((i) => !i.cancelled);
  return counted.length > 0 && counted.every((i) => i.paidOn !== null);
}

/** While a client is leaving, everything stays shut until every invoice is paid. */
export const onlyDues = (isLeaving: boolean, invoices: { paidOn: unknown }[]) => isLeaving && invoices.some((i) => i.paidOn === null);

/** Amounts are whole paise, so totals never pick up rounding errors. */
export const formatMoney = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

export const canSeeInvoices = (viewer: Viewer, link: ClientLink) => canApprove(viewer, link);
/** Marking an invoice paid, or cancelling it, can release final files. */
export const canSettleInvoices = (role: Role) => role === 'founder';

const fields = z.object({
  number: z.string().trim().min(1).max(40),
  amount: z.number().int().min(1).max(1_000_000_000),
  issuedOn: z.iso.date(),
  dueOn: z.iso.date(),
});
const inOrder = (v: { issuedOn: string; dueOn: string }) => v.dueOn >= v.issuedOn;
const outOfOrder = { path: ['dueOn'], error: 'The due date cannot be before the invoice date' };
export const updateInvoiceSchema = fields.refine(inOrder, outOfOrder);
export const createInvoiceSchema = fields
  .extend({ clientId: z.uuid(), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) })
  .refine(inOrder, outOfOrder);
export const payInvoiceSchema = z.object({ paidOn: z.iso.date() });

export interface InvoiceDto {
  id: string; client: { id: string; name: string }; month: string; number: string; amount: number;
  issuedOn: string; dueOn: string; paidOn: string | null; cancelled: boolean;
}
/** An invoice that the client's payment terms say should have gone out. */
export interface InvoiceReminderDto { client: { id: string; name: string }; month: string; issuedOn: string; dueOn: string }
export type ClientInvoiceDto = Omit<InvoiceDto, 'client' | 'cancelled'>;
