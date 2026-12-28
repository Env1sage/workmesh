'use client';
import type { ClientDto } from '@workmesh/contracts';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ClientMark } from './ui';

export interface Page { href: string; label: string }

export function Jump({ pages, clients, onClose }: { pages: Page[]; clients: ClientDto[]; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);

  const entries = [
    ...clients.map((c) => ({ href: `/c/${c.id}`, label: c.name, detail: 'Client', client: c })),
    ...pages.map((p) => ({ ...p, detail: 'Page', client: null })),
    ...clients.flatMap((c) => c.folders.flatMap((f) => f.lists.map((l) => ({ href: `/l/${l.id}`, label: `${c.name}, ${l.name}`, detail: f.name, client: c })))),
  ];
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = entries.filter((e) => words.every((w) => `${e.label} ${e.detail}`.toLowerCase().includes(w))).slice(0, 40);
  const go = (href: string) => { onClose(); router.push(href); };

  return (
    <dialog ref={ref} className="palette" aria-label="Go to" onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog-body">
        <div className="row">
          <Search size={18} aria-hidden style={{ marginLeft: 12 }} />
          <input
            className="grow" autoFocus placeholder="Go to a client, a month’s list or a page" aria-label="Go to" value={text}
            onChange={(e) => { setText(e.target.value); setActive(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setActive(Math.min(active + 1, found.length - 1));
              else if (e.key === 'ArrowUp') setActive(Math.max(active - 1, 0));
              else if (e.key === 'Enter' && found[active]) go(found[active].href);
              else return;
              e.preventDefault();
            }}
          />
        </div>
        <ul role="listbox">
          {found.map((e, i) => (
            <li key={e.href} role="presentation">
              <button role="option" aria-selected={i === active} ref={(el) => { if (i === active) el?.scrollIntoView({ block: 'nearest' }); }} onClick={() => go(e.href)}>
                {e.client && <ClientMark client={e.client} />}<span>{e.label}</span><span className="muted small" style={{ marginLeft: 'auto' }}>{e.detail}</span>
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="muted pad">Nothing matches “{text}”.</li>}
        </ul>
      </div>
    </dialog>
  );
}
