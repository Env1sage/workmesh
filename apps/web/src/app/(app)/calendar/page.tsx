'use client';
import {
  addDays, addMonths, isApprovalLate, isClosed, PLATFORM_LABELS, PLATFORMS, STATUS_LABELS, WORKFLOW_STATUSES, type ClientDto, type TaskDto,
} from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useTaskActions } from '@/components/task-actions';
import { DesignLink } from '@/components/task-panel';
import { Avatars, ClientMark, Dialog, Empty, ErrorNote, Field, PageHead, Skeleton } from '@/components/ui';
import { queries, useChange } from '@/lib/api';
import { formatDay, today } from '@/lib/format';

const VIEWS = ['month', 'week', 'day'] as const;
type View = (typeof VIEWS)[number];
const PER_CELL = 5;

const startOfWeek = (day: string) => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
const daysFrom = (start: string, count: number) => Array.from({ length: count }, (_, i) => addDays(start, i));

function visibleDays(view: View, date: string) {
  if (view === 'day') return [date];
  if (view === 'week') return daysFrom(startOfWeek(date), 7);
  const first = startOfWeek(`${date.slice(0, 7)}-01`);
  const last = addDays(`${addMonths(date.slice(0, 7), 1)}-01`, -1);
  return daysFrom(first, (Date.parse(startOfWeek(last)) - Date.parse(first)) / 86_400_000 + 7);
}

const step = (view: View, date: string, by: number) =>
  view === 'month' ? `${addMonths(date.slice(0, 7), by)}-01` : addDays(date, view === 'week' ? 7 * by : by);

