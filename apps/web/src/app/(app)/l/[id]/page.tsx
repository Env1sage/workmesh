'use client';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Columns3, List } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Board, GroupedList } from '@/components/task-views';
import { ClientMark, Empty, ErrorNote, PageHead, Skeleton } from '@/components/ui';
import { queries } from '@/lib/api';

export default function ListPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [view, setView] = useState<'list' | 'board'>('list');
  const [search, setSearch] = useState('');
  const [assignee, setAssignee] = useState('');
  const clients = useQuery(queries.clients);
  const tasks = useQuery(queries.tasks({ listId: id }));
  const client = clients.data?.find((c) => c.folders.some((f) => f.lists.some((l) => l.id === id)));
  const folder = client?.folders.find((f) => f.lists.some((l) => l.id === id));
  const list = folder?.lists.find((l) => l.id === id);

  if (clients.data && !list) return <Empty title="List not found">It may have been removed, or you may not have access.</Empty>;
  if (!client || !folder || !list) return clients.error ? <ErrorNote error={clients.error} /> : <Skeleton />;
  const all = (tasks.data ?? []).filter((t) => !t.parentId || !tasks.data?.some((p) => p.id === t.parentId));
  const people = [...new Map(all.flatMap((t) => t.assignees).map((p) => [p.id, p])).values()];
  const shown = all.filter(
    (t) => t.title.toLowerCase().includes(search.toLowerCase()) && (!assignee || t.assignees.some((a) => a.id === assignee)),
  );
  const View = view === 'list' ? GroupedList : Board;
  return (
    <>
      <PageHead
        title={folder.name}
        above={<p className="crumbs"><Link href="/clients">Clients</Link><ChevronRight size={14} aria-hidden /><ClientMark client={client} size="tiny" /><Link href={`/c/${client.id}`}>{client.name}</Link></p>}
      >
        <select aria-label="Month" value={folder.id} style={{ width: 'auto' }} onChange={(e) => {
          const lists = client.folders.find((f) => f.id === e.target.value)?.lists ?? [];
          const next = lists.find((l) => l.name === list.name) ?? lists[0];
          if (next) router.push(`/l/${next.id}`);
        }}>
          {client.folders.filter((f) => f.lists.length).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </PageHead>
      <nav className="subnav" aria-label="Lists">
        {folder.lists.map((l) => <Link key={l.id} href={`/l/${l.id}`} aria-current={l.id === id ? 'page' : undefined}>{l.name}{l.openTasks > 0 && <span className="small">{l.openTasks}</span>}</Link>)}
      </nav>
      <div className="toolbar">
        <div className="tabs" role="group" aria-label="View">
          <button aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={14} aria-hidden />List</button>
          <button aria-pressed={view === 'board'} onClick={() => setView('board')}><Columns3 size={14} aria-hidden />Board</button>
        </div>
        <span className="grow" />
        <input type="search" placeholder="Search tasks" aria-label="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Everyone</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <ErrorNote error={tasks.error} />
      {tasks.data ? <View tasks={shown} workflow={list.workflow} listId={id} canCreate={client.can.createTask} /> : !tasks.error && <Skeleton />}
    </>
  );
}
