'use client';
import { formatMoney, MAX_CONTRACT_MB, type ClientDetailDto, type ClientExitDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Check, DoorOpen, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { queries, useChange } from '@/lib/api';
import { formatDay, monthLabel } from '@/lib/format';
import { Files } from './files';
import { Dialog, ErrorNote, Field } from './ui';

const longDay = (day: string) => formatDay(day, { day: 'numeric', month: 'long', year: 'numeric' });

export function Agreement({ client }: { client: ClientDetailDto }) {
  const me = useQuery(queries.me);
  const [editing, setEditing] = useState(false);
  const isFounder = me.data?.person.role === 'founder';
  return (
    <>
      <div className="grid2">
        <section className="card">
          <h2>Signed contract</h2>
          {client.contracts.length === 0 && <p className="muted">Not uploaded yet. Make sure it says that final files stay locked until invoices are paid.</p>}
          <Files label="Contracts" items={client.contracts.map((c) => ({ ...c, canRemove: isFounder }))} path="contracts" upload={`clients/${client.id}/contracts`} maxFiles={1} maxMb={MAX_CONTRACT_MB} add="Add signed contract" />
        </section>
        <section className="card">
          <div className="row between"><h2>Payment terms</h2><button className="small" onClick={() => setEditing(true)}><Pencil size={14} aria-hidden />Edit</button></div>
          <dl className="facts">
            <dt>Invoice day</dt><dd>{client.billingDay ? `Day ${client.billingDay} of each month` : <span className="muted">Not set</span>}</dd>
            <dt>Time to pay</dt><dd>{client.creditDays === null ? <span className="muted">Not set</span> : client.creditDays === 0 ? 'Same day' : `${client.creditDays} days`}</dd>
          </dl>
          {client.billingDay && <p className="muted small">From that day, Invoices reminds you until this month’s invoice is added.</p>}
        </section>
      </div>
      <Exit client={client} />
      {editing && <TermsDialog client={client} onClose={() => setEditing(false)} />}
    </>
  );
}

function TermsDialog({ client, onClose }: { client: ClientDetailDto; onClose: () => void }) {
  const change = useChange();
  const number = (value: FormDataEntryValue | null) => (value ? Number(value) : null);
  return (
    <Dialog title="Payment terms" onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        change.mutate({ path: `clients/${client.id}`, method: 'PATCH', body: { billingDay: number(form.get('billingDay')), creditDays: number(form.get('creditDays')) } }, { onSuccess: onClose });
      }}>
        <Field label="Day of the month to invoice" hint="From 1 to 28.">{(id) => <input id={id} name="billingDay" type="number" min={1} max={28} defaultValue={client.billingDay ?? ''} />}</Field>
        <Field label="Days they have to pay">{(id) => <input id={id} name="creditDays" type="number" min={0} max={180} defaultValue={client.creditDays ?? ''} />}</Field>
        <ErrorNote error={change.error} />
        <button className="primary" disabled={change.isPending}>Save</button>
      </form>
    </Dialog>
  );
}

function Exit({ client }: { client: ClientDetailDto }) {
  const [starting, setStarting] = useState(false);
  const change = useChange();
  const { exit } = client;
  if (exit?.closedOn) {
    return <section className="card"><h2>Exit closed</h2><p>{client.name} left on {longDay(exit.closedOn)}. All final files are released in their portal.</p>{exit.note && <p className="muted">{exit.note}</p>}</section>;
  }
  if (exit) return <ExitSteps client={client} exit={exit} />;
  return (
    <section className="card">
      <h2>Ending the work</h2>
      <p className="muted">Start this when {client.name} asks to leave. If any invoice is unpaid, their portal shows only what is due until they pay.</p>
      <div><button onClick={() => setStarting(true)}><DoorOpen size={16} aria-hidden />Start exit</button></div>
      {starting && (
        <Dialog title={`Start ${client.name}’s exit`} onClose={() => setStarting(false)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); change.mutate({ path: `clients/${client.id}/exit`, method: 'POST', body: Object.fromEntries(new FormData(e.currentTarget)) }, { onSuccess: () => setStarting(false) }); }}>
            <Field label="Reason or agreed last day">{(id) => <textarea id={id} name="note" rows={3} maxLength={1000} />}</Field>
            <p className="muted small">No new months are set up. You can call this off until a founder closes it.</p>
            <ErrorNote error={change.error} />
            <button className="primary" disabled={change.isPending}>Start exit</button>
          </form>
        </Dialog>
      )}
    </section>
  );
}

function ExitSteps({ client, exit }: { client: ClientDetailDto; exit: ClientExitDto }) {
  const [checks, setChecks] = useState({ loginsHandedOver: false, accessRemoved: false });
  const change = useChange();
  const path = `clients/${client.id}/exit`;
  const isPaid = exit.unpaid === 0;
  const box = (key: keyof typeof checks, text: string) => (
    <label className="row"><input type="checkbox" checked={checks[key]} disabled={!isPaid || !exit.canClose} onChange={(e) => setChecks({ ...checks, [key]: e.target.checked })} />{text}</label>
  );
  return (
    <section className="card">
      <div className="row between wrap"><h2>Exit in progress</h2><span className="muted small">started {longDay(exit.startedOn)}</span></div>
      {exit.note && <p className="prewrap">{exit.note}</p>}
      <p className="row">
        <span className="badge" data-status={isPaid ? 'done' : 'overdue'}><i className="dot" />{isPaid ? 'Everything is paid' : `${formatMoney(exit.amountDue)} unpaid`}</span>
        {!isPaid && <Link className="link" href={`/invoices?client=${client.id}`}>See invoices</Link>}
      </p>
      {!isPaid && <p className="muted">Final files, source files and their calendar stay locked. Do not hand over account logins yet.</p>}
      {exit.notInvoiced.length > 0 && <p className="error">Approved work in {exit.notInvoiced.map(monthLabel).join(', ')} has no invoice. Closing releases it anyway.</p>}
      {box('loginsHandedOver', 'Their account logins are handed over and removed from the password vault')}
      {box('accessRemoved', 'Our access to their social and ad accounts is removed')}
      <p className="muted small">Closing releases every final file{exit.openTasks > 0 && `, removes ${exit.openTasks} open ${exit.openTasks === 1 ? 'task' : 'tasks'}`} and ends the team’s access to this client. Founders keep the records.</p>
      <ErrorNote error={change.error} />
      <div className="row wrap">
        {exit.canClose
          ? <button className="danger" disabled={change.isPending || !isPaid || !checks.loginsHandedOver || !checks.accessRemoved} onClick={() => change.mutate({ path: `${path}/closing`, method: 'POST', body: checks })}><Check size={16} aria-hidden />Close exit</button>
          : <span className="muted small">A founder closes the exit.</span>}
        <button disabled={change.isPending} onClick={() => change.mutate({ path, method: 'DELETE' })}>Call off exit</button>
      </div>
    </section>
  );
}
