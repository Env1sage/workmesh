'use client';
import { AGENCY_NAME, formatMoney, PLATFORM_LABELS, PORTAL_STATUS_LABELS, type PortalDto, type PortalPostDto, type PortalStatus } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Download, Lock, LockOpen, LogOut } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Mark } from '@/components/brand';
import { signOut } from '@/components/shell';
import { Dialog, Empty, ErrorNote, Field, InvoiceBadge, Skeleton, Time } from '@/components/ui';
import { ApiError, queries, RETURN_TO, useChange } from '@/lib/api';
import { dayLabel, fileSize, formatDay, monthLabel } from '@/lib/format';

const BADGE: Record<PortalStatus, string> = {
  planned: 'todo', in_progress: 'in_progress', waiting: 'account_review', approved: 'ready', scheduled: 'scheduled', published: 'published',
};

const Status = ({ status }: { status: PortalStatus }) => (
  <span className="badge" data-status={BADGE[status]}><i className="dot" />{PORTAL_STATUS_LABELS[status]}</span>
);

const plan = (post: PortalPostDto) => [post.platform && PLATFORM_LABELS[post.platform], post.publishDate && `Planned for ${dayLabel(post.publishDate)}`].filter(Boolean).join(' · ');

const monthOf = (post: PortalPostDto) => (post.publishDate ? monthLabel(post.publishDate.slice(0, 7)) : 'No date yet');

