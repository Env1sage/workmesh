import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  adjustmentSchema, calculatePay, isHr, PAY_FILE_LABELS,
  type PayFile, type PayrollDto, type PayRowDto, type ReportColumn, type ReportDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Db, record, type Tx } from '../common/db.js';
import { demand } from '../common/http.js';
import type { Prisma } from '../generated/prisma/client.js';
import { agencyToday } from '../months/months.service.js';
import { payslipPdf, type PayslipData } from './payslip.js';
import { day, openDetails, ref } from './staff.service.js';
import { TimeService } from './time.service.js';

interface Draft { row: PayRowDto; slip: PayslipData & { ifsc: string; bankName: string; esiNumber: string } }
type StoredSlip = Draft['slip'];
const rupees = (paise: number) => paise / 100;
const mask = (account: string) => (account ? `ending ${account.slice(-4)}` : '');

@Injectable()
export class PayrollService {
  constructor(private readonly db: Db, private readonly time: TimeService) {}

  async show(viewer: Viewer, month: string): Promise<PayrollDto> {
    demand(isHr(viewer.role));
    const final = await this.db.payroll.findUnique({ where: { month }, include: { finalBy: ref, payslips: { include: { person: ref }, orderBy: { person: { name: 'asc' } } } } });
    if (final) {
      return {
        month, final: { at: final.finalAt.toISOString(), by: final.finalBy }, withoutSalary: [], problems: [], canFinish: false, canReopen: viewer.role === 'founder',
        rows: final.payslips.map((p) => {
          const { pay, extras, account } = p.data as unknown as StoredSlip;
          return { person: p.person, pay, unmarked: 0, adjustments: extras.map((e, i) => ({ id: String(i), ...e })), hasBank: !!account, leavingOn: null, payslipId: p.id };
        }),
      };
    }
    const { drafts, withoutSalary, problems } = await this.draft(this.db, month);
    const isOver = month < agencyToday().slice(0, 7) || agencyToday().slice(8) >= '25';
    return { month, final: null, rows: drafts.map((d) => d.row), withoutSalary, problems, canFinish: isOver && !problems.length && drafts.length > 0, canReopen: false };
  }

  private async draft(tx: Tx, month: string) {
    const [{ rates }, staff, adjustments] = await Promise.all([
      this.time.settings(tx),
      tx.person.findMany({
        where: { employment: { isNot: null } }, orderBy: { name: 'asc' },
        include: { employment: true, salaries: { where: { approvedById: { not: null }, from: { lte: month } }, orderBy: [{ from: 'desc' }, { id: 'desc' }], take: 1 } },
      }),
      tx.payAdjustment.findMany({ where: { month }, orderBy: { id: 'asc' } }),
    ]);
    const problems = rates ? [] : ['Add the PF, ESI and professional tax rates from your accountant in Settings first.'];
    const sheets = await this.time.month(tx, staff.map((p) => p.id), month);
    const employed = staff.filter((p) => sheets.get(p.id)!.employedDays > 0);
    const withoutSalary = employed.filter((p) => !p.salaries.length && p.employment!.type !== 'freelancer').map(({ id, name }) => ({ id, name }));
    const drafts: Draft[] = [];
    if (rates) {
      for (const p of employed) {
        const [salary] = p.salaries;
        const employment = p.employment!;
        if (!salary) continue;
        const { employedDays, unpaidDays, unmarked } = sheets.get(p.id)!;
        const own = adjustments.filter((a) => a.personId === p.id).map(({ id, amount, note }) => ({ id, amount, note }));
        const pay = calculatePay({ salary, month, employedDays, unpaidDays, extras: own.reduce((sum, a) => sum + a.amount, 0), rates });
        const details = openDetails(p.id, employment.details);
        const person = { id: p.id, name: p.name };
        if (pay.net < 0) problems.push(`${p.name}’s pay comes to less than zero. Change the adjustments.`);
        const leavingOn = employment.lastDay && day(employment.lastDay).startsWith(month) ? day(employment.lastDay) : null;
        drafts.push({
          row: { person, pay, unmarked: employment.type === 'freelancer' ? 0 : unmarked, adjustments: own, hasBank: !!details?.accountNumber && !!details.ifsc, leavingOn, payslipId: null },
          slip: {
            name: p.name, employeeCode: employment.employeeCode, designation: employment.designation, joinedOn: day(employment.joinedOn), pan: details?.pan ?? '', uan: details?.uan ?? '',
            esiNumber: details?.esiNumber ?? '', account: mask(details?.accountNumber ?? ''), ifsc: details?.ifsc ?? '', bankName: details?.bankName ?? '', pay, extras: own.map(({ note, amount }) => ({ note, amount })),
          },
        });
      }
    }
    return { drafts, withoutSalary, problems };
  }

