'use client';
import { type MailboxDto, type MailFolder, type MailMessageDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Archive, ArrowLeft, Download, Forward, Inbox, MailWarning, Reply, ReplyAll, RotateCw, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useChange } from '@/lib/api';
import { fileSize } from '@/lib/format';
import { draftFrom, mailQueries, who, type Draft } from '@/lib/mail';
import { Avatar, ErrorNote, Skeleton, Time } from './ui';

/** Shows a stranger's HTML. The frame runs no scripts, and loads nothing from the internet until asked. */
function MailHtml({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [images, setImages] = useState(false);
  const hasRemote = /(?:src|background)\s*=\s*["']?\s*https?:|url\(\s*["']?https?:/i.test(html);
  const policy = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:${images ? ' https:' : ''}`;
  const page = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><base target="_blank"><style>body{margin:0;font:14px/1.5 system-ui,sans-serif;color:#1f1a26;overflow-wrap:anywhere}img{max-width:100%;height:auto}${images ? '' : 'img[src^="http" i]{display:none}'}</style></head><body>${html}</body></html>`;
  return (
    <>
      {hasRemote && !images && <div className="row wrap small"><span className="muted">Pictures are hidden, so the sender cannot tell you opened this.</span><button className="small" onClick={() => setImages(true)}>Show pictures</button></div>}
      <iframe
        ref={frame} title="Email" className="mail-html" srcDoc={page} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        onLoad={() => { const doc = frame.current?.contentDocument; if (frame.current && doc) frame.current.style.height = `${doc.documentElement.scrollHeight + 8}px`; }}
      />
    </>
  );
}

function Message({ message, startOpen, onRetry, retrying }: { message: MailMessageDto; startOpen: boolean; onRetry: () => void; retrying: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const everyone = [...message.to, ...message.cc].map(who).join(', ');
  return (
    <li className="card">
      <button className="mail-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Avatar person={{ id: message.from.address, name: who(message.from) }} />
        <span className="grow">
          <strong>{who(message.from)}</strong>
          <span className="muted small one-line">{open ? `${message.from.address} to ${everyone || 'hidden recipients'}${message.bcc.length ? `, hidden: ${message.bcc.map(who).join(', ')}` : ''}` : message.text.slice(0, 120)}</span>
        </span>
        <Time at={message.at} />
      </button>
      {message.warning && (
        <div className="banner"><MailWarning size={16} aria-hidden /><span className="grow">{message.warning}</span>
          {message.status === 'failed' && <button disabled={retrying} onClick={onRetry}><RotateCw size={14} aria-hidden />Try again</button>}
        </div>
      )}
      {message.status === 'sending' && <p className="muted small">Not confirmed as sent yet.</p>}
      {open && (message.html ? <MailHtml html={message.html} /> : <p className="prewrap">{message.text || <span className="muted">This email has no text.</span>}</p>)}
      {open && message.files.length > 0 && (
        <ul className="row wrap" aria-label="Attachments">
          {message.files.map((f) => <li key={f.id}><a className="button" href={`/api/v1/mail/files/${f.id}`} download><Download size={14} aria-hidden />{f.name}<span className="muted small">{fileSize(f.size)}</span></a></li>)}
        </ul>
      )}
    </li>
  );
}

export function MailReader({ box, threadId, folder, onBack, onCompose }: {
  box: MailboxDto; threadId: string; folder: MailFolder; onBack: () => void; onCompose: (draft: Draft) => void;
}) {
  const { data, error } = useQuery(mailQueries.thread(box.id, threadId));
  const change = useChange();
  const { mutate: markRead } = useChange();
  const path = `mail/boxes/${box.id}/threads/${threadId}`;
  const newest = data?.at(-1)?.id;
  useEffect(() => { if (newest) markRead({ path, method: 'PATCH', body: { read: true } }); }, [newest, path, markRead]);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  const inFolder = folder === 'trash' || folder === 'spam' ? data.filter((m) => m.folder === folder) : data.filter((m) => m.folder !== 'trash' && m.folder !== 'spam');
  const messages = inFolder.length ? inFolder : data;
  const last = messages.at(-1)!;
  const move = (to: MailFolder) => change.mutate({ path, method: 'PATCH', body: { folder: to } }, { onSuccess: onBack });
  const write = (kind: 'reply' | 'all' | 'forward') => onCompose(draftFrom(kind, box, last));
  return (
    <div className="stack">
      <div className="row wrap">
        <button className="icon" aria-label="Back to the list" onClick={onBack}><ArrowLeft size={18} /></button>
        <span className="grow" />
        {folder === 'inbox' && <button onClick={() => move('archive')}><Archive size={16} aria-hidden />Archive</button>}
        {folder === 'inbox' && <button onClick={() => move('spam')}>Spam</button>}
        {folder !== 'inbox' && folder !== 'sent' && <button onClick={() => move('inbox')}><Inbox size={16} aria-hidden />Move to inbox</button>}
        {folder === 'trash'
          ? <button className="danger" onClick={() => change.mutate({ path, method: 'DELETE' }, { onSuccess: onBack })}><Trash2 size={16} aria-hidden />Delete for good</button>
          : <button onClick={() => move('trash')}><Trash2 size={16} aria-hidden />Bin</button>}
      </div>
      <h1 style={{ fontSize: 24 }}>{messages[0]!.subject || '(no subject)'}</h1>
      <ErrorNote error={change.error} />
      <ol className="stack">
        {messages.map((m, i) => (
          <Message key={m.id} message={m} startOpen={i === messages.length - 1} retrying={change.isPending} onRetry={() => change.mutate({ path: `mail/messages/${m.id}/retry`, method: 'POST' })} />
        ))}
      </ol>
      <div className="row wrap">
        <button className="primary" onClick={() => write('reply')}><Reply size={16} aria-hidden />Reply</button>
        {last.to.length + last.cc.length > 1 && <button onClick={() => write('all')}><ReplyAll size={16} aria-hidden />Reply to all</button>}
        <button onClick={() => write('forward')}><Forward size={16} aria-hidden />Forward</button>
      </div>
    </div>
  );
}
