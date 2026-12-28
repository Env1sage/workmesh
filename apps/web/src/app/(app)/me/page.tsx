'use client';
import { DAY_MARK_LABELS, EMPLOYMENT_TYPE_LABELS, MAX_STAFF_DOCUMENT_MB, UNPAID_LEAVE, type PolicyDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Files } from '@/components/files';
import { Appraisal, Badge, LeaveTable, longDay, Payslips, Salaries, SaveForm, Steps, textOf } from '@/components/hr';
import { Dialog, ErrorNote, Field, PageHead, Skeleton } from '@/components/ui';
import { queries, useChange } from '@/lib/api';
import { today } from '@/lib/format';

const CHOICES = [['present', 'In office'], ['wfh', 'From home'], ['half_day', 'Half day']] as const;

export default function MePage() {
  const { data, error } = useQuery(queries.myHr);
  const reviews = useQuery(queries.appraisals);
  const change = useChange();
  const [asking, setAsking] = useState(false);
  const [reading, setReading] = useState<PolicyDto | null>(null);
  if (!data) return <><PageHead title="Leave and pay" />{error ? <ErrorNote error={error} /> : <Skeleton />}</>;
  const { record, today: mark, canMark, balances, leaves, steps, policies, appraisals } = data;
  const { employment } = record;
  const toReview = reviews.data?.filter((a) => a.canReview && !a.reviewedAt) ?? [];
  const hasLeave = employment && employment.type !== 'freelancer';
  return (
    <>
      <PageHead title="Leave and pay">{hasLeave && <button className="primary" onClick={() => setAsking(true)}><Plus size={16} aria-hidden />Ask for leave</button>}</PageHead>
      {!employment && <p className="banner">HR has not added your staff record yet. Attendance, leave and payslips appear here once they do.</p>}
      <div className="home">
        <div className="stack">
          {hasLeave && (
            <section className="card">
              <div className="row between wrap">
                <h2>Today</h2>
                {canMark ? (
                  <div className="tabs" role="group" aria-label="Mark today">
                    {CHOICES.map(([status, label]) => <button key={status} aria-pressed={mark === status} disabled={change.isPending} onClick={() => change.mutate({ path: 'hr/attendance', method: 'PUT', body: { personId: record.person.id, day: today(), status } })}>{label}</button>)}
                  </div>
                ) : <span className="muted">{mark && DAY_MARK_LABELS[mark]}</span>}
              </div>
              <ErrorNote error={change.error} />
            </section>
          )}
          {balances.length > 0 && hasLeave && (
            <div className="stats">
              {balances.map((b) => <div key={b.type}><strong>{b.total - b.used - b.waiting}</strong>{b.type} days left{b.waiting > 0 && <span className="small">{b.waiting} waiting for an answer</span>}</div>)}
            </div>
          )}
          {steps.length > 0 && <section className="card"><h2>Steps for people joining or leaving</h2><Steps steps={steps} showPerson /></section>}
          {toReview.map((a) => <Appraisal key={a.id} appraisal={a} />)}
          {hasLeave && <><h2>My leave</h2><LeaveTable leaves={leaves} own /></>}
          {appraisals.length > 0 && <h2>My appraisals</h2>}
          {appraisals.map((a) => <Appraisal key={a.id} appraisal={a} own />)}
        </div>
        <div className="stack">
          {policies.length > 0 && (
            <section className="card">
              <h2>Policies</h2>
              <div className="rows">
                {policies.map((p) => <button key={p.id} onClick={() => setReading(p)}><span className="grow">{p.title}</span>{p.signedAt ? <Badge tone="done">Signed</Badge> : <Badge tone="due">To sign</Badge>}</button>)}
              </div>
            </section>
          )}
          {employment && (
            <>
              <section className="card"><h2>Payslips</h2><Payslips payslips={record.payslips} /></section>
              <section className="card"><h2>Salary</h2><Salaries salaries={record.salaries} /></section>
              <section className="card">
                <h2>My details</h2>
                <dl className="facts">
                  <dt>Employee ID</dt><dd>{employment.employeeCode}</dd>
                  <dt>Type</dt><dd>{EMPLOYMENT_TYPE_LABELS[employment.type]}</dd>
                  <dt>Designation</dt><dd>{employment.designation || <span className="muted">Not set</span>}</dd>
                  <dt>Reports to</dt><dd>{employment.manager?.name ?? <span className="muted">Not set</span>}</dd>
                  <dt>Joined on</dt><dd>{longDay(employment.joinedOn)}</dd>
                  {(employment.lastDay ?? employment.endsOn) && <><dt>Last day</dt><dd>{longDay((employment.lastDay ?? employment.endsOn)!)}</dd></>}
                  <dt>Bank</dt><dd>{record.details?.accountNumber ? `${record.details.bankName} ending ${record.details.accountNumber.slice(-4)}` : <span className="muted">Give this to HR</span>}</dd>
                </dl>
              </section>
              <section className="card">
                <h2>My documents</h2>
                <p className="muted small">Only you, HR and the founders can open these.</p>
                <Files label="My documents" items={record.documents} path="hr/documents" upload={`hr/people/${record.person.id}/documents`} maxFiles={1} maxMb={MAX_STAFF_DOCUMENT_MB} add="Add document" />
              </section>
            </>
          )}
        </div>
      </div>
      {asking && <LeaveDialog types={[...balances.map((b) => b.type), UNPAID_LEAVE]} onClose={() => setAsking(false)} />}
      {reading && (
        <Dialog title={reading.title} onClose={() => setReading(null)}>
          <p className="prewrap">{reading.body}</p>
          {reading.signedAt ? <p className="muted">You signed this on {longDay(reading.signedAt.slice(0, 10))}.</p> : (
            <SaveForm submit="Sign" onDone={() => setReading(null)} change={(form) => ({ path: `hr/policies/${reading.id}/signature`, method: 'POST', body: { name: textOf(form, 'name') } })}>
              <Field label="Type your full name to say you have read and accept this" hint={`As it is here: ${record.person.name}`}>{(id) => <input id={id} name="name" required maxLength={120} autoComplete="off" />}</Field>
            </SaveForm>
          )}
        </Dialog>
      )}
    </>
  );
}

function LeaveDialog({ types, onClose }: { types: string[]; onClose: () => void }) {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(from);
  const [half, setHalf] = useState(false);
  return (
    <Dialog title="Ask for leave" onClose={onClose}>
      <SaveForm submit="Send request" onDone={onClose} change={(form) => ({ path: 'hr/leaves', method: 'POST', body: { type: textOf(form, 'type'), from, to: half ? from : to, halfDay: half, reason: textOf(form, 'reason') } })}>
        <Field label="Type">{(id) => <select id={id} name="type">{types.map((t) => <option key={t}>{t}</option>)}</select>}</Field>
        <label className="row"><input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} />Half a day</label>
        <div className="grid2">
          <Field label={half ? 'Date' : 'First day'}>{(id) => <input id={id} type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} />}</Field>
          {!half && <Field label="Last day">{(id) => <input id={id} type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} />}</Field>}
        </div>
        <Field label="Reason">{(id) => <textarea id={id} name="reason" maxLength={500} />}</Field>
        <p className="muted small">Days off and holidays inside these dates are not counted.</p>
      </SaveForm>
    </Dialog>
  );
}
