'use client';
import {
  EMPLOYMENT_TYPE_LABELS, EMPLOYMENT_TYPES, grossOf, LEAVE_STATUS_LABELS, formatMoney,
  type AppraisalDto, type ChecklistItemDto, type EmploymentDto, type LeaveDto, type PayslipRefDto, type SalaryDto,
} from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { queries, useChange, type Change } from '@/lib/api';
import { formatDay, monthLabel, today } from '@/lib/format';
import { Dialog, Empty, ErrorNote, Field } from './ui';

export const longDay = (day: string) => formatDay(day, { day: 'numeric', month: 'short', year: 'numeric' });
export const textOf = (form: FormData, name: string) => String(form.get(name) ?? '');
export const paise = (form: FormData, name: string) => Math.round(Number(textOf(form, name)) * 100);
export const Badge = ({ tone, children }: { tone: string; children: ReactNode }) => <span className="badge" data-status={tone}><i className="dot" />{children}</span>;
const LEAVE_TONE = { pending: 'due', approved: 'done', refused: 'overdue', cancelled: 'todo' };

/** A form that sends one change, shows what went wrong and closes when it worked. */
export function SaveForm({ change: build, submit, onDone, children }: { change: (form: FormData) => Change; submit: string; onDone?: () => void; children: ReactNode }) {
  const change = useChange();
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      const element = e.currentTarget;
      change.mutate(build(new FormData(element)), { onSuccess: () => { element.reset(); onDone?.(); } });
    }}>
      {children}
      <ErrorNote error={change.error} />
      <div><button className="primary" disabled={change.isPending}>{submit}</button></div>
    </form>
  );
}

