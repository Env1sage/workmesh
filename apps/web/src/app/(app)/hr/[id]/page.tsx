'use client';
import { canSetRole, EMPLOYMENT_TYPE_LABELS, isHr, MAX_STAFF_DOCUMENT_MB, ROLE_LABELS, type PrivateDetails } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Files } from '@/components/files';
import { Badge, EmploymentFields, employmentOf, longDay, paise, Payslips, Salaries, SaveForm, Steps, textOf } from '@/components/hr';
import { Dialog, ErrorNote, Field, PageHead, Skeleton } from '@/components/ui';
import { queries, useChange } from '@/lib/api';
import { today } from '@/lib/format';

const DETAILS: [keyof PrivateDetails, string][] = [
  ['phone', 'Phone'], ['personalEmail', 'Personal email'], ['address', 'Address'], ['emergencyContact', 'Emergency contact'], ['bankName', 'Bank'], ['accountNumber', 'Account number'],
  ['ifsc', 'IFSC'], ['pan', 'PAN'], ['uan', 'UAN (PF)'], ['esiNumber', 'ESI number'],
];
type Editing = 'job' | 'details' | 'salary' | 'leaving' | null;

export default function StaffPage() {
  const { id } = useParams<{ id: string }>();
  const me = useQuery(queries.me);
  const { data, error } = useQuery(queries.staffRecord(id));
  const [editing, setEditing] = useState<Editing>(null);
  const change = useChange();
  if (!data || !me.data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  const { person, employment, details, checklist } = data;
  const viewer = me.data.person.role;
  if (!isHr(viewer)) return <ErrorNote error={new Error('Only HR and founders can open staff records.')} />;
  const path = `hr/people/${id}`;
  const close = () => setEditing(null);
  const edit = (what: Editing) => <button className="small" onClick={() => setEditing(what)}><Pencil size={14} aria-hidden />Edit</button>;
  const steps = (kind: 'joining' | 'leaving') => checklist.filter((c) => c.kind === kind);
  return (
    <>
      <PageHead title={person.name} above={<nav className="crumbs" aria-label="Breadcrumb"><Link href="/hr">HR</Link><ChevronRight size={14} aria-hidden />Staff</nav>}>
        <span className="muted">{ROLE_LABELS[person.role]}</span>
        <Badge tone={person.active ? 'done' : 'todo'}>{person.active ? 'Active' : 'No access'}</Badge>
      </PageHead>
      {!employment && <p className="banner"><span className="grow">Add the job details to start this record.</span><button className="primary" onClick={() => setEditing('job')}>Add job details</button></p>}
      {employment && (
        <div className="home">
          <div className="stack">
            {employment.lastDay && (
              <section className="card">
                <div className="row between wrap"><h2>Leaving on {longDay(employment.lastDay)}</h2><button className="small" disabled={change.isPending} onClick={() => change.mutate({ path: `${path}/leaving`, method: 'DELETE' })}>Cancel leaving</button></div>
                {data.openTasks > 0 && <p className="error">{data.openTasks} open {data.openTasks === 1 ? 'task needs' : 'tasks need'} a new person.</p>}
                {data.clients.length > 0 && <p>Hand over: {data.clients.join(', ')}</p>}
                {data.assets.some((a) => !a.returnedOn) && <p>Still to return: {data.assets.filter((a) => !a.returnedOn).map((a) => a.name).join(', ')}</p>}
                <Steps steps={steps('leaving')} />
                <p className="muted small">Add leave pay-outs and dues as adjustments in that month’s payroll. Their login stops the day after the last day.</p>
              </section>
            )}
            <section className="card">
              <div className="row between"><h2>Job</h2>{edit('job')}</div>
              <dl className="facts">
                <dt>Employee ID</dt><dd>{employment.employeeCode}</dd>
                <dt>Type</dt><dd>{EMPLOYMENT_TYPE_LABELS[employment.type]}</dd>
                <dt>Designation</dt><dd>{employment.designation || <span className="muted">Not set</span>}</dd>
                <dt>Reports to</dt><dd>{employment.manager?.name ?? <span className="muted">Not set</span>}</dd>
                <dt>Joined on</dt><dd>{longDay(employment.joinedOn)}</dd>
                {employment.endsOn && <><dt>Ends on</dt><dd>{longDay(employment.endsOn)}</dd></>}
              </dl>
              {!employment.lastDay && <div><button onClick={() => setEditing('leaving')}>Set last working day</button></div>}
            </section>
            <section className="card">
              <div className="row between"><h2>Personal details</h2>{edit('details')}</div>
              <p className="muted small">Kept encrypted. Only {person.name}, HR and the founders see these.</p>
              <dl className="facts">{DETAILS.map(([key, label]) => <div key={key} style={{ display: 'contents' }}><dt>{label}</dt><dd className="prewrap">{details?.[key] || <span className="muted">Not added</span>}</dd></div>)}</dl>
            </section>
            {steps('joining').length > 0 && <section className="card"><h2>Joining steps</h2><Steps steps={steps('joining')} /></section>}
            <section className="card">
              <h2>Add a step</h2>
              <SaveForm submit="Add step" change={(form) => ({ path: `${path}/checklist`, method: 'POST', body: { kind: employment.lastDay ? 'leaving' : 'joining', title: textOf(form, 'title'), assigneeId: me.data!.person.id } })}>
                <Field label="What to do">{(field) => <input id={field} name="title" required maxLength={200} />}</Field>
              </SaveForm>
            </section>
          </div>
          <div className="stack">
            <section className="card">
              <div className="row between"><h2>Salary</h2>{canSetRole(viewer, person.role, person.role) && <button className="small" onClick={() => setEditing('salary')}>{data.salaries.length ? 'Change' : 'Add'}</button>}</div>
              <Salaries salaries={data.salaries} canApprove={viewer === 'founder'} />
            </section>
            <section className="card"><h2>Payslips</h2><Payslips payslips={data.payslips} /></section>
            <section className="card">
              <h2>Documents</h2>
              <Files label="Documents" items={data.documents} path="hr/documents" upload={`${path}/documents`} maxFiles={1} maxMb={MAX_STAFF_DOCUMENT_MB} add="Add document" />
            </section>
            <section className="card">
              <h2>Company property</h2>
              <ul className="rows">
                {data.assets.map((a) => (
                  <li key={a.id}><span className="grow">{a.name}<br /><span className="muted small">given {longDay(a.givenOn)}{a.returnedOn && `, returned ${longDay(a.returnedOn)}`}</span></span>
                    <button className="small" disabled={change.isPending} onClick={() => change.mutate({ path: `hr/assets/${a.id}`, method: 'PATCH', body: { done: !a.returnedOn } })}>{a.returnedOn ? 'Undo' : 'Returned'}</button></li>
                ))}
              </ul>
              <SaveForm submit="Add item" change={(form) => ({ path: `${path}/assets`, method: 'POST', body: { name: textOf(form, 'name') } })}>
                <Field label="Laptop, phone, card or key">{(field) => <input id={field} name="name" required maxLength={200} />}</Field>
              </SaveForm>
            </section>
          </div>
        </div>
      )}
      <ErrorNote error={change.error} />
      {editing === 'job' && <Dialog title="Job details" onClose={close}><SaveForm submit="Save" onDone={close} change={(form) => ({ path: `${path}/employment`, method: 'PUT', body: employmentOf(form) })}><EmploymentFields employment={employment} /></SaveForm></Dialog>}
      {editing === 'details' && (
        <Dialog title="Personal details" onClose={close}>
          <SaveForm submit="Save" onDone={close} change={(form) => ({ path: `${path}/details`, method: 'PUT', body: Object.fromEntries(form) })}>
            <div className="grid2">{DETAILS.map(([key, label]) => <Field key={key} label={label}>{(field) => <input id={field} name={key} autoComplete="off" defaultValue={details?.[key]} />}</Field>)}</div>
          </SaveForm>
        </Dialog>
      )}
      {editing === 'leaving' && (
        <Dialog title={`${person.name}’s last working day`} onClose={close}>
          <SaveForm submit="Start leaving steps" onDone={close} change={(form) => ({ path: `${path}/leaving`, method: 'POST', body: { lastDay: textOf(form, 'lastDay') } })}>
            <Field label="Last day">{(field) => <input id={field} name="lastDay" type="date" required defaultValue={today()} />}</Field>
          </SaveForm>
        </Dialog>
      )}
      {editing === 'salary' && (
        <Dialog title="Monthly salary" onClose={close}>
          <SaveForm submit={viewer === 'founder' ? 'Save salary' : 'Send to a founder for approval'} onDone={close} change={(form) => ({ path: `${path}/salaries`, method: 'POST', body: {
            from: textOf(form, 'from'), basic: paise(form, 'basic'), hra: paise(form, 'hra'), allowance: paise(form, 'allowance'), tds: paise(form, 'tds'),
            pf: form.has('pf'), esi: form.has('esi'), professionalTax: form.has('professionalTax'),
          } })}>
            <Field label="From month">{(field) => <input id={field} name="from" type="month" required pattern="\d{4}-\d{2}" placeholder="2027-01" defaultValue={today().slice(0, 7)} />}</Field>
            <div className="grid2">
              {([['basic', 'Basic (₹)'], ['hra', 'House rent allowance (₹)'], ['allowance', 'Special allowance (₹)'], ['tds', 'Income tax to deduct (₹)']] as const).map(([name, label]) => (
                <Field key={name} label={label}>{(field) => <input id={field} name={name} type="number" min={0} step="0.01" required defaultValue={(data.salaries[0]?.[name] ?? 0) / 100} />}</Field>
              ))}
            </div>
            {([['pf', 'Deduct PF'], ['esi', 'Deduct ESI, if their pay is under the limit'], ['professionalTax', 'Deduct professional tax']] as const).map(([name, label]) => (
              <label key={name} className="row"><input type="checkbox" name={name} defaultChecked={data.salaries[0]?.[name] ?? false} />{label}</label>
            ))}
          </SaveForm>
        </Dialog>
      )}
    </>
  );
}
