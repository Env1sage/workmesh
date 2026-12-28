'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Empty, ErrorNote, PageHead, Skeleton, Time } from '@/components/ui';
import { activityAbout, activityLabel } from '@/lib/activity';
import { queries } from '@/lib/api';

export default function ActivityPage() {
  const [tab, setTab] = useState<'actions' | 'signIns'>('actions');
  return (
    <>
      <PageHead title="Activity log" />
      <div className="subnav" role="group" aria-label="Log">
        <button aria-pressed={tab === 'actions'} onClick={() => setTab('actions')}>Actions</button>
        <button aria-pressed={tab === 'signIns'} onClick={() => setTab('signIns')}>Sign-ins</button>
      </div>
      {tab === 'actions' ? <Actions /> : <SignIns />}
    </>
  );
}

function Actions() {
  const { data, error } = useQuery(queries.activity);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  if (!data.length) return <Empty title="No activity yet" />;
  return (
    <table>
      <thead><tr><th>Who</th><th>What</th><th>About</th><th>When</th></tr></thead>
      <tbody>
        {data.map((a) => (
          <tr key={a.id}><td>{a.actor?.name ?? 'WorkMesh'}</td><td>{activityLabel(a)}</td><td>{activityAbout(a)}</td><td><Time at={a.at} /></td></tr>
        ))}
      </tbody>
    </table>
  );
}

function browserName(agent: string) {
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Unknown browser';
  const system = /iPhone|iPad/.test(agent) ? 'iPhone or iPad' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}

function SignIns() {
  const { data, error } = useQuery(queries.signIns);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  if (!data.length) return <Empty title="No sign-ins yet" />;
  return (
    <table>
      <thead><tr><th>Who</th><th>Result</th><th>Device</th><th>Where</th><th>When</th></tr></thead>
      <tbody>
        {data.map((s) => (
          <tr key={s.id}>
            <td>{s.person?.name ?? s.address ?? <span className="muted">Unknown</span>}</td>
            <td><span className="badge" data-status={s.ok ? (s.newDevice ? 'due' : 'done') : 'overdue'}><i className="dot" />{s.ok ? (s.newDevice ? 'New device' : 'Signed in') : 'Failed'}</span></td>
            <td title={s.userAgent}>{browserName(s.userAgent)}</td>
            <td>{s.place ?? s.ip}</td>
            <td><Time at={s.at} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