export default function PortalPage() {
  const router = useRouter();
  const openId = useSearchParams().get('post');
  const me = useQuery(queries.me);
  const isClient = me.data?.person.role === 'client';
  const portal = useQuery({ ...queries.portal, enabled: isClient });
  const error = me.error ?? portal.error;
  const signedOut = error instanceof ApiError && error.status === 401;
  const isStaff = !!me.data && !isClient;
  useEffect(() => {
    if (signedOut) {
      localStorage.setItem(RETURN_TO, location.pathname + location.search);
      router.replace('/sign-in');
    } else if (isStaff) router.replace('/');
  }, [signedOut, isStaff, router]);

  if (error && !signedOut) return <main className="center"><ErrorNote error={error} /></main>;
  if (!portal.data) return <main className="center"><Skeleton /></main>;

  const { client, person, posts, invoices, finals, onlyDues } = portal.data;
  const waiting = posts.filter((p) => p.status === 'waiting');
  const months = Map.groupBy(posts, monthOf);
  const show = (id: string | null) => router.push(id ? `/portal?post=${id}` : '/portal', { scroll: false });
  const open = posts.find((p) => p.id === openId);

  return (
    <>
      <header className="portal-head">
        <div className="row">
          <strong className="grow logo"><Mark />{AGENCY_NAME}</strong>
          <span className="muted small">{person.name}</span>
          <button className="icon" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={16} /></button>
        </div>
      </header>
      <main className="content portal">
        <header>
          <h1>{client.name}</h1>
          <p className="muted">{onlyDues ? 'Your files and calendar open again once these invoices are paid.' : waiting.length ? `${waiting.length} ${waiting.length === 1 ? 'design needs' : 'designs need'} your approval.` : 'You are all caught up. We email you when a design is ready.'}</p>
        </header>
        {waiting.length > 0 && (
            <div className="cards">
              {waiting.map((p) => (
                <div key={p.id} className="card">
                  {p.design?.files[0] && <img className="cover" src={`/api/v1/portal/designs/${p.design.files[0].id}?cover`} alt="" loading="lazy" />}
                  <strong>{p.title}</strong>
                  <span className="muted small">{plan(p)}</span>
                  <button className="primary" onClick={() => show(p.id)}>Review<ArrowRight size={14} aria-hidden /></button>
                </div>
              ))}
            </div>
          )}
        <Invoices invoices={invoices} />
        {!onlyDues && <><FinalFiles finals={finals} /><h2>Content calendar</h2></>}
        {!onlyDues && posts.length === 0 && <Empty title="No posts planned yet" />}
        {[...months].map(([month, items]) => (
          <section key={month} className="stack" aria-label={month}>
            <h3 className="month">{month}</h3>
            <table className="posts">
              <thead><tr><th>Date</th><th>Post</th><th>Platform</th><th>Status</th></tr></thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td>{p.publishDate ? dayLabel(p.publishDate) : <span className="muted">Not set</span>}</td>
                    <td><button className="link" onClick={() => show(p.id)}>{p.title}</button></td>
                    <td>{p.platform ? PLATFORM_LABELS[p.platform] : <span className="muted">Not set</span>}</td>
                    <td><Status status={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </main>
      {open && <Dialog title={open.title} onClose={() => show(null)} wide><Post key={`${open.id}:${open.version}`} post={open} /></Dialog>}
      {openId && !open && <Dialog title="Post not found" onClose={() => show(null)}><p>This post was moved or removed. Your account manager can help.</p></Dialog>}
    </>
  );
}

function Invoices({ invoices }: { invoices: PortalDto['invoices'] }) {
  const due = invoices.filter((i) => !i.paidOn).reduce((sum, i) => sum + i.amount, 0);
  return (
    <>
      <h2>Invoices</h2>
      {invoices.length === 0 ? <Empty title="No invoices yet" /> : (
        <>
          <p>{due ? <><strong>{formatMoney(due)}</strong> to pay</> : 'Everything is paid. Thank you.'}</p>
          <table className="dues">
            <thead><tr><th>Invoice</th><th>For</th><th className="number">Amount</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td>{i.number}<div className="muted small on-phone">{monthLabel(i.month)}</div></td><td>{monthLabel(i.month)}</td><td className="number">{formatMoney(i.amount)}</td>
                  <td>{formatDay(i.dueOn, { day: 'numeric', month: 'short', year: 'numeric' })}</td><td><InvoiceBadge invoice={i} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

function FinalFiles({ finals }: { finals: PortalDto['finals'] }) {
  return (
    <>
      <h2>Final files</h2>
      {finals.length === 0 && <Empty title="No final files yet">Designs you approve show here.</Empty>}
      {finals.map(({ month, unlocked, posts }) => (
        <details key={month} className="group card">
          <summary>
            {unlocked ? <LockOpen size={16} aria-hidden /> : <Lock size={16} aria-hidden />}
            <strong>{monthLabel(month)}</strong>
            <span className="muted small">{posts.length} {posts.length === 1 ? 'design' : 'designs'} · {unlocked ? 'ready to download' : 'locked until this month is paid'}</span>
          </summary>
          <ul className="finals">
            {posts.map((p) => (
              <li key={p.id} className="row wrap">
                <span className="grow">{p.title}</span>
                {unlocked && p.files.map((f, i) => (
                  <a key={f.id} className="button" href={`/api/v1/portal/files/${f.id}`} download>
                    <Download size={14} aria-hidden />{p.files.length > 1 ? `Image ${i + 1}` : 'Download'}
                  </a>
                ))}
                {unlocked && p.sources.map((f) => <a key={f.id} className="button" href={`/api/v1/portal/sources/${f.id}`} download><Download size={14} aria-hidden />{f.name}<span className="muted small">{fileSize(f.size)}</span></a>)}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </>
  );
}

function Post({ post }: { post: PortalPostDto }) {
  const [index, setIndex] = useState(0);
  const files = post.design?.files ?? [];
  const file = files[index];
  return (
    <div className="panel">
      <section className="stack">
        <div className="row wrap">
          <Status status={post.status} />
          <span className="muted small">
            {plan(post)}
          </span>
        </div>
        {files.length > 1 && (
          <div className="strip" role="group" aria-label="Images">
            {files.map((f, i) => (
              <button key={f.id} aria-pressed={i === index} aria-label={`Image ${i + 1}`} onClick={() => setIndex(i)}>
                <img src={`/api/v1/portal/designs/${f.id}`} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}
        {file ? (
          <>
            <div className="artboard"><div className="sheet-image"><img src={`/api/v1/portal/designs/${file.id}`} alt={`${post.title}, image ${index + 1} of ${files.length}`} /></div></div>
            <p className="muted small">Version {post.design?.version}. Watermarked preview.</p>
          </>
        ) : <Empty title="No design to show yet">{post.status === 'waiting' ? 'Please check the caption.' : 'It appears here when it is ready for you.'}</Empty>}
      </section>
      <section className="feed stack">
        {post.status === 'waiting' && <Decision post={post} />}
        {post.caption && <div><h4>Caption</h4><p className="prewrap">{post.caption}</p></div>}
        {post.brief && <div><h4>Brief</h4><p className="prewrap">{post.brief}</p></div>}
        {post.feedback.length > 0 && (
          <div>
            <h4>Your comments</h4>
            <ol>{post.feedback.map((f) => <li key={f.id} className="comment"><p className="prewrap">{f.body}</p><span className="muted small">{f.author} · <Time at={f.at} /></span></li>)}</ol>
          </div>
        )}
      </section>
    </div>
  );
}

function Decision({ post }: { post: PortalPostDto }) {
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const change = useChange();
  const decide = (approve: boolean) => {
    const needsNote = !approve && !note.trim();
    setMissing(needsNote);
    if (!needsNote) change.mutate({ path: `portal/posts/${post.id}/decision`, method: 'POST', body: { approve, note, version: post.version } });
  };
  return (
    <div className="stack">
      <Field label="Comment (needed if you want changes)">
        {(id) => <textarea id={id} rows={4} maxLength={5000} value={note} onChange={(e) => { setNote(e.target.value); setMissing(false); }} />}
      </Field>
      <ErrorNote error={missing ? new Error('Tell us what you would like changed.') : change.error} />
      <div className="row wrap">
        <button className="primary" disabled={change.isPending} onClick={() => decide(true)}>Approve</button>
        <button disabled={change.isPending} onClick={() => decide(false)}>Request changes</button>
      </div>
    </div>
  );
}
