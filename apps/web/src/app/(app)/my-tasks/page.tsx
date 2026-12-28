'use client';
import { deadline, isClosed, type TaskDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { TaskTable } from '@/components/task-views';
import { Empty, ErrorNote, PageHead, Skeleton } from '@/components/ui';
import { queries } from '@/lib/api';
import { daysFromToday } from '@/lib/format';

const bucket = (task: TaskDto) => {
  const day = deadline(task);
  if (!day) return 'No date';
  const days = daysFromToday(day);
  if (days < 0) return 'Overdue';
  if (days === 0) return 'Today';
  return days <= 7 ? 'Next 7 days' : 'Later';
};

export default function MyTasks() {
  const { data, error } = useQuery(queries.tasks({ mine: '1' }));
  const groups = Object.groupBy((data ?? []).filter((t) => !isClosed(t.status)), bucket);
  const shown = (['Overdue', 'Today', 'Next 7 days', 'Later', 'No date'] as const).filter((g) => groups[g]?.length);
  return (
    <>
      <PageHead title="My tasks" />
      <ErrorNote error={error} />
      {!data && !error && <Skeleton />}
      {data && shown.length === 0 && <Empty title="You have no open tasks">Tasks show here as soon as someone assigns them to you.</Empty>}
      {shown.map((g) => (
        <details key={g} open className="group">
          <summary><strong className={g === 'Overdue' ? 'late' : ''}>{g}</strong><span className="muted small">{groups[g]!.length}</span></summary>
          <TaskTable tasks={groups[g]!} showClient />
        </details>
      ))}
    </>
  );
}
