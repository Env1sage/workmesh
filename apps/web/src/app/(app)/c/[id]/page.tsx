'use client';
import {
  canUseStaffPortal, DELIVERABLE_KIND_LABELS, DELIVERABLE_KINDS, PLATFORM_LABELS, PLATFORMS, RESPONSIBILITY_LABELS,
  type AssignmentDto, type ClientDetailDto, type ContactDto, type DeliverableDto,
} from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronRight, FolderOpen, Pencil, Plus, ReceiptIndianRupee, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Agreement } from '@/components/agreement';
import { History } from '@/components/history';
import { MentionBox, MentionText } from '@/components/mentions';
import { Avatar, Avatars, ClientMark, Dialog, Empty, ErrorNote, Field, PageHead, PeoplePicker, Skeleton, Time, showTab } from '@/components/ui';
import { queries, useChange } from '@/lib/api';

const TABS = { work: 'Work', team: 'Team and scope', discussion: 'Discussion', agreement: 'Contract and exit', logins: 'Client logins', history: 'History' } as const;
type Tab = keyof typeof TABS;

export default function ClientPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const { data: client, error } = useQuery(queries.client(id));
  const me = useQuery(queries.me);
  if (error) return <ErrorNote error={error} />;
  if (!client) return <Skeleton />;
  const shown = (Object.keys(TABS) as Tab[]).filter((t) => (t === 'discussion' ? client.can.discuss : t === 'logins' || t === 'history' ? client.can.manage : t === 'agreement' ? client.seesMoney : true));
  const tab = shown.find((t) => t === params.get('tab')) ?? 'work';
  return (
    <>
      <PageHead title={client.name} mark={<ClientMark client={client} size="big" />} above={<p className="crumbs"><Link href="/clients">Clients</Link><ChevronRight size={14} aria-hidden /></p>}>
        {client.driveUrl && <a className="button" href={client.driveUrl} target="_blank" rel="noreferrer"><FolderOpen size={16} aria-hidden />Drive folder</a>}
        {me.data?.can.seeInvoices && <Link className="button" href={`/invoices?client=${id}`}><ReceiptIndianRupee size={16} aria-hidden />Invoices</Link>}
        <Link className="button" href={`/calendar?client=${id}`}><CalendarDays size={16} aria-hidden />Calendar</Link>
      </PageHead>
      <div className="subnav" role="group" aria-label="Sections">
        {shown.map((t) => <button key={t} ref={t === tab ? showTab : undefined} aria-pressed={t === tab} onClick={() => router.replace(`/c/${id}?tab=${t}`, { scroll: false })}>{TABS[t]}</button>)}
      </div>
      {client.exitState && <p className="banner">{client.exitState === 'left' ? 'This client has left. Their records are kept here.' : 'This client is leaving. No new months are set up.'}</p>}
      {tab === 'work' && <Work client={client} />}
      {tab === 'team' && <Setup client={client} />}
      {tab === 'discussion' && <Discussion clientId={id} />}
      {tab === 'agreement' && <Agreement client={client} />}
      {tab === 'history' && <History client={client} />}
      {tab === 'logins' && <Contacts clientId={id} contacts={client.contacts} />}
    </>
  );
}

function Work({ client }: { client: ClientDetailDto }) {
  const change = useChange();
  return (
    <>
      {client.folders.length === 0 && <Empty title="No months yet">Next month is set up automatically. You can also add one now.</Empty>}
      <div className="cards">
        {client.folders.map((f) => (
          <section key={f.id} className="card">
            <div className="row between"><h2>{f.name}</h2><span className="muted small">{f.lists.reduce((sum, l) => sum + l.openTasks, 0)} open</span></div>
            <div className="rows">
              {f.lists.map((l) => <Link key={l.id} href={`/l/${l.id}`}><span className="grow">{l.name}</span><span className={l.openTasks ? '' : 'muted'}>{l.openTasks || 'Clear'}</span><ChevronRight size={16} className="muted" aria-hidden /></Link>)}
            </div>
          </section>
        ))}
      </div>
      {client.can.manage && !client.exitState && (
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            change.mutate({ path: `clients/${client.id}/months`, method: 'POST', body: Object.fromEntries(new FormData(e.currentTarget)) });
          }}
        >
          <input type="month" name="month" required aria-label="Month" pattern="\d{4}-\d{2}" placeholder="2027-02" />
          <button><Plus size={16} aria-hidden />Set up month</button>
          <ErrorNote error={change.error} />
        </form>
      )}
    </>
  );
}

