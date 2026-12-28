'use client';
import { HISTORY_KINDS, type ClientDetailDto, type ClientHistoryDto, type HistoryKind } from '@workmesh/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { activityAbout, activityLabel } from '@/lib/activity';
import { api } from '@/lib/api';
import { Empty, ErrorNote, Skeleton, Time } from './ui';

const KIND_LABELS: Record<HistoryKind, string> = { tasks: 'Tasks', approvals: 'Reviews and approvals', payments: 'Payments' };

export function History({ client }: { client: ClientDetailDto }) {
  const [kind, setKind] = useState<HistoryKind | ''>('');
  const { data, error, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['history', client.id, kind], initialPageParam: '',
    queryFn: ({ pageParam }) => api<ClientHistoryDto>(`clients/${client.id}/history?${new URLSearchParams({ kind, ...(pageParam ? { before: pageParam } : {}) })}`),
    getNextPageParam: (last) => (last.more ? last.events.at(-1)?.at : undefined),
  });
  const events = data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <>
      <div className="tabs" role="group" aria-label="Show">
        <button aria-pressed={!kind} onClick={() => setKind('')}>Everything</button>
        {HISTORY_KINDS.filter((k) => k !== 'payments' || client.seesMoney).map((k) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND_LABELS[k]}</button>)}
      </div>
      <ErrorNote error={error} />
      {!data && !error && <Skeleton />}
      {data && events.length === 0 && <Empty title="Nothing here yet" />}
      {events.length > 0 && (
        <table>
          <thead><tr><th>Who</th><th>What</th><th>About</th><th>When</th></tr></thead>
          <tbody>{events.map((e) => <tr key={e.id}><td>{e.actor?.name ?? 'WorkMesh'}</td><td>{activityLabel(e)}</td><td>{activityAbout(e)}</td><td><Time at={e.at} /></td></tr>)}</tbody>
        </table>
      )}
      {hasNextPage && <div><button disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>Show older</button></div>}
    </>
  );
}
