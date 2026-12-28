import { addDays, deadline, isLate, type PersonRef, type TaskDto } from '@workmesh/contracts';

const WEEK = 7;

export function dueWithin(task: TaskDto, today: string, from: number, to: number) {
  const due = deadline(task);
  return due !== null && due >= addDays(today, from) && due <= addDays(today, to);
}

export const workload = (staff: PersonRef[], open: TaskDto[], today: string) =>
  staff
    .map(({ id, name }) => {
      const theirs = open.filter((t) => t.assignees.some((a) => a.id === id));
      return {
        person: { id, name },
        open: theirs.length,
        late: theirs.filter((t) => isLate(t, today)).length,
        dueThisWeek: theirs.filter((t) => dueWithin(t, today, 0, WEEK)).length,
      };
    })
    .sort((a, b) => b.open - a.open || a.person.name.localeCompare(b.person.name));
