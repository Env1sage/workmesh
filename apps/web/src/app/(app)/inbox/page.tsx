'use client';
import { MAIL_FOLDER_LABELS, MAIL_FOLDERS, type MailboxDto, type ThreadDto } from '@workmesh/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Archive, Inbox, Paperclip, PenLine, Send, Settings, ShieldAlert, Star, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Compose } from '@/components/compose';
import { MailReader } from '@/components/mail-reader';
import { PasswordForm } from '@/components/password';
import { ClientMark, Dialog, Empty, ErrorNote, Field, Skeleton, Time } from '@/components/ui';
import { queries, useChange } from '@/lib/api';
import { draftFrom, mailQueries, type Draft } from '@/lib/mail';

const ICONS = { inbox: Inbox, sent: Send, archive: Archive, spam: ShieldAlert, trash: Trash2 };
const NOTHING = {
  inbox: 'New mail shows here within a minute of arriving.', sent: 'Emails you send are kept here.', archive: 'Archived mail is kept here for good.',
  spam: 'Suspicious mail lands here.', trash: 'Binned mail is deleted for good after 30 days.',
};

export default function InboxPage() {
  const router = useRouter();
  const params = useSearchParams();
  const me = useQuery(queries.me);
  const boxes = useQuery(mailQueries.boxes);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [settings, setSettings] = useState(false);
  const box = boxes.data?.find((b) => b.id === params.get('box')) ?? boxes.data?.[0];
  const folder = MAIL_FOLDERS.find((f) => f === params.get('folder')) ?? 'inbox';
  const threadId = params.get('mail');
  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
    router.push(`/inbox?${next}`, { scroll: false });
  };
  if (!boxes.data) return boxes.error ? <ErrorNote error={boxes.error} /> : <Skeleton />;
  if (!box) {
    return (
      <Empty title="You don’t have a company mail address yet">
        {me.data?.can.manageMail ? <Link className="design" href="/mail-setup">Set up company mail</Link> : 'Ask a founder or your IT admin to give you one.'}
      </Empty>
    );
  }
  return (
    <div className={threadId ? 'mail reading' : 'mail'}>
      <aside className="mail-side">
        <button className="primary" onClick={() => setDraft(draftFrom('new', box))}><PenLine size={16} aria-hidden />New email</button>
        {boxes.data.length > 1 ? (
          <select aria-label="Mailbox" value={box.id} onChange={(e) => go({ box: e.target.value, mail: null, folder: null })}>
            {boxes.data.map((b) => <option key={b.id} value={b.id}>{b.address}{b.unread ? ` (${b.unread})` : ''}</option>)}
          </select>
        ) : <p className="muted small one-line" title={box.address}>{box.address}</p>}
        <nav className="mail-folders" aria-label="Folders">
          {MAIL_FOLDERS.map((f) => {
            const Icon = ICONS[f];
            return <button key={f} aria-pressed={f === folder} onClick={() => go({ folder: f, mail: null, page: null })}><Icon size={16} aria-hidden />{MAIL_FOLDER_LABELS[f]}{f === 'inbox' && box.unread > 0 && <strong className="small">{box.unread}</strong>}</button>;
          })}
        </nav>
        <button className="ghost" onClick={() => setSettings(true)}><Settings size={16} aria-hidden />Signature{box.personal && ' and password'}</button>
      </aside>
      <div className="mail-main">
        {threadId
          ? <MailReader key={threadId} box={box} threadId={threadId} folder={folder} onBack={() => go({ mail: null })} onCompose={setDraft} />
          : <Threads key={`${box.id}${folder}`} box={box} />}
      </div>
      {draft && <Compose key={`${draft.replyTo}${draft.subject}`} box={box} start={draft} onClose={() => setDraft(null)} />}
      {settings && <SettingsDialog box={box} hasPassword={box.personal && !!me.data?.hasPassword} onClose={() => setSettings(false)} />}
    </div>
  );
}

function Threads({ box }: { box: MailboxDto }) {
  const router = useRouter();
  const params = useSearchParams();
  const folder = MAIL_FOLDERS.find((f) => f === params.get('folder')) ?? 'inbox';
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const { data, error } = useQuery({ ...mailQueries.threads(box.id, folder, search, page), placeholderData: keepPreviousData });
  const change = useChange();
  const open = (t: ThreadDto) => { const next = new URLSearchParams(params); next.set('mail', t.id); router.push(`/inbox?${next}`, { scroll: false }); };
  return (
    <div className="stack">
      <div className="row between wrap">
        <h1>{MAIL_FOLDER_LABELS[folder]}</h1>
        <form className="row" onSubmit={(e) => { e.preventDefault(); setPage(0); setSearch(String(new FormData(e.currentTarget).get('q'))); }}>
          <input type="search" name="q" aria-label="Search mail" placeholder="Search, then Enter" onChange={(e) => { if (!e.target.value) { setPage(0); setSearch(''); } }} />
        </form>
      </div>
      <ErrorNote error={error ?? change.error} />
      {!data && !error && <Skeleton />}
      {data?.threads.length === 0 && <Empty title={search ? `Nothing matches “${search}”` : `${MAIL_FOLDER_LABELS[folder]} is empty`}>{search ? undefined : NOTHING[folder]}</Empty>}
      {!!data?.threads.length && (
        <ul className="threads">
          {data.threads.map((t) => (
            <li key={t.id} className={t.unread ? 'unread' : ''}>
              <button className="icon" aria-pressed={t.starred} aria-label={t.starred ? 'Remove star' : 'Star'} onClick={() => change.mutate({ path: `mail/boxes/${box.id}/threads/${t.id}`, method: 'PATCH', body: { starred: !t.starred } })}><Star size={16} /></button>
              <button className="thread" onClick={() => open(t)}>
                <span className="thread-people one-line">{t.people}{t.count > 1 && <span className="muted small"> {t.count}</span>}</span>
                <span className="grow one-line">{t.client && <ClientMark client={t.client} size="tiny" />} <span className="thread-subject">{t.subject}</span> <span className="muted">{t.snippet}</span></span>
                {t.failed && <span className="late small">Not sent</span>}
                {t.hasFiles && <Paperclip size={14} aria-label="Has attachments" />}
                <Time at={t.at} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {data && data.total > 50 && (
        <div className="row"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button><button disabled={(page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>Older</button><span className="muted small">{page * 50 + 1}–{Math.min((page + 1) * 50, data.total)} of {data.total}</span></div>
      )}
    </div>
  );
}

function SettingsDialog({ box, hasPassword, onClose }: { box: MailboxDto; hasPassword: boolean; onClose: () => void }) {
  const change = useChange();
  return (
    <Dialog title={box.address} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); change.mutate({ path: `mail/boxes/${box.id}/signature`, method: 'PUT', body: Object.fromEntries(new FormData(e.currentTarget)) }, { onSuccess: onClose }); }}>
        <Field label="Signature" hint="Added below every email you write from this mailbox.">{(id) => <textarea id={id} name="signature" rows={4} maxLength={2000} defaultValue={box.signature} />}</Field>
        <ErrorNote error={change.error} />
        <button className="primary" disabled={change.isPending}>Save signature</button>
      </form>
      {hasPassword && <details className="group"><summary><strong>Change password</strong></summary><PasswordForm onDone={onClose} /></details>}
    </Dialog>
  );
}