function heading(view: View, date: string, days: string[]) {
  if (view === 'month') return formatDay(date, { month: 'long', year: 'numeric' });
  if (view === 'day') return formatDay(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `${formatDay(days[0]!, { day: 'numeric', month: 'short' })} – ${formatDay(days[6]!, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export default function CalendarPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { open } = useTaskActions();
  const view = VIEWS.find((v) => v === params.get('view')) ?? 'month';
  const requested = params.get('date') ?? '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(requested) && !Number.isNaN(Date.parse(requested)) ? requested : today();
  const clientId = params.get('client') ?? '';
  const go = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
    router.push(`/calendar?${next}`, { scroll: false });
  };

  const days = visibleDays(view, date);
  const clients = useQuery(queries.clients);
  const tasks = useQuery(queries.tasks({ publishFrom: days[0]!, publishTo: days.at(-1)! }));
  const change = useChange<{ planned: number }>();
  const [dragging, setDragging] = useState<TaskDto | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  const month = date.slice(0, 7);
  const posts = (tasks.data ?? []).filter((t) => !clientId || t.client.id === clientId);
  const inPeriod = view === 'month' ? posts.filter((p) => p.publishDate?.startsWith(month)) : posts;
  const late = inPeriod.filter((p) => isApprovalLate(p.status, p.publishDate!, today())).length;
  const canAdd = clients.data?.some((c) => c.can.createTask && c.exitState !== 'left') ?? false;
  const notReady = month >= today().slice(0, 7)
    ? (clients.data ?? []).filter((c) => c.can.manage && !c.exitState && (!clientId || c.id === clientId) && !c.folders.some((f) => f.month === month && f.planned))
    : [];

  const drop = (day: string) => {
    if (dragging && dragging.publishDate !== day) change.mutate({ path: `tasks/${dragging.id}`, method: 'PATCH', body: { publishDate: day } });
    setDragging(null);
    setOver(null);
  };
  const post = (t: TaskDto, full: boolean) => (
    <Post
      key={t.id} task={t} full={full} onOpen={() => open(t.id)}
      onDrag={t.canEdit && !isClosed(t.status) ? setDragging : null}
      onDragEnd={() => { setDragging(null); setOver(null); }}
    />
  );

  return (
    <>
      <PageHead title="Content calendar">
        {canAdd && <button className="primary" onClick={() => setAdding(view === 'month' && !date.startsWith(today().slice(0, 7)) ? `${month}-01` : date)}><Plus size={16} aria-hidden />Add post</button>}
      </PageHead>
      <div className="toolbar wrap">
        <button className="icon" aria-label={`Previous ${view}`} onClick={() => go({ date: step(view, date, -1) })}><ChevronLeft size={18} /></button>
        <button onClick={() => go({ date: '' })}>Today</button>
        <button className="icon" aria-label={`Next ${view}`} onClick={() => go({ date: step(view, date, 1) })}><ChevronRight size={18} /></button>
        <h2 aria-live="polite">{heading(view, date, days)}</h2>
        <span className="grow" />
        <select aria-label="Client" value={clientId} onChange={(e) => go({ client: e.target.value })}>
          <option value="">All clients</option>
          {clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="tabs" role="group" aria-label="View">
          {VIEWS.map((v) => <button key={v} aria-pressed={view === v} onClick={() => go({ view: v, date })}>{v[0]!.toUpperCase() + v.slice(1)}</button>)}
        </div>
      </div>

      {notReady.length > 0 && (
        <div className="banner">
          <span className="grow">
            {formatDay(`${month}-01`, { month: 'long' })} isn’t set up for {notReady.length === 1 ? notReady[0]!.name : `${notReady.length} clients`} yet. Each month is set up by itself on the 1st of the month before.
          </span>
          <button
            className="primary" disabled={change.isPending}
            onClick={() => change.mutate({ path: clientId ? `clients/${clientId}/months` : 'months', method: 'POST', body: { month } })}
          >
            {change.isPending ? 'Setting up…' : 'Set up now'}
          </button>
        </div>
      )}
      <div className="row between wrap">
        <p className="muted">{tasks.data && (<>
          {inPeriod.length} {inPeriod.length === 1 ? 'post' : 'posts'}
          {late > 0 && <> · <span className="late">{late} not approved 3 days before posting</span></>}
        </>)}</p>
        <ul className="row wrap small" style={{ gap: '4px 16px' }} aria-label="Colours">{WORKFLOW_STATUSES.publishing.filter((s) => s !== 'senior_review' || inPeriod.some((p) => p.status === s)).map((s) => <li key={s} className="row" data-status={s}><i className="dot" />{STATUS_LABELS[s]}</li>)}</ul>
      </div>
      <ErrorNote error={tasks.error ?? clients.error ?? change.error} />

      {!tasks.data ? !tasks.error && <Skeleton rows={8} /> : view === 'day' ? (
        <div className="agenda">
          {posts.map((t) => post(t, true))}
          {posts.length === 0 && <Empty title="Nothing planned this day" />}
        </div>
      ) : (
        <div className="calendar">
          {days.slice(0, 7).map((d) => <div key={d} className="weekday">{formatDay(d, { weekday: 'short' })}</div>)}
          {days.map((day) => {
            const items = posts.filter((t) => t.publishDate === day);
            const shown = view === 'month' && items.length > PER_CELL ? items.slice(0, PER_CELL - 1) : items;
            return (
              <section
                key={day}
                aria-label={formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}
                className={['day', !items.length && 'free', view === 'month' && !day.startsWith(month) && 'outside', over === day && 'over'].filter(Boolean).join(' ')}
                onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(day); } }}
                onDrop={(e) => { e.preventDefault(); drop(day); }}
              >
                <div className="day-head">
                  <button className="day-number" aria-current={day === today() ? 'date' : undefined} aria-label={`Open ${formatDay(day, { day: 'numeric', month: 'long' })}`} onClick={() => go({ view: 'day', date: day })}>
                    {formatDay(day, { day: 'numeric', ...(day.endsWith('-01') || view === 'week' ? { month: 'short' } : {}) })}
                  </button>
                  {canAdd && <button className="icon" aria-label={`Add a post on ${formatDay(day, { day: 'numeric', month: 'long' })}`} onClick={() => setAdding(day)}><Plus size={14} /></button>}
                </div>
                {shown.map((t) => post(t, view === 'week'))}
                {shown.length < items.length && <button className="link small muted" onClick={() => go({ view: 'day', date: day })}>+{items.length - shown.length} more</button>}
              </section>
            );
          })}
        </div>
      )}
      {adding && <AddPost day={adding} clientId={clientId} clients={(clients.data ?? []).filter((c) => c.can.createTask && c.exitState !== 'left')} onClose={() => setAdding(null)} />}
    </>
  );
}

function Post({ task, full, onOpen, onDrag, onDragEnd }: {
  task: TaskDto; full: boolean; onOpen: () => void; onDrag: ((task: TaskDto) => void) | null; onDragEnd: () => void;
}) {
  const late = isApprovalLate(task.status, task.publishDate!, today());
  const platform = task.platform ? PLATFORM_LABELS[task.platform] : 'Platform not set';
  return (
    <div
      className={full ? 'post full' : 'post'} data-status={task.status} role="button" tabIndex={0}
      title={`${task.client.name}: ${task.title} (${platform}, ${STATUS_LABELS[task.status]})`}
      draggable={!!onDrag}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', task.ref); onDrag?.(task); }}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}
    >
      <span className="post-title"><ClientMark client={{ id: task.client.id, code: task.ref }} size="tiny" /><strong>{task.title}</strong></span>
      {full && <span className="muted">{task.client.name}, {platform}</span>}
      {(full || late) && <span className={late ? 'late' : 'muted'}>{STATUS_LABELS[task.status]}{late && ', late'}</span>}
      {full && (
        <>
          <span className={task.caption ? 'caption' : 'muted'}>{task.caption || 'No caption yet'}</span>
          {task.designVersion ? <span className="design">Design v{task.designVersion}</span> : <DesignLink task={task} />}
          <Avatars people={task.assignees} />
        </>
      )}
    </div>
  );
}

function AddPost({ day, clientId, clients, onClose }: { day: string; clientId: string; clients: ClientDto[]; onClose: () => void }) {
  const change = useChange();
  const [client, setClient] = useState(clientId || (clients.length === 1 ? clients[0]!.id : ''));
  const [date, setDate] = useState(day);
  const folder = clients.find((c) => c.id === client)?.folders.find((f) => f.month === date.slice(0, 7));
  const lists = folder?.lists.filter((l) => l.workflow === 'publishing') ?? [];
  return (
    <Dialog title="Add post" onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        change.mutate(
          { path: 'tasks', method: 'POST', body: { listId: form.get('listId'), title: form.get('title'), platform: form.get('platform') || null, publishDate: date } },
          { onSuccess: onClose },
        );
      }}>
        <Field label="Client">
          {(id) => (
            <select id={id} required value={client} onChange={(e) => setClient(e.target.value)}>
              <option value="">Choose a client</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </Field>
        <Field label="Title">{(id) => <input id={id} name="title" required maxLength={300} />}</Field>
        <div className="grid2">
          <Field label="Planned date">{(id) => <input id={id} type="date" required min="2020-01-01" max="2099-12-31" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          <Field label="Platform">
            {(id) => (
              <select id={id} name="platform" defaultValue="">
                <option value="">Not set</option>
                {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
              </select>
            )}
          </Field>
        </div>
        {lists.length > 0 && <Field label="List">{(id) => <select id={id} name="listId">{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}</Field>}
        {client && date && lists.length === 0 && <p className="error">This month isn’t set up for this client yet. Set it up from the calendar first.</p>}
        <ErrorNote error={change.error} />
        <button className="primary" disabled={change.isPending || lists.length === 0}>Add post</button>
      </form>
    </Dialog>
  );
}