  async adjust(viewer: Viewer, month: string, input: z.output<typeof adjustmentSchema>) {
    demand(isHr(viewer.role));
    await this.demandOpen(month);
    const person = await this.db.person.findFirst({ where: { id: input.personId, employment: { isNot: null } } });
    if (!person) throw new NotFoundException('Person not found.');
    const { id } = await this.db.payAdjustment.create({ data: { ...input, month } });
    await record(this.db, 'payroll.adjusted', viewer.id, { name: person.name, month });
    return { id };
  }

  async removeAdjustment(viewer: Viewer, id: string) {
    demand(isHr(viewer.role));
    const row = await this.db.payAdjustment.findUnique({ where: { id }, include: { person: true } });
    if (!row) throw new NotFoundException('Adjustment not found.');
    await this.demandOpen(row.month);
    await this.db.payAdjustment.delete({ where: { id } });
    await record(this.db, 'payroll.adjusted', viewer.id, { name: row.person.name, month: row.month });
  }

  async finish(viewer: Viewer, month: string) {
    const { canFinish, problems } = await this.show(viewer, month);
    if (!canFinish) throw new ConflictException(problems[0] ?? 'This month cannot be finished yet.');
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.payroll.createMany({ data: { month, finalById: viewer.id }, skipDuplicates: true });
      if (!count) throw new ConflictException('This month is already final.');
      const { drafts } = await this.draft(tx, month);
      await tx.payslip.createMany({ data: drafts.map(({ row, slip }) => ({ month, personId: row.person.id, net: row.pay.net, data: slip as unknown as Prisma.InputJsonValue })) });
      await record(tx, 'payroll.finished', viewer.id, { month });
    });
    return {};
  }

  async reopen(viewer: Viewer, month: string) {
    demand(viewer.role === 'founder', 'Only a founder can reopen a finished month.');
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.payroll.deleteMany({ where: { month } });
      if (!count) throw new NotFoundException('This month is not final.');
      await record(tx, 'payroll.reopened', viewer.id, { month });
    });
  }

  async payslip(viewer: Viewer, id: string) {
    const slip = await this.db.payslip.findUnique({ where: { id }, include: { person: true } });
    if (!slip) throw new NotFoundException('Payslip not found.');
    demand(isHr(viewer.role) || slip.personId === viewer.id);
    return { name: `Payslip ${slip.month} ${slip.person.name}.pdf`, content: await payslipPdf(slip.month, slip.data as unknown as PayslipData) };
  }

  async file(viewer: Viewer, month: string, kind: PayFile): Promise<{ title: string; report: ReportDto }> {
    demand(isHr(viewer.role));
    const slips = await this.db.payslip.findMany({ where: { month }, include: { person: { include: { employment: true } } }, orderBy: { person: { name: 'asc' } } });
    if (!slips.length) throw new ConflictException('Finish this month’s payroll first.');
    const text = (...labels: string[]): ReportColumn[] => labels.map((label) => ({ label, kind: 'text' }));
    const number = (...labels: string[]): ReportColumn[] => labels.map((label) => ({ label, kind: 'number' }));
    const rows = slips.map((s) => ({ s, d: s.data as unknown as StoredSlip }));
    await record(this.db, 'payroll.downloaded', viewer.id, { month, name: PAY_FILE_LABELS[kind] });
    const report: ReportDto =
      kind === 'bank' ? {
        columns: [...text('Name', 'Account number', 'IFSC', 'Bank'), ...number('Amount'), ...text('Note')],
        rows: rows.map(({ s, d }) => ({ cells: [d.name, openDetails(s.personId, s.person.employment?.details ?? null)?.accountNumber ?? '', d.ifsc, d.bankName, rupees(d.pay.net), `Salary ${month}`] })),
      }
      : kind === 'statutory' ? {
        columns: [...text('Employee ID', 'Name', 'PAN', 'UAN', 'ESI number'), ...number('Gross', 'PF from employee', 'PF from employer', 'ESI from employee', 'ESI from employer', 'Professional tax', 'TDS')],
        rows: rows.map(({ d }) => ({ cells: [d.employeeCode, d.name, d.pan, d.uan, d.esiNumber, ...[d.pay.gross, d.pay.pf, d.pay.employerPf, d.pay.esi, d.pay.employerEsi, d.pay.professionalTax, d.pay.tds].map(rupees)] })),
      }
      : {
        columns: [...text('Employee ID', 'Name'), ...number('Days in month', 'Days paid', 'Basic', 'HRA', 'Allowance', 'Gross', 'Adjustments', 'PF', 'ESI', 'Professional tax', 'TDS', 'Net pay')],
        rows: rows.map(({ d: { pay, ...d } }) => ({ cells: [d.employeeCode, d.name, pay.days, pay.paidDays, ...[pay.basic, pay.hra, pay.allowance, pay.gross, pay.extras, pay.pf, pay.esi, pay.professionalTax, pay.tds, pay.net].map(rupees)] })),
      };
    return { title: PAY_FILE_LABELS[kind].replace(/,/g, ''), report };
  }

  private async demandOpen(month: string) {
    if (await this.db.payroll.findUnique({ where: { month } })) throw new ConflictException('This month is final. A founder can reopen it.');
  }
}
