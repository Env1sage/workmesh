'use client';
import { canSettleInvoices, formatMoney, invoiceState, type InvoiceDto, type InvoiceReminderDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Dialog, Empty, ErrorNote, Field, InvoiceBadge, PageHead, Skeleton } from '@/components/ui';
import { queries, useChange } from '@/lib/api';
import { formatDay, monthLabel, today } from '@/lib/format';

const shortDay = (day: string) => formatDay(day, { day: 'numeric', month: 'short', year: 'numeric' });

export default function InvoicesPage() {
  const router = useRouter();
  const clientId = useSearchParams().get('client') ?? '';
  const me = useQuery(queries.me);
  const clients = useQuery(queries.clients);
  const { data, error } = useQuery(queries.invoices);
  const [openId, setOpenId] = useState<string | null>(null);
  const toRaise = useQuery({ ...queries.toRaise, enabled: !!me.data?.can.seeInvoices });
  const [adding, setAdding] = useState<Partial<InvoiceReminderDto> | null>(null);
  const reminders = toRaise.data?.filter((r) => !clientId || r.client.id === clientId) ?? [];
  const settles = !!me.data && canSettleInvoices(me.data.person.role);
  const shown = data?.filter((i) => !clientId || i.client.id === clientId) ?? [];
  const unpaid = shown.filter((i) => !i.paidOn && !i.cancelled);
  const open = data?.find((i) => i.id === openId);
  return (
    <>
      <PageHead title="Invoices">
        {me.data?.can.seeInvoices && <button className="primary" onClick={() => setAdding({})}><Plus size={16} aria-hidden />Add invoice</button>}
      </PageHead>
      <div className="toolbar">
        <select aria-label="Client" value={clientId} onChange={(e) => router.replace(e.target.value ? `/invoices?client=${e.target.value}` : '/invoices')}>
          <option value="">All clients</option>
          {clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {data && <span className="muted">{unpaid.length ? `${formatMoney(unpaid.reduce((sum, i) => sum + i.amount, 0))} unpaid` : 'Nothing unpaid'}</span>}
      </div>
      <ErrorNote error={error ?? toRaise.error} />
      {reminders.length > 0 && (
        <section className="card">
          <h2>To invoice this month</h2>
          <div className="rows">
            {reminders.map((r) => <button key={r.client.id} onClick={() => setAdding(r)}><span className="grow">{r.client.name}</span><span className="muted small">since {shortDay(r.issuedOn)}</span><Plus size={16} aria-hidden /></button>)}
          </div>
        </section>
      )}
      {!data && !error && <Skeleton />}
      {data && shown.length === 0 && <Empty title="No invoices yet">A month’s final files stay locked for the client until its invoice is added and paid.</Empty>}
      {shown.length > 0 && (
        <table>
          <thead><tr><th>Invoice</th><th>Client</th><th>For</th><th className="number">Amount</th><th>Due</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.id}>
                <td><button className="link" onClick={() => setOpenId(i.id)}>{i.number}</button></td>
                <td>{i.client.name}</td>
                <td>{monthLabel(i.month)}</td>
                <td className="number">{formatMoney(i.amount)}</td>
                <td>{shortDay(i.dueOn)}</td>
                <td><InvoiceBadge invoice={i} />{i.paidOn && <div className="muted small">on {shortDay(i.paidOn)}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adding && <AddDialog clientId={adding.client?.id ?? clientId} start={adding} onClose={() => setAdding(null)} />}
      {open && <InvoiceDialog key={`${open.id}${open.paidOn}${open.cancelled}`} invoice={open} settles={settles} onClose={() => setOpenId(null)} />}
    </>
  );
}

const invoiceBody = (form: FormData) => ({
  ...Object.fromEntries(form),
  amount: Math.round(Number(form.get('amount')) * 100),
});

function InvoiceFields({ invoice }: { invoice?: Partial<InvoiceDto> }) {
  return (
    <>
      <div className="grid2">
        <Field label="Invoice number">{(id) => <input id={id} name="number" required maxLength={40} defaultValue={invoice?.number} />}</Field>
        <Field label="Amount in ₹, including GST">{(id) => <input id={id} name="amount" type="number" inputMode="decimal" required min={0.01} max={10_000_000} step={0.01} defaultValue={invoice?.amount && invoice.amount / 100} />}</Field>
      </div>
      <div className="grid2">
        <Field label="Invoice date">{(id) => <input id={id} name="issuedOn" type="date" required defaultValue={invoice?.issuedOn ?? today()} />}</Field>
        <Field label="Due date">{(id) => <input id={id} name="dueOn" type="date" required defaultValue={invoice?.dueOn} />}</Field>
      </div>
    </>
  );
}

function AddDialog({ clientId, start, onClose }: { clientId: string; start: Partial<InvoiceReminderDto>; onClose: () => void }) {
  const clients = useQuery(queries.clients);
  const change = useChange();
  return (
    <Dialog title="Add invoice" onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        change.mutate({ path: 'invoices', method: 'POST', body: invoiceBody(new FormData(e.currentTarget)) }, { onSuccess: onClose });
      }}>
        <div className="grid2">
          <Field label="Client">
            {(id) => (
              <select id={id} name="clientId" required defaultValue={clientId}>
                <option value="" disabled>Choose a client</option>
                {clients.data?.filter((c) => c.can.manage).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </Field>
          <Field label="For the month">{(id) => <input id={id} name="month" type="month" required pattern="\d{4}-\d{2}" placeholder="2027-02" defaultValue={today().slice(0, 7)} />}</Field>
        </div>
        <InvoiceFields invoice={start} />
        <p className="muted small">The client’s contacts get an email about it.</p>
        <p className="muted small">The client sees this in their portal. That month’s final files unlock once all its invoices are marked paid.</p>
        <ErrorNote error={change.error} />
        <button className="primary" disabled={change.isPending}>Add invoice</button>
      </form>
    </Dialog>
  );
}

function InvoiceDialog({ invoice, settles, onClose }: { invoice: InvoiceDto; settles: boolean; onClose: () => void }) {
  const change = useChange();
  const [confirming, setConfirming] = useState(false);
  const path = `invoices/${invoice.id}`;
  const month = monthLabel(invoice.month);
  const state = invoiceState(invoice, today());
  return (
    <Dialog title={`Invoice ${invoice.number}`} onClose={onClose}>
      <p className="row wrap"><InvoiceBadge invoice={invoice} /><span>{invoice.client.name}, {month}</span><strong>{formatMoney(invoice.amount)}</strong></p>
      <ErrorNote error={change.error} />

      {(state === 'due' || state === 'overdue') && (
        <>
          {settles ? (
            <form className="stack" onSubmit={(e) => {
              e.preventDefault();
              change.mutate({ path: `${path}/payment`, method: 'PUT', body: Object.fromEntries(new FormData(e.currentTarget)) }, { onSuccess: onClose });
            }}>
              <Field label="Paid on">{(id) => <input id={id} name="paidOn" type="date" required max={today()} defaultValue={today()} />}</Field>
              <p className="muted small">If nothing else is unpaid for {month}, {invoice.client.name} can download that month’s approved designs.</p>
              <button className="primary" disabled={change.isPending}>Mark as paid</button>
            </form>
          ) : <p className="muted small">A founder marks this paid once the money arrives.</p>}
          <details>
            <summary>Correct this invoice</summary>
            <form className="stack pad" onSubmit={(e) => {
              e.preventDefault();
              change.mutate({ path, method: 'PATCH', body: invoiceBody(new FormData(e.currentTarget)) }, { onSuccess: onClose });
            }}>
              <InvoiceFields invoice={invoice} />
              <button disabled={change.isPending}>Save</button>
            </form>
          </details>
        </>
      )}

      {settles && state !== 'cancelled' && (confirming ? (
        <div className="stack">
          <p>{state === 'paid' ? `Undo this payment? ${month}’s final files lock again.` : `Cancel this invoice? This cannot be undone. The client stops seeing it, and it no longer holds back ${month}’s files.`}</p>
          <div className="row">
            <button className="danger" disabled={change.isPending} onClick={() => change.mutate(state === 'paid' ? { path: `${path}/payment`, method: 'DELETE' } : { path: `${path}/cancellation`, method: 'POST' }, { onSuccess: onClose })}>
              {state === 'paid' ? 'Undo payment' : 'Cancel invoice'}
            </button>
            <button onClick={() => setConfirming(false)}>Keep it</button>
          </div>
        </div>
      ) : <div><button className="ghost" onClick={() => setConfirming(true)}>{state === 'paid' ? 'Undo payment' : 'Cancel invoice'}</button></div>)}
    </Dialog>
  );
}
