'use client';
import { ROLE_LABELS, type TeamDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Dialog, ErrorNote, PageHead, Skeleton } from '@/components/ui';
import { queries, useChange } from '@/lib/api';

export default function TeamsPage() {
  const me = useQuery(queries.me);
  const { data, error } = useQuery(queries.teams);
  const [editingId, setEditingId] = useState<string | null>(null);
  const change = useChange();
  const founders = data?.find((t) => t.isFounders);
  const editing = data?.find((t) => t.id === editingId);
  const card = (team: TeamDto) => (
    <section key={team.id} className={'card'}>
      <div className="row between">
        <h2>{team.name}</h2>
        {me.data?.can.manageTeams && !team.isFounders && <button className="icon" aria-label={`Edit ${team.name}`} onClick={() => setEditingId(team.id)}><Pencil size={14} /></button>}
      </div>
      {team.isFounders && <p className="muted small">Full view of the agency. Anyone with the Founder role is here.</p>}
      <ul className="members">
        {team.members.map((m) => (
          <li key={m.id} className="row"><Avatar person={m} /><span className="grow">{m.name}{!m.active && ' (inactive)'}</span><span className="muted small">{m.isHead ? 'Team head' : ROLE_LABELS[m.role]}</span></li>
        ))}
        {team.members.length === 0 && <li className="muted small">Nobody here yet</li>}
      </ul>
    </section>
  );
  return (
    <>
      <PageHead title="Teams" />
      <ErrorNote error={error} />
      {!data && !error && <Skeleton />}
      {founders && <div className="org-top">{card(founders)}</div>}
      <div className="org">{data?.filter((t) => !t.isFounders).map(card)}</div>
      {me.data?.can.manageTeams && (
        <form className="row" onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          change.mutate({ path: 'teams', method: 'POST', body: Object.fromEntries(new FormData(form)) }, { onSuccess: () => form.reset() });
        }}>
          <input name="name" required maxLength={120} placeholder="New team name" aria-label="New team name" /><button>Add team</button>
          <ErrorNote error={change.error} />
        </form>
      )}
      {editing && <TeamDialog team={editing} founder={me.data?.person.role === 'founder'} onClose={() => setEditingId(null)} />}
    </>
  );
}

function TeamDialog({ team, founder, onClose }: { team: TeamDto; founder: boolean; onClose: () => void }) {
  const people = useQuery(queries.people);
  const change = useChange();
  const path = (id: string) => `teams/${team.id}/members/${id}`;
  return (
    <Dialog title={team.name} onClose={onClose}>
      <ErrorNote error={change.error ?? people.error} />
      <ul className="members">
        {people.data?.filter((p) => p.active && p.role !== 'client').map((p) => {
          const member = team.members.find((m) => m.id === p.id);
          return (
            <li key={p.id} className="row">
              <label className="row grow">
                <input type="checkbox" checked={!!member} disabled={change.isPending}
                  onChange={(e) => change.mutate(e.target.checked ? { path: path(p.id), method: 'PUT', body: {} } : { path: path(p.id), method: 'DELETE' })} />
                {p.name}
              </label>
              {member && founder && p.role === 'head' && (
                <label className="row small">
                  <input type="checkbox" checked={member.isHead} disabled={change.isPending}
                    onChange={(e) => change.mutate({ path: path(p.id), method: 'PUT', body: { isHead: e.target.checked } })} />Team head
                </label>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted small">To name a head, first give them the Department head role on the People page.</p>
    </Dialog>
  );
}
