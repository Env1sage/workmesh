'use client';
import { MAX_MAIL_FILES, MAX_MAIL_MB, type MailboxDto, type MailStatus } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Paperclip, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useChange } from '@/lib/api';
import { fileSize } from '@/lib/format';
import { mailQueries, type Draft } from '@/lib/mail';
import { Dialog, ErrorNote, Field } from './ui';

const addresses = (text: string) => text.split(/[,;\s]+/).filter(Boolean);

function Recipients({ label, value, onChange, required }: { label: string; value: string; onChange: (value: string) => void; required?: boolean }) {
  const contacts = useQuery(mailQueries.contacts);
  const [active, setActive] = useState(false);
  const typed = value.split(/[,;]\s*/).at(-1)!.trim().toLowerCase();
  const chosen = new Set(addresses(value));
  const matches = active && typed ? (contacts.data ?? []).filter((c) => !chosen.has(c.address) && `${c.name} ${c.address}`.toLowerCase().includes(typed)).slice(0, 6) : [];
  return (
    <Field label={label}>
      {(id) => (
        <div className="composer">
          <input id={id} value={value} required={required} autoComplete="off" autoFocus={required && !value} onFocus={() => setActive(true)} onBlur={() => setActive(false)} onChange={(e) => onChange(e.target.value)} />
          {matches.length > 0 && (
            <div className="suggest below">
              {matches.map((c) => (
                <button key={c.address} type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); onChange(`${value.slice(0, value.length - value.split(/[,;]\s*/).at(-1)!.length)}${c.address}, `); }}>
                  {c.name}<span className="muted small">{c.address}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Field>
  );
}

export function Compose({ box, start, onClose }: { box: MailboxDto; start: Draft; onClose: () => void }) {
  const key = `workmesh:draft:${box.id}:${start.replyTo ?? (start.files.length || start.subject ? start.subject : 'new')}`;
  const [draft, setDraft] = useState<Draft>(() => {
    const saved = localStorage.getItem(key);
    return saved ? { ...start, ...(JSON.parse(saved) as Partial<Draft>) } : start;
  });
  const [from, setFrom] = useState(start.from);
  const [more, setMore] = useState(!!start.cc);
  const [uploads, setUploads] = useState<File[]>([]);
  const [problem, setProblem] = useState<Error | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const message = useRef<HTMLTextAreaElement>(null);
  const isReply = !!start.to;
  useEffect(() => {
    if (!isReply) return;
    message.current?.focus();
    message.current?.setSelectionRange(0, 0);
  }, [isReply]);
  const change = useChange<{ status: MailStatus }>();
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const { to, cc, bcc, subject, text } = draft;
  const isTouched = to !== start.to || cc !== start.cc || bcc !== start.bcc || subject !== start.subject || text !== start.text;
  useEffect(() => { if (isTouched) localStorage.setItem(key, JSON.stringify({ to, cc, bcc, subject, text })); }, [key, isTouched, to, cc, bcc, subject, text]);
  const done = () => { localStorage.removeItem(key); onClose(); };

  const send = () => {
    const lists = { to: addresses(to), cc: addresses(cc), bcc: addresses(bcc) };
    const wrong = Object.values(lists).flat().find((a) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a));
    const size = [...uploads, ...draft.files].reduce((sum, f) => sum + f.size, 0);
    const mistake = wrong ? `“${wrong}” is not an email address.`
      : uploads.length > MAX_MAIL_FILES ? `Attach up to ${MAX_MAIL_FILES} files.`
      : size > MAX_MAIL_MB * 1024 * 1024 ? `Attachments can be up to ${MAX_MAIL_MB} MB together. Share a Drive link for bigger files.` : null;
    setProblem(mistake ? new Error(mistake) : null);
    if (mistake) return;
    const body = new FormData();
    body.append('message', JSON.stringify({ from, ...lists, subject, text, replyTo: draft.replyTo, fileIds: draft.files.map((f) => f.id) }));
    for (const f of uploads) body.append('files', f);
    change.mutate({ path: `mail/boxes/${box.id}/messages`, method: 'POST', body }, {
      onSuccess: ({ status }) => (status === 'failed' ? setProblem(new Error('This email could not be sent. It is saved in Sent, where you can try again.')) : done()),
    });
  };

  return (
    <Dialog title={start.replyTo ? 'Reply' : 'New email'} onClose={onClose} wide>
      <form className="card" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {box.aliases.length > 0 && (
          <Field label="From">{(id) => <select id={id} value={from} onChange={(e) => setFrom(e.target.value)}>{[box.address, ...box.aliases].map((a) => <option key={a}>{a}</option>)}</select>}</Field>
        )}
        <Recipients label="To" value={to} required onChange={(value) => set({ to: value })} />
        {more ? (
          <div className="grid2">
            <Recipients label="Copy (Cc)" value={cc} onChange={(value) => set({ cc: value })} />
            <Recipients label="Hidden copy (Bcc)" value={bcc} onChange={(value) => set({ bcc: value })} />
          </div>
        ) : <div><button type="button" className="ghost small" onClick={() => setMore(true)}>Add Cc or Bcc</button></div>}
        <Field label="Subject">{(id) => <input id={id} value={subject} maxLength={500} onChange={(e) => set({ subject: e.target.value })} />}</Field>
        <Field label="Message">{(id) => (
          <textarea
            id={id} ref={message} className="tall" value={text} maxLength={200_000}
            onChange={(e) => set({ text: e.target.value })}
          />
        )}</Field>
        {uploads.length + draft.files.length > 0 && (
          <ul className="files">
            {draft.files.map((f) => <li key={f.id}><span className="grow">{f.name}</span><span className="muted small">{fileSize(f.size)}</span><button type="button" className="icon small" aria-label={`Remove ${f.name}`} onClick={() => set({ files: draft.files.filter((x) => x !== f) })}><X size={14} /></button></li>)}
            {uploads.map((f, i) => <li key={`${f.name}${i}`}><span className="grow">{f.name}</span><span className="muted small">{fileSize(f.size)}</span><button type="button" className="icon small" aria-label={`Remove ${f.name}`} onClick={() => setUploads(uploads.filter((x) => x !== f))}><X size={14} /></button></li>)}
          </ul>
        )}
        <ErrorNote error={problem ?? change.error} />
        <div className="row wrap">
          <button className="primary" disabled={change.isPending}><Send size={16} aria-hidden />{change.isPending ? 'Sending…' : 'Send'}</button>
          <input ref={picker} type="file" hidden multiple aria-label="Attachments" onChange={(e) => { setUploads([...uploads, ...(e.target.files ?? [])]); e.target.value = ''; }} />
          <button type="button" onClick={() => picker.current?.click()}><Paperclip size={16} aria-hidden />Attach files</button>
          <span className="grow" />
          <button type="button" className="ghost" onClick={done}>Discard</button>
        </div>
      </form>
    </Dialog>
  );
}
