'use client';
import { CURRENT_REPORTS, REPORT_LABELS, REPORTS, type Cell, type ReportColumn } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Download } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useTaskActions } from '@/components/task-actions';
import { Empty, ErrorNote, PageHead, Skeleton } from '@/components/ui';
import { queries } from '@/lib/api';
import { formatDay, today } from '@/lib/format';

const show = (cell: Cell, kind: ReportColumn['kind']) =>
  cell === null ? <span className="muted">None</span> : kind === 'date' ? formatDay(String(cell).slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }) : cell;
const compare = (a: Cell, b: Cell) =>
  a === null ? 1 : b === null ? -1 : typeof a === 'number' && typeof b === 'number' ? b - a : String(a).localeCompare(String(b));

export default function ReportsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { open } = useTaskActions();
  const [sort, setSort] = useState<number | null>(null);
  const name = REPORTS.find((r) => r === params.get('report')) ?? 'clients';
  const requested = params.get('month') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : today().slice(0, 7);
  const { data, error } = useQuery(queries.report(name, month));
  const go = (report: string, to = month) => { setSort(null); router.replace(`/reports?report=${report}&month=${to}`, { scroll: false }); };
  const rows = data && sort !== null ? data.rows.toSorted((a, b) => compare(a.cells[sort]!, b.cells[sort]!)) : data?.rows;
  return (
    <>
      <PageHead title="Reports">
        {(['xlsx', 'csv'] as const).map((format) => (
          <a key={format} className="button" href={`/api/v1/reports/${name}/file?month=${month}&format=${format}`} download><Download size={16} aria-hidden />{format === 'csv' ? 'CSV' : 'Excel'}</a>
        ))}
      </PageHead>
      <div className="subnav" role="group" aria-label="Report">
        {REPORTS.map((r) => <button key={r} aria-pressed={r === name} onClick={() => go(r)}>{REPORT_LABELS[r]}</button>)}
      </div>
      <div className="toolbar">
        {CURRENT_REPORTS.includes(name) ? <span className="muted">As of today</span> : (
          <input key={month} type="month" aria-label="Month" required pattern="\d{4}-\d{2}" placeholder="2027-01" defaultValue={month} onChange={(e) => { if (e.target.value && e.target.validity.valid) go(name, e.target.value); }} />
        )}
      </div>
      <ErrorNote error={error} />
      {!data && !error && <Skeleton />}
      {data && data.rows.length === 0 && <Empty title="Nothing to report">{CURRENT_REPORTS.includes(name) ? 'There is nothing here today.' : 'No work was planned for this month.'}</Empty>}
      {data && rows && rows.length > 0 && (
        <table>
          <thead>
            <tr>{data.columns.map((c, i) => (
              <th key={c.label} className={c.kind === 'number' ? 'number' : ''} aria-sort={sort === i ? (c.kind === 'number' ? 'descending' : 'ascending') : 'none'}>
                <button className="ghost sort" onClick={() => setSort(i)}>{c.label}<ArrowUpDown size={12} aria-hidden /></button>
              </th>
            ))}</tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={row.taskId ?? r}>
                {row.cells.map((cell, i) => {
                  const { kind } = data.columns[i]!;
                  return <td key={i} className={kind === 'number' ? 'number' : ''}>{i === 0 && row.taskId ? <button className="link" onClick={() => open(row.taskId!)}>{cell}</button> : show(cell, kind)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