function Setup({ client }: { client: ClientDetailDto }) {
  const [editing, setEditing] = useState<AssignmentDto | 'about' | 'deliverables' | null>(null);
  const close = () => setEditing(null);
  const edit = (label: string, target: typeof editing) => client.can.manage && <button className="small" aria-label={label} onClick={() => setEditing(target)}><Pencil size={14} aria-hidden />Edit</button>;
  return (
    <>
      <div className="grid2">
        <section className="card">
          <div className="row between"><h2>Agreed each month</h2>{edit('Edit scope and Drive link', 'about')}</div>
          <p>{client.scope || <span className="muted">Not set yet.</span>}</p>
          <p>{client.driveUrl ? <a className="design" href={client.driveUrl} target="_blank" rel="noreferrer"><FolderOpen size={14} aria-hidden />Google Drive folder</a> : <span className="muted">No Drive folder linked.</span>}</p>
        </section>
        <section className="card">
          <div className="row between"><h2>Made automatically each month</h2>{edit('Edit monthly deliverables', 'deliverables')}</div>
          {client.deliverables.length === 0
            ? <p className="muted">Nothing set. New months get the preparation steps but no posts until you add them.</p>
            : <ul className="row wrap">{client.deliverables.map((d, i) => <li key={i} className="chip static"><strong>{d.quantity}</strong> {d.platform && PLATFORM_LABELS[d.platform]} {d.name}</li>)}</ul>}
        </section>
      </div>
      <section className="stack">
        <h2>Who does what</h2>
        <table>
          <thead><tr><th>Work</th><th>People</th><th>Note</th>{client.can.manage && <th><span className="sr">Edit</span></th>}</tr></thead>
          <tbody>
            {client.assignments.map((a) => (
              <tr key={a.responsibility}>
                <td><strong>{RESPONSIBILITY_LABELS[a.responsibility]}</strong></td>
                <td><span className="row"><Avatars people={a.people} />{a.people.map((p) => p.name).join(', ')}</span></td>
                <td className="muted">{a.note}</td>
                {client.can.manage && <td className="number">{edit(`Edit ${RESPONSIBILITY_LABELS[a.responsibility]}`, a)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {editing === 'about' && <AboutDialog client={client} onClose={close} />}
      {editing === 'deliverables' && <DeliverablesDialog id={client.id} deliverables={client.deliverables} onClose={close} />}
      {editing && typeof editing === 'object' && <AssignmentDialog clientId={client.id} assignment={editing} onClose={close} />}
    </>
  );
}

function Discussion({ clientId }: { clientId: string }) {
  const { data, error } = useQuery(queries.discussion(clientId));
  const change = useChange();
  const end = useRef<HTMLDivElement>(null);
  const last = data?.messages.at(-1)?.id;
  useEffect(() => { if (last) end.current?.scrollIntoView({ block: 'nearest' }); }, [last]);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  return (
    <section className="card feed" style={{ maxWidth: 768 }}>
      <p className="muted">Only staff on this client can read this. The client cannot see it.</p>
      {data.messages.length === 0 && <Empty title="No messages yet">Use this for anything about the client that isn’t about one task.</Empty>}
      <ol>
        {data.messages.map((m) => (
          <li key={m.id} className="comment"><Avatar person={m.author} /><div className="row"><strong>{m.author.name}</strong><Time at={m.at} /></div><MentionText body={m.body} people={data.people} /></li>
        ))}
      </ol>
      <div ref={end} />
      <form className="stack tight" onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        change.mutate({ path: `clients/${clientId}/messages`, method: 'POST', body: Object.fromEntries(new FormData(form)) }, { onSuccess: () => form.reset() });
      }}>
        <MentionBox people={data.people} placeholder="Write a message. Type @ to mention someone" />
        <ErrorNote error={change.error} />
        <div><button className="primary" disabled={change.isPending}>Send</button></div>
      </form>
    </section>
  );
}

function Contacts({ clientId, contacts }: { clientId: string; contacts: ContactDto[] }) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const change = useChange();
  return (
    <>
      <div className="row between">
        <h2>Client logins</h2>
        <button onClick={() => { change.reset(); setAdding(true); }}><Plus size={14} aria-hidden />Add client login</button>
      </div>
      {contacts.length === 0
        ? <Empty title="No client logins yet">Add the client’s contact so they can see their posts and approve designs.</Empty>
        : (
          <table>
            <thead><tr><th>Name</th><th>Email</th><th><span className="sr">Remove</span></th></tr></thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.email}</td>
                  <td>
                    {removing === c.id ? (
                      <span className="row wrap">
                        <button className="danger" disabled={change.isPending} onClick={() => change.mutate({ path: `clients/${clientId}/contacts/${c.id}`, method: 'DELETE' }, { onSuccess: () => setRemoving(null) })}>Remove access</button>
                        <button onClick={() => setRemoving(null)}>Keep</button>
                      </span>
                    ) : <button className="icon" aria-label={`Remove ${c.name}`} onClick={() => setRemoving(c.id)}><Trash2 size={14} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {!adding && <ErrorNote error={change.error} />}
      {adding && (
        <Dialog title="Add client login" onClose={() => setAdding(false)}>
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            change.mutate({ path: `clients/${clientId}/contacts`, method: 'POST', body: Object.fromEntries(new FormData(e.currentTarget)) }, { onSuccess: () => setAdding(false) });
          }}>
            <Field label="Name">{(fid) => <input id={fid} name="name" required maxLength={120} />}</Field>
            <Field label="Email">{(fid) => <input id={fid} name="email" type="email" required maxLength={254} />}</Field>
            <p className="muted small">They get an email with the sign-in page. They see this client’s posts, briefs and designs sent for approval, and nothing else.</p>
            <ErrorNote error={change.error} />
            <button className="primary" disabled={change.isPending}>Add and send email</button>
          </form>
        </Dialog>
      )}
    </>
  );
}

function AboutDialog({ client, onClose }: { client: ClientDetailDto; onClose: () => void }) {
  const change = useChange();
  return (
    <Dialog title="Scope and Drive folder" onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        change.mutate({ path: `clients/${client.id}`, method: 'PATCH', body: { scope: form.get('scope'), driveUrl: String(form.get('driveUrl')).trim() || null } }, { onSuccess: onClose });
      }}>
        <Field label="What is delivered each month">{(fid) => <input id={fid} name="scope" defaultValue={client.scope} maxLength={500} />}</Field>
        <Field label="Google Drive folder" hint="Staff on this client see a button that opens it.">{(fid) => <input id={fid} name="driveUrl" type="url" defaultValue={client.driveUrl ?? ''} maxLength={2000} placeholder="https://drive.google.com/…" />}</Field>
        <ErrorNote error={change.error} />
        <button className="primary" disabled={change.isPending}>Save</button>
      </form>
    </Dialog>
  );
}

