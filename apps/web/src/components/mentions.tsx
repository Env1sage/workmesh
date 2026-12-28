'use client';
import { splitMentions, type PersonRef } from '@workmesh/contracts';
import { useId, useRef, useState } from 'react';
import { Avatar } from './ui';

export const MentionText = ({ body, people }: { body: string; people: PersonRef[] }) => (
  <p className="prewrap">{splitMentions(body, people).map((part, i) => (part.mention ? <span key={i} className="mention">{part.text}</span> : part.text))}</p>
);

export function MentionBox({ id, people, placeholder, autoFocus, rows = 2 }: { id?: string; people: PersonRef[]; placeholder?: string; autoFocus?: boolean; rows?: number }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const matches = typed === null ? [] : people.filter((p) => p.name.toLowerCase().startsWith(typed.toLowerCase())).slice(0, 6);

  const look = () => {
    const { value, selectionStart } = box.current!;
    const found = /(?:^|[\s(])@([^\n@]{0,40})$/.exec(value.slice(0, selectionStart));
    setTyped(found ? found[1]! : null);
    setActive(0);
  };
  const pick = (person: PersonRef) => {
    const { selectionStart } = box.current!;
    box.current!.setRangeText(`@${person.name} `, selectionStart - typed!.length - 1, selectionStart, 'end');
    setTyped(null);
    box.current!.focus();
  };

  return (
    <div className="composer">
      {matches.length > 0 && (
        <div className="suggest" role="listbox" id={listId} aria-label="People to mention">
          {matches.map((p, i) => (
            <button key={p.id} type="button" role="option" id={`${listId}-${i}`} aria-selected={i === active} tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); pick(p); }}>
              <Avatar person={p} />{p.name}
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={box} id={id} name="body" rows={rows} required maxLength={5000} autoFocus={autoFocus} placeholder={placeholder}
        aria-label={id ? undefined : placeholder} aria-controls={matches.length ? listId : undefined}
        aria-activedescendant={matches.length ? `${listId}-${active}` : undefined}
        onInput={look} onClick={look} onBlur={() => setTyped(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); return; }
          if (!matches.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setActive((active + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
          else if (e.key === 'Enter' || e.key === 'Tab') pick(matches[active]!);
          else if (e.key === 'Escape') setTyped(null);
          else return;
          e.preventDefault();
        }}
      />
    </div>
  );
}
