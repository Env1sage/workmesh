'use client';
import { FileText, Paperclip, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useChange } from '@/lib/api';
import { fileSize } from '@/lib/format';
import { ErrorNote } from './ui';

interface Item { id: string; name: string; size: number; by: { name: string }; canOpen?: boolean; canRemove: boolean }

/** A list of files with an upload button. Large files are sent one at a time. */
export function Files({ label, items, path, upload, maxFiles, maxMb, add }: {
  label: string; items: Item[]; path: string; upload: string | null; maxFiles: number; maxMb: number; add: string;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<Error | null>(null);
  const change = useChange();
  if (!items.length && !upload) return null;
  const send = (files: File[]) => {
    const text =
      files.length > maxFiles ? `Add up to ${maxFiles} ${maxFiles === 1 ? 'file' : 'files'} at a time.`
      : files.some((f) => f.size > maxMb * 1024 * 1024) ? `Each file can be up to ${maxMb} MB.` : null;
    setProblem(text ? new Error(text) : null);
    if (text || !upload) return;
    const body = new FormData();
    for (const f of files) body.append('files', f);
    change.mutate({ path: upload, method: 'POST', body });
  };
  return (
    <div className="stack tight">
      {items.length > 0 && (
        <ul className="files" aria-label={label}>
          {items.map((r) => (
            <li key={r.id}>
              <FileText size={16} aria-hidden />
              {r.canOpen === false ? <span className="grow">{r.name}</span> : <a className="grow" href={`/api/v1/${path}/${r.id}`} download>{r.name}</a>}
              <span className="muted small" title={`Added by ${r.by.name}`}>{fileSize(r.size)}</span>
              {r.canRemove && <button className="icon small" aria-label={`Remove ${r.name}`} disabled={change.isPending} onClick={() => change.mutate({ path: `${path}/${r.id}`, method: 'DELETE' })}><X size={14} /></button>}
            </li>
          ))}
        </ul>
      )}
      {upload && (
        <div>
          <input ref={picker} type="file" hidden multiple={maxFiles > 1} aria-label={label} onChange={(e) => { if (e.target.files?.length) send([...e.target.files]); e.target.value = ''; }} />
          <button type="button" className="ghost" disabled={change.isPending} onClick={() => picker.current?.click()}><Paperclip size={14} aria-hidden />{change.isPending ? 'Working…' : add}</button>
        </div>
      )}
      <ErrorNote error={problem ?? change.error} />
    </div>
  );
}
