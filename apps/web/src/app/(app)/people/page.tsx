'use client';
import { canSetRole, ROLE_LABELS, ROLES, type PersonDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Dialog, ErrorNote, Field, PageHead, Skeleton } from '@/components/ui';
import { queries, useChange } from '@/lib/api';

export default function PeoplePage() {
  const me = useQuery(queries.me);
  const { data, error } = useQuery(queries.people);
  const [editing, setEditing] = useState<PersonDto | 'new' | null>(null);
  const viewer = me.data?.person.role;
  const manages = me.data?.can.managePeople;
  return (
    <>
      <PageHead title="People">{manages && <button className="primary" onClick={() => setEditing('new')}><Plus size={16} aria-hidden />Add person</button>}</PageHead>
      <ErrorNote error={error} />
      {!data && !error && <Skeleton />}
      {data && (
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th>{manages && <th><span className="sr">Edit</span></th>}</tr></thead>
          <tbody>
            {data.map((p) => (
              <tr key={p.id}>
                <td><span className="row"><Avatar person={p} />{p.name}</span></td>
                <td>{p.email ?? <span className="muted">No email, cannot sign in</span>}</td>
                <td>{ROLE_LABELS[p.role]}</td>
                <td><span className="badge" data-status={p.active ? 'done' : 'todo'}><i className="dot" />{p.active ? 'Active' : 'Inactive'}</span></td>
                {manages && <td>{viewer && canSetRole(viewer, p.role, p.role) && <button onClick={() => setEditing(p)}>Edit</button>}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && viewer && <PersonDialog person={editing === 'new' ? null : editing} roles={ROLES.filter((r) => canSetRole(viewer, null, r))} onClose={() => setEditing(null)} />}
    </>
  );
}

function PersonDialog({ person, roles, onClose }: { person: PersonDto | null; roles: readonly PersonDto['role'][]; onClose: () => void }) {
  const change = useChange();
  return (
    <Dialog title={person ? person.name : 'Add person'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const body = {
          name: form.get('name'), email: form.get('email') || null, role: form.get('role'),
          ...(person ? { active: form.get('active') === 'on' } : {}),
        };
        change.mutate({ path: person ? `people/${person.id}` : 'people', method: person ? 'PATCH' : 'POST', body }, { onSuccess: onClose });
      }}>
        <Field label="Name">{(id) => <input id={id} name="name" required maxLength={120} defaultValue={person?.name} />}</Field>
        <Field label="Work email">{(id) => <input id={id} name="email" type="email" defaultValue={person?.email ?? ''} />}</Field>
        <Field label="Role">{(id) => <select id={id} name="role" defaultValue={person?.role ?? 'employee'}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select>}</Field>
        {person && <label className="row"><input type="checkbox" name="active" defaultChecked={person.active} />Active (turning this off signs them out everywhere)</label>}
        <ErrorNote error={change.error} />
        <button className="primary" disabled={change.isPending}>{person ? 'Save' : 'Add person'}</button>
      </form>
    </Dialog>
  );
}
