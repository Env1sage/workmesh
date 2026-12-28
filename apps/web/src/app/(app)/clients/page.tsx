'use client';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ClientMark, Dialog, Empty, ErrorNote, Field, PageHead, Skeleton } from '@/components/ui';
import { queries, useChange } from '@/lib/api';

export default function ClientsPage() {
  const router = useRouter();
  const me = useQuery(queries.me);
  const { data, error } = useQuery(queries.clients);
  const [adding, setAdding] = useState(false);
  const change = useChange<{ id: string }>();
  return (
    <>
      <PageHead title="Clients">{me.data?.can.addClient && <button className="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden />Add client</button>}</PageHead>
      <ErrorNote error={error} />
      {!data && !error && <Skeleton />}
      {data?.length === 0 && <Empty title="No clients yet">Clients you work on show here.</Empty>}
      <div className="cards">
        {data?.filter((c) => c.exitState !== 'left').map((c) => (
          <Link key={c.id} href={`/c/${c.id}`} className="card">
            <div className="row"><ClientMark client={c} /><h2 className="grow">{c.name}</h2>{c.exitState && <span className="badge" data-status="due"><i className="dot" />Leaving</span>}<span className="muted small">{c.folders.flatMap((f) => f.lists).reduce((n, l) => n + l.openTasks, 0)} open</span></div>
            <p className="muted">{c.scope || 'Monthly scope not set'}</p>
          </Link>
        ))}
      </div>
      {data?.some((c) => c.exitState === 'left') && (
        <details className="group">
          <summary><strong>Past clients</strong></summary>
          <div className="rows">{data.filter((c) => c.exitState === 'left').map((c) => <Link key={c.id} href={`/c/${c.id}?tab=history`}><ClientMark client={c} size="tiny" /><span className="grow">{c.name}</span></Link>)}</div>
        </details>
      )}
      {adding && (
        <Dialog title="Add client" onClose={() => setAdding(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              change.mutate(
                { path: 'clients', method: 'POST', body: Object.fromEntries(new FormData(e.currentTarget)) },
                { onSuccess: ({ id }) => router.push(`/c/${id}`) },
              );
            }}
          >
            <Field label="Name">{(id) => <input id={id} name="name" required maxLength={120} />}</Field>
            <Field label="Short code for task numbers, like IJ">{(id) => <input id={id} name="code" required pattern="[A-Za-z][A-Za-z0-9]{1,7}" title="2–8 letters or digits" />}</Field>
            <Field label="Monthly scope">{(id) => <input id={id} name="scope" maxLength={500} placeholder="10 posts + 1 article" />}</Field>
            <ErrorNote error={change.error} />
            <button className="primary" disabled={change.isPending}>Add client</button>
          </form>
        </Dialog>
      )}
    </>
  );
}
