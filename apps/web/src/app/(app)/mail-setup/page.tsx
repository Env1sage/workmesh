'use client';
import { canUseStaffPortal, type MailAdminDto, type MailboxAdminDto, type MailDomainDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Avatars, Dialog, Empty, ErrorNote, Field, PageHead, PeoplePicker, Skeleton, Time } from '@/components/ui';
import { queries, useChange } from '@/lib/api';
import { mailQueries } from '@/lib/mail';

export default function MailSetupPage() {
  const { data, error } = useQuery(mailQueries.admin);
  const [dialog, setDialog] = useState<'domain' | 'mailbox' | string | null>(null);
  const [handover, setHandover] = useState<{ address: string; password: string } | null>(null);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  const editing = data.mailboxes.find((b) => b.id === dialog);
  const close = () => setDialog(null);
  return (
    <>
      <PageHead title="Company mail">
        <button onClick={() => setDialog('domain')}><Plus size={16} aria-hidden />Add domain</button>
        {data.domains.length > 0 && <button className="primary" onClick={() => setDialog('mailbox')}><Plus size={16} aria-hidden />Add mail address</button>}
      </PageHead>
      {(!data.sending || !data.receiving) && (
        <div className="banner">
          <span>
            {!data.sending && !data.receiving ? 'Amazon SES is not connected yet, so only mail between colleagues works.' : !data.sending ? 'Amazon SES is not connected for sending yet.' : 'Receiving from outside is not connected yet.'}
            {' '}You can set up domains and addresses now. The hosting plan covers the Amazon steps.
          </span>
        </div>
      )}
      {data.domains.length === 0 && <Empty title="No domains yet">Add your domain, such as cranberrydesign.com, then create addresses on it for people and teams.</Empty>}

      {data.domains.length > 0 && (
        <section className="stack">
          <h2>Mail addresses</h2>
          {data.mailboxes.length === 0 ? <Empty title="No addresses yet">Give each person their own address, and add shared ones like hr@ for a team.</Empty> : (
            <table>
              <thead><tr><th>Address</th><th>Used by</th><th>Status</th><th><span className="sr">Edit</span></th></tr></thead>
              <tbody>
                {data.mailboxes.map((b) => (
                  <tr key={b.id}>
                    <td><strong>{b.addresses[0]}</strong><div className="muted small">{b.name}{b.addresses.length > 1 && `, also ${b.addresses.slice(1).join(', ')}`}</div></td>
                    <td>{b.owner ? <span className="row"><Avatars people={[b.owner]} />{b.owner.name}</span> : <span className="row"><Avatars people={b.members} /><span className="muted small">Shared</span></span>}</td>
                    <td><span className="badge" data-status={b.active && b.owner?.active !== false ? 'done' : 'todo'}><i className="dot" />{!b.active ? 'Off' : b.owner?.active === false ? 'Person has left' : 'Active'}</span></td>
                    <td className="number"><button className="small" onClick={() => setDialog(b.id)}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {data.domains.map((d) => <Domain key={d.id} domain={d} isEmpty={!data.mailboxes.some((b) => b.addresses.some((a) => a.endsWith(`@${d.name}`)))} />)}

      {dialog === 'domain' && <DomainDialog onClose={close} />}
      {dialog === 'mailbox' && <MailboxDialog admin={data} onClose={close} onPassword={setHandover} />}
      {editing && <EditDialog key={editing.id} box={editing} domains={data.domains} onClose={close} onPassword={(p) => { close(); setHandover(p); }} />}
      {handover && <PasswordDialog {...handover} onClose={() => setHandover(null)} />}
    </>
  );
}

const CopyButton = ({ text, label }: { text: string; label: string }) => {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="icon small" aria-label={`Copy ${label}`} title="Copy" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? <Check size={14} /> : <Copy size={14} />}</button>;
};

function Domain({ domain, isEmpty }: { domain: MailDomainDto; isEmpty: boolean }) {
  const change = useChange();
  return (
    <section className="stack">
      <div className="row between wrap">
        <div className="row wrap"><h2>{domain.name}</h2><span className="badge" data-status={domain.connected ? 'done' : 'due'}><i className="dot" />{domain.connected ? 'Connected' : 'Records needed'}</span>{domain.checkedAt && <span className="muted small">checked <Time at={domain.checkedAt} /></span>}</div>
        <div className="row">
          <button disabled={change.isPending} onClick={() => change.mutate({ path: `mail/admin/domains/${domain.id}/check`, method: 'POST' })}><RefreshCw size={14} aria-hidden />{change.isPending ? 'Checking…' : 'Check now'}</button>
          {isEmpty && <button className="icon" aria-label={`Remove ${domain.name}`} disabled={change.isPending} onClick={() => change.mutate({ path: `mail/admin/domains/${domain.id}`, method: 'DELETE' })}><Trash2 size={16} /></button>}
        </div>
      </div>
      <ErrorNote error={change.error} />
      <p className="muted">Add these where the domain’s DNS is managed. The last one moves all mail for {domain.name} to WorkMesh, so create everyone’s address first.</p>
      <table>
        <thead><tr><th>Type</th><th>Name</th><th>Value</th><th>What it does</th><th>Found</th></tr></thead>
        <tbody>
          {domain.records.map((r) => (
            <tr key={`${r.type}${r.host}`}>
              <td>{r.type}</td>
              <td><span className="row"><code>{r.host}</code><CopyButton text={r.host} label="name" /></span></td>
              <td><span className="row"><code>{r.value}</code><CopyButton text={r.value} label="value" /></span></td>
              <td className="muted">{r.purpose}</td>
              <td>{r.ok === null ? <span className="muted">Not checked</span> : <span className="badge" data-status={r.ok ? 'done' : 'due'}><i className="dot" />{r.ok ? 'Yes' : 'Not yet'}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function DomainDialog({ onClose }: { onClose: () => void }) {
  const change = useChange();
  return (
    <Dialog title="Add domain" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); change.mutate({ path: 'mail/admin/domains', method: 'POST', body: Object.fromEntries(new FormData(e.currentTarget)) }, { onSuccess: onClose }); }}>
        <Field label="Domain" hint="Adding it here changes nothing yet. Mail moves only when you change its DNS.">{(id) => <input id={id} name="name" required placeholder="cranberrydesign.com" />}</Field>
        <ErrorNote error={change.error} />
        <button className="primary" disabled={change.isPending}>Add domain</button>
      </form>
    </Dialog>
  );
}

const AddressFields = ({ domains, value }: { domains: MailDomainDto[]; value?: string }) => (
  <Field label="Address">
    {(id) => <div className="row"><input key={value} id={id} name="local" required maxLength={64} className="grow" defaultValue={value} placeholder="name" /><span>@</span><select name="domainId" aria-label="Domain">{domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>}
  </Field>
);

function MailboxDialog({ admin, onClose, onPassword }: { admin: MailAdminDto; onClose: () => void; onPassword: (p: { address: string; password: string }) => void }) {
  const people = useQuery(queries.people);
  const [kind, setKind] = useState<'person' | 'shared'>('person');
  const [ownerId, setOwnerId] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const change = useChange<{ password: string | null }>();
  const staff = (people.data ?? []).filter((p) => p.active && canUseStaffPortal(p.role));
  const free = staff.filter((p) => !admin.mailboxes.some((b) => b.owner?.id === p.id));
  const owner = staff.find((p) => p.id === ownerId);
  return (
    <Dialog title="Add mail address" onClose={onClose}>
      <div className="tabs" role="group" aria-label="Kind">
        <button aria-pressed={kind === 'person'} onClick={() => setKind('person')}>For one person</button>
        <button aria-pressed={kind === 'shared'} onClick={() => setKind('shared')}>Shared by a team</button>
      </div>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const address = `${String(form.get('local')).trim().toLowerCase()}@${admin.domains.find((d) => d.id === form.get('domainId'))?.name}`;
        change.mutate(
          { path: 'mail/admin/boxes', method: 'POST', body: { ...Object.fromEntries(form), ...(kind === 'person' ? { ownerId, name: owner?.name } : { memberIds }) } },
          { onSuccess: ({ password }) => { onClose(); if (password) onPassword({ address, password }); } },
        );
      }}>
        {kind === 'person' ? (
          <Field label="Person">{(id) => <select id={id} required value={ownerId} onChange={(e) => setOwnerId(e.target.value)}><option value="">Choose a person</option>{free.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</Field>
        ) : <Field label="Name people see">{(id) => <input id={id} name="name" required maxLength={120} placeholder="Cranberry HR" />}</Field>}
        <AddressFields domains={admin.domains} value={kind === 'person' ? owner?.name.split(' ')[0]!.toLowerCase().replace(/[^a-z0-9]/g, '') : undefined} />
        {kind === 'shared' && <Field label="Who can read and send">{() => <PeoplePicker options={staff} value={memberIds} onChange={setMemberIds} />}</Field>}
        <p className="muted small">{kind === 'person' ? 'You get a first password to hand over. They choose their own when they sign in.' : 'Everyone you pick sees this mailbox next to their own.'}</p>
        <ErrorNote error={change.error ?? people.error} />
        <button className="primary" disabled={change.isPending}>Create address</button>
      </form>
    </Dialog>
  );
}

function EditDialog({ box, domains, onClose, onPassword }: { box: MailboxAdminDto; domains: MailDomainDto[]; onClose: () => void; onPassword: (p: { address: string; password: string }) => void }) {
  const people = useQuery(queries.people);
  const change = useChange();
  const reset = useChange<{ password: string }>();
  const [memberIds, setMemberIds] = useState(box.members.map((m) => m.id));
  const path = `mail/admin/boxes/${box.id}`;
  const hasLeft = box.owner?.active === false;
  const staff = (people.data ?? []).filter((p) => p.active && canUseStaffPortal(p.role));
  return (
    <Dialog title={box.addresses[0]!} onClose={onClose}>
      <ErrorNote error={change.error ?? reset.error ?? people.error} />
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        change.mutate({ path, method: 'PATCH', body: { name: new FormData(e.currentTarget).get('name'), ...(!box.owner || hasLeft ? { memberIds } : {}), ...(hasLeft && memberIds.length ? { shared: true } : {}) } }, { onSuccess: onClose });
      }}>
        <Field label="Name people see">{(id) => <input id={id} name="name" required maxLength={120} defaultValue={box.name} />}</Field>
        {(!box.owner || hasLeft) && <Field label={hasLeft ? `${box.owner!.name} has left. Who should take over this mailbox?` : 'Who can read and send'}>{() => <PeoplePicker options={staff} value={memberIds} onChange={setMemberIds} />}</Field>}
        <button className="primary" disabled={change.isPending || (hasLeft && !memberIds.length)}>Save</button>
      </form>
      <section className="stack tight">
        <h3>Aliases</h3>
        <p className="muted small">Mail to these arrives in the same mailbox.</p>
        {box.addresses.slice(1).map((a) => <div key={a} className="row"><span className="grow">{a}</span><button className="icon small" aria-label={`Remove ${a}`} disabled={change.isPending} onClick={() => change.mutate({ path: `${path}/addresses/${encodeURIComponent(a)}`, method: 'DELETE' })}><X size={14} /></button></div>)}
        <form className="stack tight" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; change.mutate({ path: `${path}/addresses`, method: 'POST', body: Object.fromEntries(new FormData(form)) }, { onSuccess: () => form.reset() }); }}>
          <AddressFields domains={domains} /><div><button disabled={change.isPending}>Add alias</button></div>
        </form>
      </section>
      <div className="row wrap">
        {box.owner?.active && <button disabled={reset.isPending} onClick={() => reset.mutate({ path: `${path}/password`, method: 'POST' }, { onSuccess: ({ password }) => onPassword({ address: box.addresses[0]!, password }) })}><KeyRound size={14} aria-hidden />New password</button>}
        <button className={box.active ? 'danger' : ''} disabled={change.isPending} onClick={() => change.mutate({ path, method: 'PATCH', body: { active: !box.active } })}>{box.active ? 'Turn off this address' : 'Turn on again'}</button>
      </div>
    </Dialog>
  );
}

const PasswordDialog = ({ address, password, onClose }: { address: string; password: string; onClose: () => void }) => (
  <Dialog title="Hand this over now" onClose={onClose}>
    <p>This password is shown once. Give it to the person directly, not by email or chat.</p>
    <dl className="facts" style={{ margin: 0 }}><dt>Mail address</dt><dd>{address}</dd><dt>Password</dt><dd className="row"><code style={{ fontSize: 16 }}>{password}</code><CopyButton text={password} label="password" /></dd></dl>
    <p className="muted">They sign in to WorkMesh with these, and are asked to choose their own password straight away.</p>
    <button className="primary" onClick={onClose}>Done</button>
  </Dialog>
);
