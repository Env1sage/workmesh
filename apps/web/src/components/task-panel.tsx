'use client';
import { isChangeRequest, isClosed, PLATFORM_LABELS, PLATFORMS, PRIORITIES, STATUS_LABELS, WORKFLOW_STATUSES, type Status, type TaskDetailDto, type TaskDto, type TaskEventDto, MAX_REFERENCE_FILES, MAX_REFERENCE_MB, MAX_SOURCE_MB, } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ExternalLink, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { queries, useChange } from '@/lib/api';
import { dayLabel } from '@/lib/format';
import { decisionLabel, DesignReview } from './design-review';
import { MentionBox, MentionText } from './mentions';
import { Files } from './files';
import { useTaskActions } from './task-actions';
import { Avatar, Avatars, ClientMark, DateField, Dialog, DueDate, ErrorNote, Field, PeoplePicker, PriorityFlag, priorityLabel, Skeleton, StatusBadge, Time } from './ui';

const FIELD_NAMES: Record<string, string> = {
  title: 'title', description: 'brief', priority: 'priority', startDate: 'start date', dueDate: 'due date', assigneeIds: 'assignees',
  platform: 'platform', caption: 'caption', publishDate: 'planned date', designUrl: 'design link', reviewerId: 'senior reviewer',
};

const fileNames = (detail: TaskEventDto['detail']) => (detail.files as string[]).join(', ');

function describe(event: TaskEventDto) {
  const { type, detail } = event;
  if (type === 'design.uploaded') return `uploaded design v${detail.version}`;
  if (type === 'design.viewed') return `viewed design v${detail.version} in the client portal`;
  if (type === 'file.downloaded') return detail.name ? `downloaded the source file ${detail.name}` : `downloaded a final file (design v${detail.version})`;
  if (type === 'reference.added') return `added ${fileNames(detail)}`;
  if (type === 'reference.removed') return `removed ${fileNames(detail)}`;
  if (type === 'pin.resolved') return 'marked a design note as done';
  if (type === 'pin.reopened') return 'reopened a design note';
  const decision = type === 'task.moved' && Boolean(detail.version || detail.byClient) && decisionLabel(event);
  if (decision) return detail.version ? `${decision} (design v${detail.version})` : decision;
  if (type === 'task.moved') return `moved this from ${STATUS_LABELS[detail.from as Status]} to ${STATUS_LABELS[detail.to as Status]}`;
  if (type === 'task.changed') return `changed the ${(detail.changed as string[]).map((f) => FIELD_NAMES[f] ?? f).join(', ')}`;
  return 'created this task';
}

const moveLabel = (from: Status, to: Status) => {
  if (isChangeRequest(from, to)) return 'Request changes';
  if (to === 'senior_review') return 'Submit for senior review';
  if (from === 'senior_review') return 'Approve and send to AM';
  if (from === 'account_review' && to === 'client_review') return 'Approve and send to client';
  if (from === 'client_review') return 'Client approved';
  if (from === 'in_progress' && to === 'account_review') return 'Submit for AM approval';
  if (from === 'todo' && to === 'in_progress') return 'Start work';
  return `Move to ${STATUS_LABELS[to]}`;
};

export function TaskPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: task, error } = useQuery(queries.task(id));
  return (
    <Dialog
      title={task ? task.title : 'Task'} onClose={onClose} wide
      heading={task && <><ClientMark client={{ id: task.client.id, code: task.ref }} size="tiny" />{task.client.name} / {task.list.name}<span className="small">{task.ref}</span></>}
    >
      {error ? <ErrorNote error={error} /> : task ? <Panel task={task} onClose={onClose} /> : <Skeleton />}
    </Dialog>
  );
}

function Steps({ task }: { task: TaskDetailDto }) {
  const steps = WORKFLOW_STATUSES[task.workflow].filter((s) => s !== 'senior_review' || task.reviewer || task.status === s);
  const now = steps.indexOf(task.status);
  return (
    <ol className="steps" aria-label="Progress">
      {steps.map((s, i) => <li key={s} className={i < now ? 'past' : ''} aria-current={i === now ? 'step' : undefined} title={STATUS_LABELS[s]}>{STATUS_LABELS[s]}</li>)}
    </ol>
  );
}

