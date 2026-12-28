'use client';
import { formatMoney, type DashboardDto, type DashboardSection } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { TaskTable } from '@/components/task-views';
import { Avatar, ClientMark, Empty, ErrorNote, Skeleton } from '@/components/ui';
import { queries } from '@/lib/api';
import { formatDay, today } from '@/lib/format';

type SectionKey = 'reviews' | 'changes' | 'late' | 'today' | 'unassigned' | 'upcoming';
const SECTIONS: { key: SectionKey; title: string; none: string; bad?: boolean; team?: boolean }[] = [
  { key: 'late', title: 'Overdue', none: 'Nothing is overdue.', bad: true },
  { key: 'reviews', title: 'Waiting for approval', none: 'No approvals are waiting.', team: true },
  { key: 'changes', title: 'Changes requested', none: 'Nobody has asked for changes.' },
  { key: 'today', title: 'Due today', none: 'Nothing is due today.' },
  { key: 'unassigned', title: 'Due this week, no one assigned', none: 'Everything due this week has someone on it.', bad: true, team: true },
  { key: 'upcoming', title: 'Due in the next 7 days', none: 'Nothing is due in the next 7 days.' },
];

const SCOPES: Record<DashboardDto['scope'], string> = {
  agency: 'the whole agency', team: 'your team', clients: 'your clients and your own tasks', mine: 'your own tasks',
};
const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
};

export default function Home() {
  const me = useQuery(queries.me);
  const { data, error } = useQuery(queries.dashboard);
  const [chosen, setChosen] = useState<SectionKey | null>(null);
  const first = me.data?.person.name.split(' ')[0] ?? '';
  const head = (
    <header>
      <h1>{greeting()}, {first}</h1>
      <p className="muted">{formatDay(today(), { weekday: 'long', day: 'numeric', month: 'long' })}{data && `. This covers ${SCOPES[data.scope]}.`}</p>
    </header>
  );
  if (!data) return <>{head}{error ? <ErrorNote error={error} /> : <Skeleton rows={8} />}</>;

  const sections = SECTIONS.filter((s) => data.scope !== 'mine' || !s.team);
  const current = sections.find((s) => s.key === chosen) ?? sections.find((s) => data[s.key].total) ?? sections[0]!;
  const busiest = Math.max(1, ...data.workload.map((w) => w.open));
  const hasSide = data.workload.length > 0 || !!data.invoices;

  return (
    <>
      {head}
      <div className="stats" role="group" aria-label="What needs attention">
        {sections.map(({ key, title, bad }) => (
          <button key={key} aria-pressed={key === current.key} data-zero={data[key].total ? undefined : ''} onClick={() => setChosen(key)}>
            <strong className={bad && data[key].total ? 'late' : ''}>{data[key].total}</strong>{title}
          </button>
        ))}
      </div>
      <div className={hasSide ? 'home' : ''}>
        <Tasks title={current.title} none={current.none} waiting={current.key === 'reviews'} section={data[current.key]} />
        {hasSide && (
          <div className="stack">
            {data.invoices && (
              <Link className="card" href="/invoices">
                <h2>Unpaid invoices</h2>
                {data.invoices.unpaid === 0 ? <span className="muted">Everything is paid.</span> : (
                  <span><strong>{formatMoney(data.invoices.amount)}</strong> across {data.invoices.unpaid}{data.invoices.overdue > 0 && <span className="late">, {data.invoices.overdue} overdue</span>}</span>
                )}
              </Link>
            )}
            {data.workload.length > 0 && (
              <section className="card">
                <div className="row between"><h2>Workload</h2><span className="muted small">open tasks</span></div>
                <ul className="bars">
                  {data.workload.map((w) => (
                    <li key={w.person.id}>
                      <Avatar person={w.person} />
                      <span>{w.person.name}{w.late > 0 && <span className="late small"> {w.late} overdue</span>}</span>
                      <span className="number">{w.open}</span>
                      <span className="meter" title={`${w.dueThisWeek} due within 7 days`}><i style={{ width: `${(w.open / busiest) * 100}%` }} /></span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>

      {data.clients.length > 0 && (
        <section className="stack">
          <h2>Clients this month</h2>
          <table>
            <thead><tr><th>Client</th><th>Posted</th><th className="number">Open tasks</th><th className="number">Waiting for approval</th><th className="number">Overdue</th></tr></thead>
            <tbody>
              {data.clients.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/c/${c.id}`} className="row"><ClientMark client={c} />{c.name}</Link></td>
                  <td>{c.planned ? <span className="row"><span className="meter grow"><i style={{ width: `${(c.posted / c.planned) * 100}%` }} /></span>{c.posted} of {c.planned}</span> : <span className="muted">Nothing planned</span>}</td>
                  <td className="number">{c.open}</td>
                  <td className={c.inReview ? 'number' : 'number muted'}>{c.inReview}</td>
                  <td className={c.late ? 'number late' : 'number muted'}>{c.late}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function Tasks({ title, none, waiting, section }: { title: string; none: string; waiting: boolean; section: DashboardSection }) {
  return (
    <section className="stack">
      <h2>{title}</h2>
      {section.total === 0 ? <Empty title={none} /> : <TaskTable tasks={section.tasks} showClient waiting={waiting} />}
      {section.total > section.tasks.length && <p className="muted small">Showing the first {section.tasks.length} of {section.total}.</p>}
    </section>
  );
}
