'use client';
import { canSetRole, MAX_STAFF_DOCUMENT_MB, ROLE_LABELS, ROLES, STAGE_LABELS, STAGES, type CandidateDto, type JobDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Download, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { queries, useChange } from '@/lib/api';
import { fileSize } from '@/lib/format';
import { Badge, EmploymentFields, employmentOf, Rating, SaveForm, textOf } from './hr';
import { Avatar, Dialog, Empty, ErrorNote, Field, Skeleton, Time } from './ui';

const TONES = { applied: 'todo', screening: 'in_progress', interview: 'account_review', offer: 'client_review', hired: 'done', rejected: 'overdue' };

export function Hiring({ canManage }: { canManage: boolean }) {
  const { data, error } = useQuery(queries.jobs);
  const me = useQuery(queries.me);
  const teams = useQuery(queries.teams);
  const change = useChange();
  const [adding, setAdding] = useState<'job' | JobDto | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  const open = data.flatMap((job) => job.candidates.map((candidate) => ({ job, candidate }))).find((c) => c.candidate.id === openId);
  const close = () => setAdding(null);
  return (
    <>
      {canManage && <div><button className="primary" onClick={() => setAdding('job')}><Plus size={16} aria-hidden />Open a job</button></div>}
      <ErrorNote error={change.error} />
      {data.length === 0 && <Empty title="No jobs open">Open a job, then add the people who apply.</Empty>}
      {data.map((job) => (
        <section key={job.id} className="card">
          <div className="row between wrap">
            <div><h2>{job.title}</h2><p className="muted small">{ROLE_LABELS[job.role]}{job.team && `, ${job.team.name}`}</p></div>
            <span className="row">
              {!job.open && <Badge tone="todo">Closed</Badge>}
              {canManage && job.open && <button onClick={() => setAdding(job)}><Plus size={14} aria-hidden />Add candidate</button>}
              {canManage && <button disabled={change.isPending} onClick={() => change.mutate({ path: `hr/jobs/${job.id}`, method: 'PATCH', body: { open: !job.open } })}>{job.open ? 'Close job' : 'Reopen'}</button>}
            </span>
          </div>
          {job.description && <p className="prewrap">{job.description}</p>}
          {job.candidates.length === 0 ? <p className="muted">No candidates yet.</p> : (
            <div className="rows">
              {job.candidates.toSorted((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage)).map((c) => (
                <button key={c.id} onClick={() => setOpenId(c.id)}><span className="grow">{c.name}</span>{c.feedback.length > 0 && <span className="muted small">{(c.feedback.reduce((sum, f) => sum + f.rating, 0) / c.feedback.length).toFixed(1)} of 5</span>}<Badge tone={TONES[c.stage]}>{STAGE_LABELS[c.stage]}</Badge></button>
              ))}
            </div>
          )}
        </section>
      ))}
      {adding === 'job' && me.data && (
        <Dialog title="Open a job" onClose={close}>
          <SaveForm submit="Open job" onDone={close} change={(form) => ({ path: 'hr/jobs', method: 'POST', body: { ...Object.fromEntries(form), teamId: textOf(form, 'teamId') || null } })}>
            <Field label="Title">{(id) => <input id={id} name="title" required maxLength={120} />}</Field>
            <div className="grid2">
              <Field label="Role in WorkMesh once hired">{(id) => <select id={id} name="role" defaultValue="employee">{ROLES.filter((r) => r !== 'client' && canSetRole(me.data!.person.role, null, r)).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select>}</Field>
              <Field label="Team">{(id) => <select id={id} name="teamId"><option value="">No team</option>{teams.data?.filter((t) => !t.isFounders).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}</Field>
            </div>
            <Field label="Description">{(id) => <textarea id={id} name="description" maxLength={5000} />}</Field>
          </SaveForm>
        </Dialog>
      )}
      {adding && adding !== 'job' && (
        <Dialog title={`Add candidate for ${adding.title}`} onClose={close}>
          <SaveForm submit="Add candidate" onDone={close} change={(form) => ({ path: `hr/jobs/${adding.id}/candidates`, method: 'POST', body: Object.fromEntries(form) })}>
            <Field label="Full name">{(id) => <input id={id} name="name" required maxLength={120} />}</Field>
            <div className="grid2">
              <Field label="Email">{(id) => <input id={id} name="email" type="email" />}</Field>
              <Field label="Phone">{(id) => <input id={id} name="phone" maxLength={40} />}</Field>
            </div>
            <Field label="Note">{(id) => <textarea id={id} name="note" maxLength={2000} />}</Field>
          </SaveForm>
        </Dialog>
      )}
      {open && <Candidate job={open.job} candidate={open.candidate} canManage={canManage} onClose={() => setOpenId(null)} />}
    </>
  );
}

function Candidate({ job, candidate: c, canManage, onClose }: { job: JobDto; candidate: CandidateDto; canManage: boolean; onClose: () => void }) {
  const change = useChange();
  const router = useRouter();
  const [step, setStep] = useState<'hire' | 'delete' | null>(null);
  const path = `hr/candidates/${c.id}`;
  const isHired = c.stage === 'hired';
  const sendCv = (file: File | undefined) => {
    if (!file) return;
    const body = new FormData();
    body.append('files', file);
    change.mutate({ path: `${path}/cv`, method: 'POST', body });
  };
  if (step === 'hire') {
    return (
      <Dialog title={`Hire ${c.name} as ${job.title}`} onClose={() => setStep(null)}>
        <SaveForm submit="Hire and start joining steps" onDone={() => { onClose(); router.push('/hr?tab=staff'); }} change={(form) => ({ path: `${path}/hire`, method: 'POST', body: employmentOf(form) })}>
          <EmploymentFields designation={job.title} />
          <p className="muted small">{c.email ? `They sign in with ${c.email}. Change it later in People if they get a company address.` : 'No email was added, so they cannot sign in until you add one in People.'}</p>
        </SaveForm>
      </Dialog>
    );
  }
  return (
    <Dialog title={c.name} onClose={onClose}>
      <dl className="facts">
        <dt>Job</dt><dd>{job.title}</dd>
        <dt>Email</dt><dd>{c.email || <span className="muted">Not added</span>}</dd>
        <dt>Phone</dt><dd>{c.phone || <span className="muted">Not added</span>}</dd>
        <label htmlFor="stage">Stage</label>
        <dd>{canManage && !isHired
          ? <select id="stage" value={c.stage} onChange={(e) => change.mutate({ path, method: 'PATCH', body: { stage: e.target.value } })}>{STAGES.filter((s) => s !== 'hired').map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}</select>
          : <Badge tone={TONES[c.stage]}>{STAGE_LABELS[c.stage]}</Badge>}</dd>
        <dt>CV</dt>
        <dd className="row wrap">
          {c.cv ? <a className="button" href={`/api/v1/${path}/cv`} download><Download size={14} aria-hidden />{c.cv.name}<span className="muted small">{fileSize(c.cv.size)}</span></a> : <span className="muted">Not added</span>}
          {canManage && <input type="file" aria-label={c.cv ? 'Replace CV' : 'Add CV'} title={`Up to ${MAX_STAFF_DOCUMENT_MB} MB`} disabled={change.isPending} onChange={(e) => { sendCv(e.target.files?.[0]); e.target.value = ''; }} />}
        </dd>
      </dl>
      {c.note && <p className="prewrap">{c.note}</p>}
      <ErrorNote error={change.error} />
      {canManage && !isHired && (
        <div className="row wrap">
          <button className="primary" onClick={() => setStep('hire')}>Hire</button>
          {step === 'delete'
            ? <><span>Delete {c.name}’s details and CV for good?</span><button className="danger" disabled={change.isPending} onClick={() => change.mutate({ path, method: 'DELETE' }, { onSuccess: onClose })}>Delete</button><button onClick={() => setStep(null)}>Keep</button></>
            : <button onClick={() => setStep('delete')}>Delete details</button>}
        </div>
      )}
      <section className="feed stack">
        <h3>Interview feedback</h3>
        {c.feedback.length > 0 && <ol>{c.feedback.map((f) => <li key={f.id} className="comment"><Avatar person={f.by} /><div className="row"><strong>{f.by.name}</strong><span>{f.rating} of 5</span><Time at={f.at} /></div><p className="prewrap">{f.body}</p></li>)}</ol>}
        <SaveForm submit="Add feedback" change={(form) => ({ path: `${path}/feedback`, method: 'POST', body: { body: textOf(form, 'body'), rating: Number(form.get('rating')) } })}>
          <Field label="Your view">{(id) => <textarea id={id} name="body" required maxLength={5000} />}</Field>
          <Rating />
        </SaveForm>
      </section>
    </Dialog>
  );
}
