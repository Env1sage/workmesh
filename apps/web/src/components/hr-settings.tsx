'use client';
import type { HrSettings } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { queries, useChange } from '@/lib/api';
import { formatDay } from '@/lib/format';
import { Badge, longDay, SaveForm, textOf } from './hr';
import { Dialog, Empty, ErrorNote, Field, Skeleton } from './ui';

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const weekdayName = (day: number) => formatDay(`2023-01-0${day + 1}`, { weekday: 'long' });
const EMPTY_SLAB = { from: 0, amount: 0, february: 0 };

export function HrSettingsForm() {
  const { data, error } = useQuery(queries.hrSettings);
  const change = useChange();
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  return (
    <>
      <Rules key={JSON.stringify([data.daysOff, data.leaveTypes, data.rates])} settings={data} />
      <section className="card">
        <h2>Holidays</h2>
        <ul className="rows">{data.holidays.map((h) => <li key={h.day}><span className="grow">{h.name}</span><span className="muted">{longDay(h.day)}</span><button className="icon" aria-label={`Remove ${h.name}`} disabled={change.isPending} onClick={() => change.mutate({ path: `hr/holidays/${h.day}`, method: 'DELETE' })}><X size={16} /></button></li>)}</ul>
        <SaveForm submit="Add holiday" change={(form) => ({ path: 'hr/holidays', method: 'POST', body: Object.fromEntries(form) })}>
          <div className="grid2">
            <Field label="Date">{(id) => <input id={id} name="day" type="date" required />}</Field>
            <Field label="Holiday">{(id) => <input id={id} name="name" required maxLength={120} />}</Field>
          </div>
        </SaveForm>
      </section>
    </>
  );
}

function Rules({ settings }: { settings: HrSettings }) {
  const [daysOff, setDaysOff] = useState(settings.daysOff);
  const [types, setTypes] = useState(settings.leaveTypes);
  const [slabs, setSlabs] = useState(settings.rates?.professionalTax ?? []);
  const { rates } = settings;
  const rupees = (form: FormData, name: string) => Math.round(Number(textOf(form, name)) * 100);
  const number = (name: string, label: string, value: number | undefined) => <Field label={label}>{(id) => <input id={id} name={name} type="number" min={0} step="any" defaultValue={value ?? ''} />}</Field>;
  const NAMES = ['pfEmployee', 'pfEmployer', 'pfLimit', 'esiEmployee', 'esiEmployer', 'esiLimit'];
  return (
    <SaveForm submit="Save settings" change={(form) => ({ path: 'hr/settings', method: 'PUT', body: {
      daysOff, leaveTypes: types,
      rates: NAMES.every((name) => textOf(form, name) !== '') ? {
        pf: { employee: Number(form.get('pfEmployee')), employer: Number(form.get('pfEmployer')), wageLimit: rupees(form, 'pfLimit') },
        esi: { employee: Number(form.get('esiEmployee')), employer: Number(form.get('esiEmployer')), grossLimit: rupees(form, 'esiLimit') },
        professionalTax: slabs,
      } : null,
    } })}>
      <section className="card">
        <h2>Weekly days off</h2>
        <div className="picker">{WEEK.map((d) => <label key={d} className={daysOff.includes(d) ? 'chip on' : 'chip'}><input type="checkbox" checked={daysOff.includes(d)} onChange={(e) => setDaysOff(e.target.checked ? [...daysOff, d] : daysOff.filter((x) => x !== d))} />{weekdayName(d)}</label>)}</div>
      </section>
      <section className="card">
        <h2>Leave types</h2>
        <p className="muted small">Paid days each person gets in a calendar year. Unpaid leave is always there.</p>
        {types.map((t, i) => (
          <div key={i} className="row">
            <input aria-label="Leave type" required maxLength={40} placeholder="Casual" value={t.name} onChange={(e) => setTypes(types.with(i, { ...t, name: e.target.value }))} />
            <input aria-label="Days a year" type="number" min={0} max={365} step={0.5} value={t.days} onChange={(e) => setTypes(types.with(i, { ...t, days: Number(e.target.value) }))} />
            <span>days</span>
            <button type="button" className="icon" aria-label={`Remove ${t.name}`} onClick={() => setTypes(types.toSpliced(i, 1))}><X size={16} /></button>
          </div>
        ))}
        <div><button type="button" onClick={() => setTypes([...types, { name: '', days: 0 }])}><Plus size={14} aria-hidden />Add leave type</button></div>
      </section>
      <section className="card">
        <h2>Payroll rates</h2>
        <p className="muted small">Get these from your accountant. Payroll starts once all six are filled in.</p>
        <div className="grid3">
          {number('pfEmployee', 'PF from employee (%)', rates?.pf.employee)}{number('pfEmployer', 'PF from employer (%)', rates?.pf.employer)}{number('pfLimit', 'PF counts basic pay up to (₹)', rates && rates.pf.wageLimit / 100 || undefined)}
          {number('esiEmployee', 'ESI from employee (%)', rates?.esi.employee)}{number('esiEmployer', 'ESI from employer (%)', rates?.esi.employer)}{number('esiLimit', 'ESI applies up to gross pay of (₹)', rates && rates.esi.grossLimit / 100 || undefined)}
        </div>
        <h3>Professional tax</h3>
        {slabs.map((s, i) => (
          <div key={i} className="grid3">
            {([['from', 'Gross pay from (₹)'], ['amount', 'Tax a month (₹)'], ['february', 'Tax in February (₹)']] as const).map(([key, label]) => (
              <Field key={key} label={label}>{(id) => <input id={id} type="number" min={0} value={s[key] / 100} onChange={(e) => setSlabs(slabs.with(i, { ...s, [key]: Math.round(Number(e.target.value) * 100) }))} />}</Field>
            ))}
          </div>
        ))}
        <div className="row">
          <button type="button" onClick={() => setSlabs([...slabs, EMPTY_SLAB])}><Plus size={14} aria-hidden />Add slab</button>
          {slabs.length > 0 && <button type="button" onClick={() => setSlabs(slabs.slice(0, -1))}>Remove last slab</button>}
        </div>
      </section>
    </SaveForm>
  );
}

