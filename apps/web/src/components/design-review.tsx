'use client';
import { isChangeRequest, MAX_DESIGN_FILES, MAX_DESIGN_MB, type Status, type TaskDetailDto, type TaskEventDto } from '@workmesh/contracts';
import { ExternalLink, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useChange } from '@/lib/api';
import { MentionBox, MentionText } from './mentions';
import { ErrorNote, Field, Time } from './ui';

interface Spot { fileId: string; x: number; y: number }

export function decisionLabel({ detail }: TaskEventDto) {
  const from = detail.from as Status;
  const to = detail.to as Status;
  if (detail.byClient) return to === 'ready' ? 'approved this in the client portal' : 'requested changes in the client portal';
  if (isChangeRequest(from, to)) return from === 'client_review' ? 'recorded changes from the client' : 'requested changes';
  if (from === 'senior_review') return 'approved this as senior reviewer';
  if (from === 'account_review') return 'approved this';
  if (from === 'client_review') return 'recorded the client’s approval';
  return null;
}

export function DesignReview({ task }: { task: TaskDetailDto }) {
  const [chosenVersion, setChosenVersion] = useState<number | null>(null);
  const [chosenFile, setChosenFile] = useState<string | null>(null);
  const [draft, setDraft] = useState<Spot | null>(null);
  const [tooBig, setTooBig] = useState<Error | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const upload = useChange<{ version: number }>();
  const change = useChange();

  const design = task.designs.find((d) => d.version === chosenVersion) ?? task.designs[0];
  const file = design?.files.find((f) => f.id === chosenFile) ?? design?.files[0];
  const position = (fileId: string) => design?.files.findIndex((f) => f.id === fileId) ?? -1;
  const pins = task.comments
    .flatMap(({ pin, ...comment }) => (pin && position(pin.fileId) >= 0 ? [{ ...comment, ...pin }] : []))
    .map((pin, i) => ({ ...pin, number: i + 1 }));
  const decisions = task.events.filter((e) => e.type === 'task.moved' && e.detail.version === design?.version && decisionLabel(e));

  const show = (version: number | null, fileId: string | null = null) => {
    setChosenVersion(version);
    setChosenFile(fileId);
    setDraft(null);
  };
  const send = (list: FileList) => {
    const files = [...list];
    const problem =
      files.length > MAX_DESIGN_FILES ? `Upload up to ${MAX_DESIGN_FILES} images at a time.`
      : files.some((f) => f.size > MAX_DESIGN_MB * 1024 * 1024) ? `Each image can be up to ${MAX_DESIGN_MB} MB.` : null;
    setTooBig(problem ? new Error(problem) : null);
    if (problem) return;
    const body = new FormData();
    for (const f of files) body.append('files', f);
    upload.mutate({ path: `tasks/${task.id}/designs`, method: 'POST', body }, { onSuccess: () => show(null) });
  };

  return (
    <section className="stack" aria-label="Design">
      <div className="row wrap">
        <h3>Design</h3>
        {task.designs.length > 1 && (
          <div className="tabs wrap" role="group" aria-label="Version">
            {task.designs.map((d) => <button key={d.version} aria-pressed={d === design} onClick={() => show(d.version)}>v{d.version}</button>)}
          </div>
        )}
        <span className="grow" />
        {task.canChangeDesign && (
          <>
            <input
              ref={picker} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif" aria-label="Design images"
              onChange={(e) => { if (e.target.files?.length) send(e.target.files); e.target.value = ''; }}
            />
            {design && <button disabled={upload.isPending} onClick={() => picker.current?.click()}><Upload size={14} aria-hidden />{upload.isPending ? 'Uploading…' : 'Upload new version'}</button>}
          </>
        )}
      </div>
      <ErrorNote error={tooBig ?? upload.error ?? change.error} />

      {!design || !file ? (
        task.canChangeDesign ? (
          <button
            className="dropzone" disabled={upload.isPending} onClick={() => picker.current?.click()}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) send(e.dataTransfer.files); }}
          >
            <Upload size={20} aria-hidden /><span>{upload.isPending ? 'Uploading…' : 'Drop the design here, or click to choose'}</span>
            <span className="muted small">PNG, JPG, WebP or GIF, up to {MAX_DESIGN_FILES} images of {MAX_DESIGN_MB} MB each</span>
          </button>
        ) : <p className="muted">No design uploaded yet.</p>
      ) : (
        <>
          <p className="muted small">
            v{design.version} by {design.by.name} · <Time at={design.at} />
            {design !== task.designs[0] && <strong className="late"> · older version</strong>}
          </p>
          {design.files.length > 1 && (
            <div className="strip" role="group" aria-label="Images in this version">
              {design.files.map((f, i) => (
                <button key={f.id} aria-pressed={f === file} aria-label={`Image ${i + 1}`} onClick={() => show(design.version, f.id)}>
                  <img src={`/api/v1/designs/${f.id}`} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
          <div className="artboard">
            <div className="sheet-image">
              <img src={`/api/v1/designs/${file.id}`} alt={`${task.title}, version ${design.version}, image ${position(file.id) + 1}`} />
              <button
                className="canvas" aria-label="Pin a note to the design"
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  const typed = e.detail === 0;
                  setDraft({
                    fileId: file.id,
                    x: typed ? 0.5 : Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
                    y: typed ? 0.5 : Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)),
                  });
                }}
              />
              {pins.filter((p) => p.fileId === file.id).map((p) => (
                <a
                  key={p.id} href={`#pin-${p.id}`} className={p.resolved ? 'pin done' : 'pin'} title={p.body} aria-label={`Note ${p.number}: ${p.body}`}
                  style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                  onClick={(e) => { e.preventDefault(); document.getElementById(`pin-${p.id}`)?.focus(); }}
                >
                  {p.number}
                </a>
              ))}
              {draft?.fileId === file.id && <span className="pin draft" aria-hidden style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}>+</span>}
            </div>
          </div>
          <div className="row wrap small">
            <span className="muted grow">Click the design to pin a note.</span>
            <a className="design" href={`/api/v1/designs/${file.id}`} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden />Full size</a>
          </div>

          {draft && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const body = { body: new FormData(e.currentTarget).get('body'), pin: draft };
                change.mutate({ path: `tasks/${task.id}/comments`, method: 'POST', body }, { onSuccess: () => setDraft(null) });
              }}
            >
              <Field label={`Note ${pins.length + 1}`}>{(id) => <MentionBox key={`${draft.x},${draft.y}`} id={id} people={task.mentionable} autoFocus />}</Field>
              <div className="row">
                <button className="primary" disabled={change.isPending}>Pin note</button>
                <button type="button" onClick={() => setDraft(null)}>Cancel</button>
              </div>
            </form>
          )}

          {pins.length > 0 && (
            <ol className="pins">
              {pins.map((p) => (
                <li key={p.id} id={`pin-${p.id}`} tabIndex={-1}>
                  <button className={p.resolved ? 'pin done' : 'pin'} aria-label={`Show note ${p.number} on the design`} onClick={() => show(design.version, p.fileId)}>{p.number}</button>
                  <div className="grow">
                    <MentionText body={p.body} people={task.mentionable} />
                    <span className="muted small">{p.author.name} · <Time at={p.at} />{design.files.length > 1 && ` · image ${position(p.fileId) + 1}`}</span>
                  </div>
                  <label className="row small">
                    <input
                      type="checkbox" checked={p.resolved} disabled={!p.canResolve || change.isPending}
                      onChange={(e) => change.mutate({ path: `tasks/${task.id}/comments/${p.id}`, method: 'PATCH', body: { resolved: e.target.checked } })}
                    />
                    Done
                  </label>
                </li>
              ))}
            </ol>
          )}
          {decisions.map((e) => (
            <p key={e.id} className="small"><strong>{e.actor?.name ?? 'WorkMesh'}</strong> {decisionLabel(e)} · <Time at={e.at} /></p>
          ))}
        </>
      )}
    </section>
  );
}
