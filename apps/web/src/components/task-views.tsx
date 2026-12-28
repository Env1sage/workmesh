'use client';
import { deadline, STATUS_LABELS, WORKFLOW_STATUSES, type Status, type TaskDto, type Workflow } from '@workmesh/contracts';
import { ArrowUpDown, MessageSquare, Network, Plus } from 'lucide-react';
import { useState } from 'react';
import { useChange } from '@/lib/api';
import { useTaskActions } from './task-actions';
import { Avatars, ClientMark, DueDate, Empty, ErrorNote, PriorityFlag, priorityRank, StatusBadge, Time } from './ui';

type SortKey = 'dueDate' | 'priority' | 'title';
const compare: Record<SortKey, (a: TaskDto, b: TaskDto) => number> = {
  dueDate: (a, b) => (deadline(a) ?? '9999').localeCompare(deadline(b) ?? '9999'),
  priority: (a, b) => priorityRank(a.priority) - priorityRank(b.priority),
  title: (a, b) => a.title.localeCompare(b.title),
};

const Counts = ({ task }: { task: TaskDto }) => (
  <span className="counts muted small">
    {task.subtaskCount > 0 && <span title={`${task.subtaskCount} subtasks`}><Network size={12} aria-hidden /> {task.subtaskCount}</span>}
    {task.commentCount > 0 && <span title={`${task.commentCount} comments`}><MessageSquare size={12} aria-hidden /> {task.commentCount}</span>}
  </span>
);

export function TaskTable({ tasks, showClient, waiting }: { tasks: TaskDto[]; showClient?: boolean; waiting?: boolean }) {
  const { open } = useTaskActions();
  const [sort, setSort] = useState<SortKey | null>(waiting ? null : 'dueDate');
  const head = (key: SortKey, label: string) => (
    <th aria-sort={sort === key ? 'ascending' : 'none'}>
      <button className="ghost sort" onClick={() => setSort(key)}>{label}<ArrowUpDown size={12} aria-hidden /></button>
    </th>
  );
  return (
    <div className="tasks-wrap"><table className="tasks">
      <thead><tr>{head('title', 'Name')}<th>Assignees</th>{head('dueDate', 'Due')}{head('priority', 'Priority')}<th>Status</th></tr></thead>
      <tbody>
        {(sort ? tasks.toSorted(compare[sort]) : tasks).map((t) => (
          <tr key={t.id} onClick={() => open(t.id)}>
            <td>
              <div className="row">
                {showClient && <ClientMark client={{ id: t.client.id, code: t.ref }} />}
                <div>
                  <button className="link" onClick={(e) => { e.stopPropagation(); open(t.id); }}>{t.title}</button>
                  <div className="muted small">{showClient ? `${t.client.name}, ${t.list.name}` : t.ref} <Counts task={t} /></div>
                </div>
              </div>
            </td>
            <td><Avatars people={t.assignees} /></td>
            <td><DueDate task={t} /></td>
            <td><PriorityFlag priority={t.priority} /></td>
            <td><StatusBadge status={t.status} />{t.changesRequested && <div className="late small">Changes requested</div>}{waiting && <div className="small muted">sent <Time at={t.statusSince} /></div>}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}

const statusesInUse = (workflow: Workflow, tasks: TaskDto[]) =>
  WORKFLOW_STATUSES[workflow].filter((s) => s !== 'senior_review' || tasks.some((t) => t.status === s || t.reviewer));

export function QuickAdd({ listId }: { listId: string }) {
  const change = useChange();
  return (
    <form
      className="quick-add"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        change.mutate({ path: 'tasks', method: 'POST', body: { listId, title: new FormData(form).get('title') } }, { onSuccess: () => form.reset() });
      }}
    >
      <Plus size={16} aria-hidden />
      <input name="title" required maxLength={300} placeholder="Add a task and press Enter" aria-label="New task" />
      <ErrorNote error={change.error} />
    </form>
  );
}

export function GroupedList({ tasks, workflow, listId, canCreate }: { tasks: TaskDto[]; workflow: Workflow; listId: string; canCreate: boolean }) {
  const groups = statusesInUse(workflow, tasks).map((status) => ({ status, items: tasks.filter((t) => t.status === status) }));
  return (
    <>
      {canCreate && <QuickAdd listId={listId} />}
      {tasks.length === 0 && <Empty title="No tasks here yet">{canCreate ? 'Add the first one above.' : 'Tasks given to you will show here.'}</Empty>}
      {groups.filter((g) => g.items.length).map((g) => (
        <details key={g.status} open className="group">
          <summary><StatusBadge status={g.status} /><span className="muted small">{g.items.length}</span></summary>
          <TaskTable tasks={g.items} />
        </details>
      ))}
    </>
  );
}

export function Board({ tasks, workflow, listId, canCreate }: { tasks: TaskDto[]; workflow: Workflow; listId: string; canCreate: boolean }) {
  const { open, move } = useTaskActions();
  const [dragging, setDragging] = useState<TaskDto | null>(null);
  const accepts = (status: Status) => dragging?.moves.includes(status) ?? false;
  return (
    <div className="board">
      {statusesInUse(workflow, tasks).map((status) => {
        const items = tasks.filter((t) => t.status === status);
        return (
          <section
            key={status}
            aria-label={STATUS_LABELS[status]}
            data-status={status}
            className={`column${dragging && accepts(status) ? ' accepts' : ''}${dragging && !accepts(status) && dragging.status !== status ? ' refuses' : ''}`}
            onDragOver={(e) => { if (accepts(status)) e.preventDefault(); }}
            onDrop={(e) => { e.preventDefault(); if (dragging && accepts(status)) move(dragging, status); setDragging(null); }}
          >
            <header className="row"><StatusBadge status={status} /><span className="muted small">{items.length}</span></header>
            {items.map((t) => (
              <article key={t.id} className="card" draggable={t.moves.length > 0} onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.ref); setDragging(t); }} onDragEnd={() => setDragging(null)} onClick={() => open(t.id)}>
                <button className="link" onClick={(e) => { e.stopPropagation(); open(t.id); }}>{t.title}</button>
                <div className="row wrap small"><span className="muted">{t.ref}</span><Counts task={t} /></div>
                <div className="row between"><Avatars people={t.assignees} /><span className="small"><DueDate task={t} /></span></div>
              </article>
            ))}
            {status === 'todo' && canCreate && <QuickAdd listId={listId} />}
          </section>
        );
      })}
    </div>
  );
}
