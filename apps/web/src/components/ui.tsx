'use client';
import { deadline, INVOICE_STATE_LABELS, invoiceState, isLate, PRIORITIES, STATUS_LABELS, type PersonRef, type Priority, type Status, type TaskDto } from '@workmesh/contracts';
import { Flag, X } from 'lucide-react';
import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { ago, dayLabel, fullTime, today } from '@/lib/format';

const hue = (id: string) => ([...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0) % 360;

/** Brings the chosen tab into view when the row of tabs is wider than a phone. */
export const showTab = (tab: HTMLElement | null) => {
  const row = tab?.parentElement;
  if (!row) return;
  void document.fonts.ready.then(() => { row.scrollLeft += tab.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - tab.offsetWidth) / 2; });
};

export const Avatar = ({ person }: { person: PersonRef }) => (
  <span className="avatar" title={person.name} style={{ background: `hsl(${hue(person.id)} 45% 38%)` }}>
    {person.name.slice(0, 2).toUpperCase()}
  </span>
);

export const ClientMark = ({ client, size = '' }: { client: { id: string; code: string }; size?: 'big' | 'tiny' | '' }) => (
  <span className={`mark ${size}`} aria-hidden style={{ '--h': hue(client.id) } as CSSProperties}>{client.code.split('-')[0]!.slice(0, 3)}</span>
);

export const PageHead = ({ title, children, above, mark }: { title: string; children?: ReactNode; above?: ReactNode; mark?: ReactNode }) => (
  <header className="page-head">
    <div>{above}<div className="row">{mark}<h1>{title}</h1></div></div>
    {children && <div className="row wrap">{children}</div>}
  </header>
);

export const Avatars = ({ people }: { people: PersonRef[] }) =>
  people.length ? (
    <span className="avatars" role="img" aria-label={people.map((p) => p.name).join(', ')}>
      {people.slice(0, 3).map((p) => <Avatar key={p.id} person={p} />)}
      {people.length > 3 && <span className="muted small">+{people.length - 3}</span>}
    </span>
  ) : (
    <span className="muted small">Unassigned</span>
  );

export const StatusBadge = ({ status }: { status: Status }) => (
  <span className="badge" data-status={status}><i className="dot" />{STATUS_LABELS[status]}</span>
);

export function InvoiceBadge({ invoice }: { invoice: { dueOn: string; paidOn: string | null; cancelled?: boolean } }) {
  const state = invoiceState({ cancelled: false, ...invoice }, today());
  return <span className="badge" data-status={state}><i className="dot" />{INVOICE_STATE_LABELS[state]}</span>;
}

export const priorityLabel = (p: Priority) => p[0]!.toUpperCase() + p.slice(1);
export const priorityRank = (p: Priority) => PRIORITIES.indexOf(p);
export const PriorityFlag = ({ priority }: { priority: Priority }) => (
  <span className={priority === 'normal' ? 'priority muted' : 'priority'} data-priority={priority}>{priority !== 'normal' && <Flag size={14} aria-hidden />}{priorityLabel(priority)}</span>
);

export function DueDate({ task }: { task: TaskDto }) {
  const day = deadline(task) ?? task.dueDate;
  if (!day) return <span className="muted small">No date</span>;
  const late = isLate(task, today());
  return <span className={late ? 'late' : ''} title={day}>{dayLabel(day)}{late && ' · overdue'}</span>;
}

export function DateField({ id, value, onSave }: { id: string; value: string | null; onSave: (day: string | null) => void }) {
  return (
    <input
      key={value}
      id={id}
      type="date"
      min="2020-01-01"
      max="2099-12-31"
      defaultValue={value ?? ''}
      onBlur={(e) => {
        const day = e.target.value || null;
        if (e.target.validity.valid && day !== value) onSave(day);
      }}
    />
  );
}

export const Time = ({ at }: { at: string }) => <time dateTime={at} title={fullTime(at)} className="muted small">{ago(at)}</time>;

export const ErrorNote = ({ error }: { error: Error | null }) =>
  error ? <p role="alert" className="error">{error.message}</p> : null;

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <span className="hint">{hint}</span>}</div>;
}

export function Dialog({ title, heading, onClose, wide, children }: { title: string; heading?: ReactNode; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    if (!wide) dialog.querySelector<HTMLElement>('input, textarea, select')?.focus();
  }, [wide]);
  return (
    <dialog
      ref={ref}
      className={wide ? 'sheet' : ''}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="dialog-body">
        <header className="dialog-head">
          <h2>{heading ?? title}</h2>
          <button className="icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function PeoplePicker({ options, value, onChange }: { options: PersonRef[]; value: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="picker">
      {options.length === 0 && <span className="muted small">Nobody to choose from.</span>}
      {options.map((p) => (
        <label key={p.id} className={value.includes(p.id) ? 'chip on' : 'chip'}>
          <input
            type="checkbox"
            checked={value.includes(p.id)}
            onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((id) => id !== p.id))}
          />
          {p.name}
        </label>
      ))}
    </div>
  );
}

export const Skeleton = ({ rows = 6 }: { rows?: number }) => (
  <div aria-busy="true" aria-label="Loading" className="skeleton">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>
);

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty"><strong>{title}</strong>{children && <p className="muted">{children}</p>}</div>
);
