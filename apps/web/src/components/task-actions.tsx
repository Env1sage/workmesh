'use client';
import { isChangeRequest, STATUS_LABELS, type Status, type TaskDto } from '@workmesh/contracts';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, use, useState, type ReactNode } from 'react';
import { useChange } from '@/lib/api';
import { Dialog, ErrorNote, Field } from './ui';
import { TaskPanel } from './task-panel';

interface Actions {
  open: (id: string) => void;
  move: (task: TaskDto, to: Status) => void;
}
const Context = createContext<Actions | null>(null);

export function useTaskActions() {
  const actions = use(Context);
  if (!actions) throw new Error('useTaskActions needs TaskActionsProvider');
  return actions;
}

export function TaskActionsProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = params.get('task');
  const show = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('task', id);
    else next.delete('task');
    router.push(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  const [asking, setAsking] = useState<{ task: TaskDto; to: Status } | null>(null);
  const change = useChange();
  const send = (task: TaskDto, to: Status, note = '') =>
    change.mutate(
      { path: `tasks/${task.id}/moves`, method: 'POST', body: { status: to, note, version: task.designVersion } },
      { onSuccess: () => setAsking(null) },
    );
  const move = (task: TaskDto, to: Status) => (isChangeRequest(task.status, to) ? setAsking({ task, to }) : send(task, to));

  return (
    <Context value={{ open: show, move }}>
      {children}
      {openId && <TaskPanel key={openId} id={openId} onClose={() => show(null)} />}
      {asking && (
        <Dialog title="Request changes" onClose={() => setAsking(null)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              send(asking.task, asking.to, String(new FormData(e.currentTarget).get('note')));
            }}
          >
            <p className="muted">“{asking.task.title}” goes back to {STATUS_LABELS[asking.to]}. {asking.task.openPins ? `The designer will see ${asking.task.openPins} open ${asking.task.openPins === 1 ? 'note' : 'notes'} on the design.` : 'Your note is added as a comment.'}</p>
            <Field label={asking.task.openPins ? 'Anything else? (optional)' : 'What needs to change?'}>{(id) => <textarea id={id} name="note" rows={4} required={!asking.task.openPins} />}</Field>
            <ErrorNote error={change.error} />
            <button className="primary" disabled={change.isPending}>Send back</button>
          </form>
        </Dialog>
      )}
      {change.error && !asking && (
        <div className="toast" role="alert">{change.error.message}<button onClick={() => change.reset()}>Dismiss</button></div>
      )}
    </Context>
  );
}