function Panel({ task, onClose }: { task: TaskDetailDto; onClose: () => void }) {
  const { open, move } = useTaskActions();
  const change = useChange<{ id: string }>();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [confirming, setConfirming] = useState(false);
  const save = (body: object) => change.mutate({ path: `tasks/${task.id}`, method: 'PATCH', body });
  const feed = [
    ...task.comments.map((c) => ({ kind: 'comment' as const, at: c.at, id: c.id, comment: c })),
    ...task.events.map((e) => ({ kind: 'event' as const, at: e.at, id: e.id, event: e })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <>
      <div className="stack">
        {task.canEdit ? (
          <input
            className="title-input" aria-label="Title" value={title} maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => (title.trim() ? title !== task.title && save({ title }) : setTitle(task.title))}
          />
        ) : <h1 className="title-input">{task.title}</h1>}
        <Steps task={task} />
        <div className="next">
          {task.moves.map((to) => (
            <button key={to} className={to === task.moves[0] ? 'primary' : ''} onClick={() => move(task, to)}>
              {moveLabel(task.status, to)}{to === task.moves[0] && <ArrowRight size={14} aria-hidden />}
            </button>
          ))}
          {task.moves.length === 0 && <span className="muted">{isClosed(task.status) ? 'This task is finished.' : 'Waiting for someone else. Nothing for you to do here right now.'}</span>}
          {task.openPins > 0 && <span className="late">{task.openPins} open {task.openPins === 1 ? 'note' : 'notes'} on the design</span>}
        </div>
        <ErrorNote error={change.error} />
      </div>

      <div className="panel">
        <div className="stack">
          <section className="card">
            <h3>Brief</h3>
            {task.canEdit ? (
              <textarea rows={3} aria-label="Brief" value={description} placeholder="What to make, the copy, and anything to follow"
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => description !== task.description && save({ description })} />
            ) : <p className="prewrap">{task.description || <span className="muted">No brief yet.</span>}</p>}
            <Files label="Reference files" items={task.references} path="references" upload={task.canAddReferences ? `tasks/${task.id}/references` : null} maxFiles={MAX_REFERENCE_FILES} maxMb={MAX_REFERENCE_MB} add="Add reference files" />
            {task.workflow === 'publishing' && !task.parentId && (task.canAddReferences || task.sources.length > 0) && (
              <div className="stack tight">
                <h4>Source files</h4>
                <p className="muted small">PSD, AI and other originals. The client gets them once the post is approved and the month is paid.</p>
                <Files label="Source files" items={task.sources} path="references" upload={task.canAddReferences ? `tasks/${task.id}/sources` : null} maxFiles={1} maxMb={MAX_SOURCE_MB} add="Add source file" />
              </div>
            )}
          </section>

          {task.workflow === 'publishing' && <div className="card"><DesignReview task={task} /></div>}
          {task.workflow === 'publishing' && <Caption task={task} save={save} />}

          {!task.parentId && (task.canEdit || task.subtasks.length > 0) && (
            <section className="card">
              <h3>Subtasks</h3>
              {task.subtasks.map((s) => (
                <button key={s.id} className="subtask" onClick={() => open(s.id)}>
                  <StatusBadge status={s.status} /><span className="grow">{s.title}</span><Avatars people={s.assignees} />
                </button>
              ))}
              {task.canEdit && (
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const body = { listId: task.list.id, parentId: task.id, title: new FormData(form).get('title') };
                    change.mutate({ path: 'tasks', method: 'POST', body }, { onSuccess: () => form.reset() });
                  }}
                >
                  <input name="title" required maxLength={300} placeholder="Add a subtask" aria-label="New subtask" className="grow" />
                  <button>Add</button>
                </form>
              )}
            </section>
          )}
        </div>

        <aside className="stack">
          <Details task={task} save={save} />
          <section className="card feed">
            <h3>Comments and history</h3>
            <ol>
              {feed.map((item) =>
                item.kind === 'comment' ? (
                  <li key={item.id} className="comment">
                    <Avatar person={item.comment.author} />
                    <div className="row wrap"><strong>{item.comment.author.name}</strong><Time at={item.at} />{item.comment.pin && <span className="muted small">on the design</span>}</div>
                    <MentionText body={item.comment.body} people={task.mentionable} />
                  </li>
                ) : (
                  <li key={item.id} className="small muted">{item.event.actor?.name ?? 'WorkMesh'} {describe(item.event)} · <Time at={item.at} /></li>
                ))}
            </ol>
            <form
              className="stack tight"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                change.mutate(
                  { path: `tasks/${task.id}/comments`, method: 'POST', body: { body: new FormData(form).get('body') } },
                  { onSuccess: () => form.reset() },
                );
              }}
            >
              <MentionBox people={task.mentionable} placeholder="Write a comment. Type @ to mention someone" />
              <div><button disabled={change.isPending}>Comment</button></div>
            </form>
          </section>
          {task.canEdit && (
            <div className="row wrap">
              {confirming ? (
                <>
                  <span>Delete this task{task.subtaskCount ? ' and its subtasks' : ''}?</span>
                  <button className="danger" onClick={() => change.mutate({ path: `tasks/${task.id}`, method: 'DELETE' }, { onSuccess: onClose })}>Delete</button>
                  <button onClick={() => setConfirming(false)}>Keep</button>
                </>
              ) : <button className="ghost" onClick={() => setConfirming(true)}><Trash2 size={14} aria-hidden />Delete task</button>}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function Details({ task, save }: { task: TaskDetailDto; save: (body: object) => void }) {
  const id = useId();
  const [choosing, setChoosing] = useState(false);
  const isPost = task.workflow === 'publishing';
  if (!task.canEdit) {
    return (
      <section className="card">
        <h3>Details</h3>
        <dl className="facts" style={{ margin: 0 }}>
          <dt>Assigned to</dt><dd>{task.assignees.map((p) => p.name).join(', ') || 'No one'}</dd>
          <dt>Due</dt><dd><DueDate task={task} /></dd>
          <dt>Priority</dt><dd><PriorityFlag priority={task.priority} /></dd>
          {task.reviewer && <><dt>Senior review</dt><dd>{task.reviewer.name}</dd></>}
          {isPost && <><dt>Goes live</dt><dd>{task.publishDate ? dayLabel(task.publishDate) : 'Not set'}</dd><dt>Platform</dt><dd>{task.platform ? PLATFORM_LABELS[task.platform] : 'Not set'}</dd></>}
        </dl>
      </section>
    );
  }
  return (
    <section className="card">
      <h3>Details</h3>
      <div className="stack tight">
        <div className="row between">
          <span className="row wrap">{task.assignees.length ? <><Avatars people={task.assignees} />{task.assignees.map((p) => p.name).join(', ')}</> : <span className="late">No one is assigned</span>}</span>
          <button className="small" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>{choosing ? 'Close' : task.assignees.length ? 'Change' : 'Assign'}</button>
        </div>
        {choosing && <PeoplePicker options={task.assignable} value={task.assignees.map((a) => a.id)} onChange={(assigneeIds) => save({ assigneeIds })} />}
      </div>
      <div className="facts">
        <label htmlFor={`${id}-start`}>Start</label><DateField id={`${id}-start`} value={task.startDate} onSave={(startDate) => save({ startDate })} />
        <label htmlFor={`${id}-due`}>Due</label><DateField id={`${id}-due`} value={task.dueDate} onSave={(dueDate) => save({ dueDate })} />
        {isPost && <><label htmlFor={`${id}-live`}>Goes live</label><DateField id={`${id}-live`} value={task.publishDate} onSave={(publishDate) => save({ publishDate })} /></>}
        {isPost && (
          <>
            <label htmlFor={`${id}-platform`}>Platform</label>
            <select id={`${id}-platform`} value={task.platform ?? ''} onChange={(e) => save({ platform: e.target.value || null })}>
              <option value="">Not set</option>
              {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
            </select>
          </>
        )}
        <label htmlFor={`${id}-priority`}>Priority</label>
        <select id={`${id}-priority`} value={task.priority} onChange={(e) => save({ priority: e.target.value })}>
          {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}
        </select>
        <label htmlFor={`${id}-senior`}>Senior review</label>
        <select id={`${id}-senior`} value={task.reviewer?.id ?? ''} onChange={(e) => save({ reviewerId: e.target.value || null })}>
          <option value="">Not needed</option>
          {task.reviewer && !task.seniors.some((p) => p.id === task.reviewer?.id) && <option value={task.reviewer.id}>{task.reviewer.name}</option>}
          {task.seniors.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
    </section>
  );
}

function Caption({ task, save }: { task: TaskDetailDto; save: (body: object) => void }) {
  const [caption, setCaption] = useState(task.caption);
  return (
    <section className="card">
      <div className="row between"><h3>Caption</h3>{task.canWriteCaption && <span className="muted small">{caption.length} characters</span>}</div>
      {task.canWriteCaption
        ? <textarea aria-label="Caption" rows={3} maxLength={5000} value={caption} placeholder="The text that goes with this post" onChange={(e) => setCaption(e.target.value)} onBlur={() => caption !== task.caption && save({ caption })} />
        : <p className="prewrap">{task.caption || <span className="muted">Not written yet.</span>}</p>}
      {task.canChangeDesign ? (
        <Field label="Design link (Google Drive)">
          {(id) => (
            <input
              key={task.designUrl} id={id} type="url" maxLength={2000} placeholder="https://drive.google.com/…" defaultValue={task.designUrl ?? ''}
              onBlur={(e) => { const designUrl = e.target.value.trim() || null; if (designUrl !== task.designUrl) save({ designUrl }); }}
            />
          )}
        </Field>
      ) : null}
      {task.designUrl && <DesignLink task={task} />}
    </section>
  );
}

export const DesignLink = ({ task }: { task: TaskDto }) =>
  task.designUrl ? (
    <a className="design" href={task.designUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><ExternalLink size={14} aria-hidden />Open design link</a>
  ) : <span className="muted small">No design yet</span>;