function AssignmentDialog({ clientId, assignment, onClose }: { clientId: string; assignment: AssignmentDto; onClose: () => void }) {
  const people = useQuery(queries.people);
  const [personIds, setPersonIds] = useState(assignment.people.map((p) => p.id));
  const [note, setNote] = useState(assignment.note);
  const change = useChange();
  return (
    <Dialog title={RESPONSIBILITY_LABELS[assignment.responsibility]} onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        change.mutate({ path: `clients/${clientId}/assignments/${assignment.responsibility}`, method: 'PUT', body: { personIds, note } }, { onSuccess: onClose });
      }}>
        <PeoplePicker options={(people.data ?? []).filter((p) => p.active && canUseStaffPortal(p.role))} value={personIds} onChange={setPersonIds} />
        <Field label="Note">{(fid) => <input id={fid} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}</Field>
        <p className="muted small">People here can open this client. Removing someone from all work here ends their access to it.</p>
        <ErrorNote error={change.error ?? people.error} />
        <button className="primary" disabled={change.isPending}>Save</button>
      </form>
    </Dialog>
  );
}

function DeliverablesDialog({ id, deliverables, onClose }: { id: string; deliverables: DeliverableDto[]; onClose: () => void }) {
  const [rows, setRows] = useState(deliverables.length ? deliverables : [{ name: 'Post', kind: 'post', platform: null, quantity: 8 } as DeliverableDto]);
  const change = useChange();
  const set = (index: number, patch: Partial<DeliverableDto>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  return (
    <Dialog title="Monthly deliverables" onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        change.mutate({ path: `clients/${id}/deliverables`, method: 'PUT', body: { deliverables: rows } }, { onSuccess: onClose });
      }}>
        {rows.map((r, i) => (
          <div key={i} className="deliverable">
            <input type="number" aria-label="How many" min={1} max={60} required value={r.quantity || ''} onChange={(e) => set(i, { quantity: Number(e.target.value) })} />
            <input aria-label="Name" required maxLength={120} value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
            <select aria-label="Goes to" value={r.kind} onChange={(e) => set(i, { kind: e.target.value as DeliverableDto['kind'] })}>
              {DELIVERABLE_KINDS.map((k) => <option key={k} value={k}>{DELIVERABLE_KIND_LABELS[k]} list</option>)}
            </select>
            <select aria-label="Platform" value={r.platform ?? ''} onChange={(e) => set(i, { platform: (e.target.value || null) as DeliverableDto['platform'] })}>
              <option value="">Any platform</option>
              {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
            </select>
            <button type="button" className="icon" aria-label="Remove" onClick={() => setRows(rows.filter((_, x) => x !== i))}><Trash2 size={14} /></button>
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, { name: '', kind: 'post', platform: null, quantity: 1 }])}><Plus size={14} aria-hidden />Add a line</button>
        <p className="muted small">{deliverables.length ? 'Changes apply to months set up from now on. Months already set up stay as they are.' : 'Posts are also added to upcoming months that are already set up.'}</p>
        <ErrorNote error={change.error} />
        <button className="primary" disabled={change.isPending}>Save</button>
      </form>
    </Dialog>
  );
}