export function Policies() {
  const { data, error } = useQuery(queries.policies);
  const change = useChange();
  const [adding, setAdding] = useState(false);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  return (
    <>
      <div><button className="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden />Publish a policy</button></div>
      <ErrorNote error={change.error} />
      {data.length === 0 && <Empty title="No policies yet">Publish one and everyone with a staff record is asked to sign it.</Empty>}
      {data.map((p) => (
        <section key={p.id} className="card">
          <div className="row between wrap"><h2>{p.title}</h2><button className="small" disabled={change.isPending} onClick={() => change.mutate({ path: `hr/policies/${p.id}`, method: 'DELETE' })}>Withdraw</button></div>
          <div className="row wrap"><Badge tone="done">{p.signedBy.length} signed</Badge>{p.waitingFor.length > 0 && <Badge tone="due">{p.waitingFor.length} to sign</Badge>}</div>
          {p.waitingFor.length > 0 && <p className="muted">Waiting for {p.waitingFor.map((x) => x.name).join(', ')}</p>}
          <details className="group"><summary>Read it</summary><p className="prewrap">{p.body}</p></details>
        </section>
      ))}
      {adding && (
        <Dialog title="Publish a policy" onClose={() => setAdding(false)}>
          <SaveForm submit="Publish" onDone={() => setAdding(false)} change={(form) => ({ path: 'hr/policies', method: 'POST', body: Object.fromEntries(form) })}>
            <Field label="Title">{(id) => <input id={id} name="title" required maxLength={200} />}</Field>
            <Field label="Text" hint="The words cannot change after this, so a signature always covers what was read. To change it, withdraw it and publish again.">{(id) => <textarea id={id} name="body" className="tall" required maxLength={50000} />}</Field>
          </SaveForm>
        </Dialog>
      )}
    </>
  );
}
