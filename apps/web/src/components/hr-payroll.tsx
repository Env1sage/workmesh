'use client';
import { formatMoney, PAY_FILE_LABELS, PAY_FILES, type PayRowDto } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Check, Download } from 'lucide-react';
import { useState } from 'react';
import { queries, useChange } from '@/lib/api';
import { fullTime, monthLabel } from '@/lib/format';
import { longDay, paise, SaveForm, textOf } from './hr';
import { Dialog, Empty, ErrorNote, Field, Skeleton } from './ui';

export function Payroll({ month }: { month: string }) {
  const { data, error } = useQuery(queries.payroll(month));
  const change = useChange();
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  const { rows, final } = data;
  const total = (pick: (row: PayRowDto) => number) => rows.reduce((sum, r) => sum + pick(r), 0);
  const open = rows.find((r) => r.person.id === openId);
  const unmarked = rows.filter((r) => r.unmarked > 0);
  const noBank = rows.filter((r) => !r.hasBank);
  return (
    <>
      <div className="stats">
        <div><strong>{formatMoney(total((r) => r.pay.net))}</strong>to pay to staff</div>
        <div><strong>{formatMoney(total((r) => r.pay.pf + r.pay.employerPf))}</strong>PF to deposit</div>
        <div><strong>{formatMoney(total((r) => r.pay.esi + r.pay.employerEsi))}</strong>ESI to deposit</div>
        <div><strong>{formatMoney(total((r) => r.pay.professionalTax + r.pay.tds))}</strong>taxes to deposit</div>
      </div>
      {data.problems.map((p) => <p key={p} className="banner">{p}</p>)}
      {!final && data.withoutSalary.length > 0 && <p className="banner">No approved salary, so left out: {data.withoutSalary.map((p) => p.name).join(', ')}</p>}
      {!final && unmarked.length > 0 && <p className="banner">Days not marked are paid as worked. Check attendance for: {unmarked.map((r) => `${r.person.name} (${r.unmarked})`).join(', ')}</p>}
      {noBank.length > 0 && <p className="banner">No bank account: {noBank.map((r) => r.person.name).join(', ')}</p>}
      {rows.length === 0 ? <Empty title="Nobody to pay yet">Add a salary to each staff record, and have a founder approve it.</Empty> : (
        <table>
          <thead><tr><th>Name</th><th className="number">Days paid</th><th className="number">Gross</th><th className="number">Deductions</th><th className="number">Adjustments</th><th className="number">Net pay</th><th><span className="sr">Open</span></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.person.id}>
                <td>{r.person.name}{r.leavingOn && <div className="late small">last day {longDay(r.leavingOn)}</div>}</td>
                <td className="number">{r.pay.paidDays} of {r.pay.days}</td><td className="number">{formatMoney(r.pay.gross)}</td><td className="number">{formatMoney(r.pay.deductions)}</td>
                <td className="number">{formatMoney(r.pay.extras)}</td><td className="number"><strong>{formatMoney(r.pay.net)}</strong></td>
                <td>{r.payslipId ? <a className="button" href={`/api/v1/hr/payslips/${r.payslipId}/file`} download><Download size={14} aria-hidden />Payslip</a> : <button onClick={() => setOpenId(r.person.id)}>Open</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ErrorNote error={change.error} />
      {final ? (
        <section className="card">
          <h2>Final</h2>
          <p className="muted">Finished {final.by && `by ${final.by.name} `}on {fullTime(final.at)}. Everyone can download their payslip.</p>
          <div className="row wrap">
            {PAY_FILES.map((kind) => <a key={kind} className="button" href={`/api/v1/hr/payroll/${month}/file?kind=${kind}&format=xlsx`} download><Download size={14} aria-hidden />{PAY_FILE_LABELS[kind]}</a>)}
            {data.canReopen && <button disabled={change.isPending} onClick={() => change.mutate({ path: `hr/payroll/${month}/final`, method: 'DELETE' })}>Reopen month</button>}
          </div>
        </section>
      ) : rows.length > 0 && (
        <div className="row wrap">
          <button className="primary" disabled={!data.canFinish} onClick={() => setConfirming(true)}><Check size={16} aria-hidden />Finish payroll</button>
          {!data.canFinish && !data.problems.length && <span className="muted small">You can finish a month from the 25th.</span>}
        </div>
      )}
      {confirming && (
        <Dialog title={`Finish ${monthLabel(month)}?`} onClose={() => setConfirming(false)}>
          <SaveForm submit="Finish payroll" onDone={() => setConfirming(false)} change={() => ({ path: `hr/payroll/${month}/final`, method: 'POST' })}>
            <p>{rows.length} {rows.length === 1 ? 'person gets' : 'people get'} a payslip, {formatMoney(total((r) => r.pay.net))} in all. Attendance and leave for the month are locked. No money is sent: pay from your bank with the transfer sheet.</p>
          </SaveForm>
        </Dialog>
      )}
      {open && !final && <PayDialog row={open} month={month} onClose={() => setOpenId(null)} />}
    </>
  );
}

function PayDialog({ row: { person, pay, adjustments }, month, onClose }: { row: PayRowDto; month: string; onClose: () => void }) {
  const change = useChange();
  const lines: [string, number][] = [
    ['Basic', pay.basic], ['House rent allowance', pay.hra], ['Special allowance', pay.allowance], ['PF', -pay.pf], ['ESI', -pay.esi], ['Professional tax', -pay.professionalTax], ['Income tax (TDS)', -pay.tds],
  ];
  return (
    <Dialog title={`${person.name}, ${monthLabel(month)}`} onClose={onClose}>
      <ul className="rows">
        {lines.filter(([, amount]) => amount !== 0).map(([label, amount]) => <li key={label}><span className="grow">{label}</span>{formatMoney(amount)}</li>)}
        {adjustments.map((a) => <li key={a.id}><span className="grow">{a.note}</span>{formatMoney(a.amount)}<button className="small" disabled={change.isPending} onClick={() => change.mutate({ path: `hr/adjustments/${a.id}`, method: 'DELETE' })}>Remove</button></li>)}
        <li><strong className="grow">Net pay</strong><strong>{formatMoney(pay.net)}</strong></li>
      </ul>
      <ErrorNote error={change.error} />
      <h3>Add to or take from this month</h3>
      <SaveForm submit="Add adjustment" change={(form) => ({ path: `hr/payroll/${month}/adjustments`, method: 'POST', body: { personId: person.id, note: textOf(form, 'note'), amount: paise(form, 'amount') * (textOf(form, 'sign') === 'minus' ? -1 : 1) } })}>
        <Field label="What for">{(id) => <input id={id} name="note" required maxLength={200} placeholder="Bonus, expenses, leave pay-out" />}</Field>
        <div className="grid2">
          <Field label="Add or take">{(id) => <select id={id} name="sign"><option value="plus">Add</option><option value="minus">Take off</option></select>}</Field>
          <Field label="Amount (₹)">{(id) => <input id={id} name="amount" type="number" min={0.01} step="0.01" required />}</Field>
        </div>
      </SaveForm>
    </Dialog>
  );
}
