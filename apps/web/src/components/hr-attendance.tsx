'use client';
import { ATTENDANCE, DAY_MARK_LABELS, type Attendance as Status, type DayMark, type PersonRef } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { queries, useChange } from '@/lib/api';
import { formatDay, today } from '@/lib/format';
import { Dialog, Empty, ErrorNote, Skeleton } from './ui';

const LETTERS: Record<Exclude<DayMark, null>, string> = { present: 'P', wfh: 'H', half_day: '½', absent: 'A', leave: 'L', half_leave: '½L', unpaid_leave: 'U', holiday: '★', off: '·', outside: '' };
const FIXED: DayMark[] = ['off', 'holiday', 'leave', 'unpaid_leave', 'outside'];

export function Attendance({ month }: { month: string }) {
  const { data, error } = useQuery(queries.attendance(month));
  const change = useChange();
  const [editing, setEditing] = useState<{ person: PersonRef; day: string; mark: DayMark } | null>(null);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  if (!data.rows.length) return <Empty title="Nobody to show">People appear here once they have a staff record for this month.</Empty>;
  const days = data.rows[0]!.days.map((_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const set = (status: Status | null) => editing && change.mutate({ path: 'hr/attendance', method: 'PUT', body: { personId: editing.person.id, day: editing.day, status } }, { onSuccess: () => setEditing(null) });
  return (
    <>
      <p className="muted small">{Object.entries(LETTERS).filter(([key]) => key !== 'outside').map(([key, letter]) => `${letter} ${DAY_MARK_LABELS[key as keyof typeof LETTERS].toLowerCase()}`).join(', ')}.{data.locked && ' Payroll for this month is final, so days cannot change.'}</p>
      <div className="scroll">
        <table className="sheet-grid">
          <thead><tr><th>Name</th>{days.map((d) => <th key={d}>{Number(d.slice(8))}<br />{formatDay(d, { weekday: 'narrow' })}</th>)}<th>Not marked</th><th>Unpaid days</th></tr></thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.person.id}>
                <td>{row.person.name}</td>
                {row.days.map((mark, i) => {
                  const day = days[i]!;
                  const label = `${row.person.name}, ${formatDay(day, { day: 'numeric', month: 'long' })}: ${mark ? DAY_MARK_LABELS[mark] : 'not marked'}`;
                  return <td key={day}><button className="mark-cell" data-mark={mark} aria-label={label} title={label} disabled={data.locked || day > today() || FIXED.includes(mark)} onClick={() => setEditing({ person: row.person, day, mark })}>{mark ? LETTERS[mark] : ''}</button></td>;
                })}
                <td>{row.unmarked || ''}</td><td>{row.unpaidDays || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <Dialog title={`${editing.person.name}, ${formatDay(editing.day, { weekday: 'long', day: 'numeric', month: 'long' })}`} onClose={() => setEditing(null)}>
          <div className="picker">
            {ATTENDANCE.map((status) => <button key={status} aria-pressed={editing.mark === status} disabled={change.isPending} onClick={() => set(status)}>{DAY_MARK_LABELS[status]}</button>)}
            <button className="ghost" disabled={change.isPending} onClick={() => set(null)}>Clear</button>
          </div>
          <ErrorNote error={change.error} />
        </Dialog>
      )}
    </>
  );
}
