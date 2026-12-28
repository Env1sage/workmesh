'use client';
import { EMPLOYMENT_TYPE_LABELS, isHr, ROLE_LABELS, ROLES, canSetRole, addMonths } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attendance } from '@/components/hr-attendance';
import { Hiring } from '@/components/hr-hiring';
import { Payroll } from '@/components/hr-payroll';
import { HrSettingsForm, Policies } from '@/components/hr-settings';
import { Appraisal, Badge, EmploymentFields, employmentOf, LeaveTable, SaveForm, textOf } from '@/components/hr';
import { Dialog, Empty, ErrorNote, Field, PageHead, Skeleton, showTab } from '@/components/ui';
import { queries } from '@/lib/api';
import { monthLabel, today } from '@/lib/format';

const TABS = { staff: 'Staff', attendance: 'Attendance', leave: 'Leave', payroll: 'Payroll', hiring: 'Hiring', appraisals: 'Appraisals', policies: 'Policies', settings: 'Settings' };
type Tab = keyof typeof TABS;
const HEAD_TABS: Tab[] = ['attendance', 'leave', 'hiring', 'appraisals'];

export default function HrPage() {
  const router = useRouter();
  const params = useSearchParams();
  const me = useQuery(queries.me);
  const [month, setMonth] = useState(today().slice(0, 7));
  if (!me.data) return <Skeleton />;
  const { role } = me.data.person;
  if (!isHr(role) && role !== 'head') return <ErrorNote error={new Error('Only HR, founders and department heads can open this.')} />;
  const tabs = isHr(role) ? (Object.keys(TABS) as Tab[]) : HEAD_TABS;
  const tab = tabs.find((t) => t === params.get('tab')) ?? tabs[0]!;
  return (
    <>
      <PageHead title="HR" />
      <div className="subnav" role="group" aria-label="Section">
        {tabs.map((t) => <button key={t} ref={t === tab ? showTab : undefined} aria-pressed={t === tab} onClick={() => router.replace(`/hr?tab=${t}`, { scroll: false })}>{TABS[t]}</button>)}
      </div>
      {(tab === 'attendance' || tab === 'payroll') && (
        <div className="toolbar">
          <button className="icon" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={18} /></button>
          <h2>{monthLabel(month)}</h2>
          <button className="icon" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={18} /></button>
        </div>
      )}
      {tab === 'staff' && <Staff />}
      {tab === 'attendance' && <Attendance month={month} />}
      {tab === 'leave' && <Leave />}
      {tab === 'payroll' && <Payroll key={month} month={month} />}
      {tab === 'hiring' && <Hiring canManage={isHr(role)} />}
      {tab === 'appraisals' && <Appraisals canManage={isHr(role)} />}
      {tab === 'policies' && <Policies />}
      {tab === 'settings' && <HrSettingsForm />}
    </>
  );
}

function Staff() {
  const { data, error } = useQuery(queries.staff);
  const me = useQuery(queries.me);
  const teams = useQuery(queries.teams);
  const [adding, setAdding] = useState(false);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  const active = data.filter((p) => p.active);
  return (
    <>
      <div className="stats">
        <div><strong>{active.length}</strong>working here</div>
        <div><strong>{active.filter((p) => !p.employment).length}</strong>without a staff record</div>
        <div><strong>{active.filter((p) => p.employment?.lastDay).length}</strong>leaving</div>
        <div><strong>{data.reduce((sum, p) => sum + p.stepsLeft, 0)}</strong>steps to finish</div>
      </div>
      <div><button className="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden />Add new joiner</button></div>
      <table>
        <thead><tr><th>Name</th><th>Employee ID</th><th>Designation</th><th>Teams</th><th>Type</th><th>Status</th></tr></thead>
        <tbody>
          {data.map((p) => (
            <tr key={p.id}>
              <td><Link className="link" href={`/hr/${p.id}`}><strong>{p.name}</strong></Link></td>
              <td>{p.employment?.employeeCode ?? <span className="muted">No record</span>}</td>
              <td>{p.employment?.designation || <span className="muted">{ROLE_LABELS[p.role]}</span>}</td>
              <td>{p.teams.join(', ')}</td>
              <td>{p.employment && EMPLOYMENT_TYPE_LABELS[p.employment.type]}</td>
              <td>{!p.active ? <Badge tone="todo">No access</Badge> : p.employment?.lastDay ? <Badge tone="due">Leaving</Badge> : p.stepsLeft ? <Badge tone="in_progress">{p.stepsLeft} steps left</Badge> : <Badge tone="done">Active</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {adding && me.data && (
        <Dialog title="Add new joiner" onClose={() => setAdding(false)}>
          <SaveForm submit="Add and start joining steps" onDone={() => setAdding(false)} change={(form) => ({ path: 'hr/joiners', method: 'POST', body: {
            ...employmentOf(form), name: textOf(form, 'name'), email: textOf(form, 'email') || null, role: textOf(form, 'role'), teamId: textOf(form, 'teamId') || null,
          } })}>
            <div className="grid2">
              <Field label="Full name">{(id) => <input id={id} name="name" required maxLength={120} />}</Field>
              <Field label="Work email, to sign in">{(id) => <input id={id} name="email" type="email" />}</Field>
              <Field label="Role in WorkMesh">{(id) => <select id={id} name="role" defaultValue="employee">{ROLES.filter((r) => r !== 'client' && canSetRole(me.data!.person.role, null, r)).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select>}</Field>
              <Field label="Team">{(id) => <select id={id} name="teamId"><option value="">No team yet</option>{teams.data?.filter((t) => !t.isFounders).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}</Field>
            </div>
            <EmploymentFields />
          </SaveForm>
        </Dialog>
      )}
    </>
  );
}

function Leave() {
  const { data, error } = useQuery(queries.leaves);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  const waiting = data.filter((l) => l.status === 'pending');
  return (
    <>
      {waiting.length > 0 && <><h2>Waiting for an answer</h2><LeaveTable leaves={waiting} /></>}
      <h2>Answered</h2>
      <LeaveTable leaves={data.filter((l) => l.status !== 'pending')} empty="No answered requests yet" />
    </>
  );
}

function Appraisals({ canManage }: { canManage: boolean }) {
  const { data, error } = useQuery(queries.appraisals);
  const [starting, setStarting] = useState(false);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  return (
    <>
      {canManage && <div><button className="primary" onClick={() => setStarting(true)}><Plus size={16} aria-hidden />Start appraisals</button></div>}
      {data.length === 0 && <Empty title="No appraisals yet">Everyone writes a self-review first, then their head reviews and rates it.</Empty>}
      {data.map((a) => <Appraisal key={a.id} appraisal={a} />)}
      {starting && (
        <Dialog title="Start appraisals" onClose={() => setStarting(false)}>
          <SaveForm submit="Start for all full-time staff" onDone={() => setStarting(false)} change={(form) => ({ path: 'hr/appraisals', method: 'POST', body: Object.fromEntries(form) })}>
            <Field label="Name">{(id) => <input id={id} name="name" required maxLength={120} placeholder="April to September 2027" />}</Field>
            <Field label="Finish by">{(id) => <input id={id} name="dueOn" type="date" required min={today()} />}</Field>
          </SaveForm>
        </Dialog>
      )}
    </>
  );
}