export function EmploymentFields({ employment, designation = '' }: { employment?: EmploymentDto | null; designation?: string }) {
  const people = useQuery(queries.people);
  const [type, setType] = useState(employment?.type ?? 'full_time');
  return (
    <>
      <div className="grid2">
        <Field label="Employee ID">{(id) => <input id={id} name="employeeCode" required maxLength={20} defaultValue={employment?.employeeCode} />}</Field>
        <Field label="Type">{(id) => <select id={id} name="type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>{EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{EMPLOYMENT_TYPE_LABELS[t]}</option>)}</select>}</Field>
        <Field label="Designation">{(id) => <input id={id} name="designation" maxLength={120} defaultValue={employment?.designation ?? designation} />}</Field>
        <Field label="Reports to">{(id) => <select key={people.data?.length} id={id} name="managerId" defaultValue={employment?.manager?.id ?? ''}><option value="">Nobody</option>{people.data?.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</Field>
        <Field label="Joined on">{(id) => <input id={id} name="joinedOn" type="date" required defaultValue={employment?.joinedOn ?? today()} />}</Field>
        <Field label={type === 'intern' ? 'Internship ends' : 'Contract ends (if any)'}>{(id) => <input id={id} name="endsOn" type="date" required={type === 'intern'} defaultValue={employment?.endsOn ?? ''} />}</Field>
      </div>
      <p className="muted small">Their login stops the day after the end date.</p>
    </>
  );
}
export const employmentOf = (form: FormData) => ({
  employeeCode: textOf(form, 'employeeCode'), type: textOf(form, 'type'), designation: textOf(form, 'designation'),
  managerId: textOf(form, 'managerId') || null, joinedOn: textOf(form, 'joinedOn'), endsOn: textOf(form, 'endsOn') || null,
});

export function Steps({ steps, showPerson }: { steps: ChecklistItemDto[]; showPerson?: boolean }) {
  const change = useChange();
  return (
    <>
      <ul>
        {steps.map((s) => (
          <li key={s.id}>
            <label className={s.doneAt ? 'check done' : 'check'}>
              <input type="checkbox" checked={!!s.doneAt} disabled={change.isPending} onChange={(e) => change.mutate({ path: `hr/checklist/${s.id}`, method: 'PATCH', body: { done: e.target.checked } })} />
              <span className="grow">{s.title}{showPerson && ` for ${s.person.name}`}</span>
              <span className="muted small">{s.doneBy ? `done by ${s.doneBy.name}` : !showPerson && s.assignee?.name}</span>
            </label>
          </li>
        ))}
      </ul>
      <ErrorNote error={change.error} />
    </>
  );
}

export function LeaveTable({ leaves, own, empty = 'No leave requests' }: { leaves: LeaveDto[]; own?: boolean; empty?: string }) {
  const change = useChange();
  const [refusing, setRefusing] = useState<LeaveDto | null>(null);
  if (!leaves.length) return <Empty title={empty} />;
  return (
    <>
      <ErrorNote error={change.error} />
      <table>
        <thead><tr>{!own && <th>Who</th>}<th>Dates</th><th>Type</th><th className="number">Days</th><th>Reason</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
        <tbody>
          {leaves.map((l) => (
            <tr key={l.id}>
              {!own && <td>{l.person.name}</td>}
              <td>{l.from === l.to ? longDay(l.from) : `${longDay(l.from)} to ${longDay(l.to)}`}</td>
              <td>{l.type}</td><td className="number">{l.days}</td><td className="prewrap">{l.reason}</td>
              <td><Badge tone={LEAVE_TONE[l.status]}>{LEAVE_STATUS_LABELS[l.status]}</Badge>{l.note && <div className="muted small prewrap">{l.note}</div>}</td>
              <td><span className="row">
                {l.canDecide && <button className="small" disabled={change.isPending} onClick={() => change.mutate({ path: `hr/leaves/${l.id}/decision`, method: 'POST', body: { approve: true } })}>Approve</button>}
                {l.canDecide && <button className="small" onClick={() => setRefusing(l)}>Refuse</button>}
                {l.canCancel && <button className="small" disabled={change.isPending} onClick={() => change.mutate({ path: `hr/leaves/${l.id}`, method: 'DELETE' })}>Cancel</button>}
              </span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {refusing && (
        <Dialog title={`Refuse ${refusing.person.name}’s leave`} onClose={() => setRefusing(null)}>
          <SaveForm submit="Refuse leave" onDone={() => setRefusing(null)} change={(form) => ({ path: `hr/leaves/${refusing.id}/decision`, method: 'POST', body: { approve: false, note: textOf(form, 'note') } })}>
            <Field label="Reason, sent to them by email">{(id) => <textarea id={id} name="note" maxLength={500} />}</Field>
          </SaveForm>
        </Dialog>
      )}
    </>
  );
}

export function Salaries({ salaries, canApprove }: { salaries: SalaryDto[]; canApprove?: boolean }) {
  const change = useChange();
  if (!salaries.length) return <p className="muted">No salary added.</p>;
  return (
    <>
      <ul className="rows">
        {salaries.map((s) => (
          <li key={s.id} className="wrap">
            <span className="grow"><strong>{formatMoney(grossOf(s))}</strong> a month from {monthLabel(s.from)}<br /><span className="muted small">Basic {formatMoney(s.basic)}, HRA {formatMoney(s.hra)}, allowance {formatMoney(s.allowance)}{s.tds > 0 && `, TDS ${formatMoney(s.tds)}`}{s.approvedBy && `. Approved by ${s.approvedBy.name}`}</span></span>
            {!s.approvedBy && (
              <>
                <Badge tone="due">Needs approval</Badge>
                {canApprove && <button className="small" disabled={change.isPending} onClick={() => change.mutate({ path: `hr/salaries/${s.id}/approval`, method: 'POST' })}>Approve</button>}
                <button className="small" disabled={change.isPending} onClick={() => change.mutate({ path: `hr/salaries/${s.id}`, method: 'DELETE' })}>Remove</button>
              </>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote error={change.error} />
    </>
  );
}

export const Payslips = ({ payslips }: { payslips: PayslipRefDto[] }) =>
  payslips.length ? (
    <ul className="rows">{payslips.map((p) => <li key={p.id}><span className="grow">{monthLabel(p.month)}</span><span>{formatMoney(p.net)}</span><a className="button" href={`/api/v1/hr/payslips/${p.id}/file`} download><Download size={14} aria-hidden />PDF</a></li>)}</ul>
  ) : <p className="muted">No payslips yet.</p>;

export function Appraisal({ appraisal: a, own }: { appraisal: AppraisalDto; own?: boolean }) {
  const [writing, setWriting] = useState(false);
  const state = a.reviewedAt ? 'Finished' : a.selfAt ? 'Waiting for the head' : 'Waiting for self-review';
  const canWrite = own ? a.canWriteSelf : a.canReview;
  return (
    <section className="card">
      <div className="row between wrap"><h2>{own ? a.cycle.name : `${a.person.name}, ${a.cycle.name}`}</h2><Badge tone={a.reviewedAt ? 'done' : 'due'}>{state}</Badge></div>
      <p className="muted small">Due {longDay(a.cycle.dueOn)}{a.reviewer && `, reviewed by ${a.reviewer.name}`}</p>
      {a.selfAt && <details className="group"><summary>Self-review</summary><div className="stack"><p className="prewrap"><strong>Goals</strong><br />{a.goals}</p><p className="prewrap"><strong>Work done</strong><br />{a.selfReview}</p></div></details>}
      {a.reviewedAt && <p className="prewrap"><strong>Rated {a.rating} of 5</strong><br />{a.review}</p>}
      {canWrite && <div><button onClick={() => setWriting(true)}>{own ? (a.selfAt ? 'Edit self-review' : 'Write self-review') : a.reviewedAt ? 'Edit review' : 'Write review'}</button></div>}
      {writing && (
        <Dialog title={own ? `Self-review, ${a.cycle.name}` : `Review for ${a.person.name}`} onClose={() => setWriting(false)}>
          {own ? (
            <SaveForm submit="Send to my head" onDone={() => setWriting(false)} change={(form) => ({ path: `hr/appraisals/${a.id}/self`, method: 'PUT', body: Object.fromEntries(form) })}>
              <Field label="Goals for the next period">{(id) => <textarea id={id} name="goals" required maxLength={5000} defaultValue={a.goals} />}</Field>
              <Field label="What went well, and what did not">{(id) => <textarea id={id} name="selfReview" required maxLength={5000} defaultValue={a.selfReview} />}</Field>
            </SaveForm>
          ) : (
            <SaveForm submit="Save review" onDone={() => setWriting(false)} change={(form) => ({ path: `hr/appraisals/${a.id}/review`, method: 'PUT', body: { review: textOf(form, 'review'), rating: Number(form.get('rating')) } })}>
              <Field label="Review">{(id) => <textarea id={id} name="review" required maxLength={5000} defaultValue={a.review} />}</Field>
              <Rating value={a.rating} />
              <p className="muted small">{a.person.name} can read this once you save it.</p>
            </SaveForm>
          )}
        </Dialog>
      )}
    </section>
  );
}

export const Rating = ({ value }: { value?: number | null }) => (
  <Field label="Rating" hint="5 is the best.">{(id) => <select id={id} name="rating" defaultValue={value ?? 3}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>}</Field>
);
