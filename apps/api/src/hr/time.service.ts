import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  addDays, canDecideLeave, daysIn, decideLeaveSchema, hrSettingsSchema, isHr, leaveRequestSchema, markSchema, UNPAID_LEAVE,
  type AttendanceSheetDto, type DayMark, type HrSettings, type LeaveBalanceDto, type LeaveDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Mailer } from '../auth/mailer.js';
import { Db, record, type Tx } from '../common/db.js';
import { env } from '../common/env.js';
import { demand } from '../common/http.js';
import type { Prisma } from '../generated/prisma/client.js';
import { agencyToday } from '../months/months.service.js';
import { day, ref } from './staff.service.js';

const DEFAULTS: HrSettings = { daysOff: [0, 6], leaveTypes: [], rates: null };
const UNPAID_SHARE: Partial<Record<Exclude<DayMark, null>, number>> = { absent: 1, unpaid_leave: 1, half_day: 0.5 };
const weekday = (date: string) => new Date(date).getUTCDay();
const range = (from: string, to: string) => {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
};
const people = { person: ref, decidedBy: ref } as const;
type LeaveRow = Prisma.LeaveGetPayload<{ include: typeof people }>;

@Injectable()
export class TimeService {
  private readonly logger = new Logger(TimeService.name);

  constructor(private readonly db: Db, private readonly mailer: Mailer) {}

  async settings(tx: Tx = this.db): Promise<HrSettings> {
    const row = await tx.hrSettings.findUnique({ where: { id: 1 } });
    return row ? hrSettingsSchema.parse(row.value) : DEFAULTS;
  }

  async saveSettings(viewer: Viewer, value: HrSettings) {
    demand(isHr(viewer.role));
    await this.db.hrSettings.upsert({ where: { id: 1 }, create: { id: 1, value }, update: { value } });
    await record(this.db, 'hr.settings_changed', viewer.id);
  }

  async addHoliday(viewer: Viewer, { day, name }: { day: string; name: string }) {
    demand(isHr(viewer.role));
    await this.db.holiday.upsert({ where: { day: new Date(day) }, create: { day: new Date(day), name }, update: { name } });
    return {};
  }

  async removeHoliday(viewer: Viewer, day: string) {
    demand(isHr(viewer.role));
    await this.db.holiday.deleteMany({ where: { day: new Date(day) } });
  }

  async holidays() {
    return (await this.db.holiday.findMany({ orderBy: { day: 'asc' } })).map((h) => ({ day: day(h.day), name: h.name }));
  }

  /** Everyone for HR, their own teams for a head. */
  async reach(viewer: Viewer) {
    const isWide = isHr(viewer.role);
    const found = await this.db.person.findMany({
      where: {
        employment: { type: { not: 'freelancer' } },
        ...(isWide ? {} : { id: { not: viewer.id }, teams: { some: { team: { members: { some: { personId: viewer.id, isHead: true } } } } } }),
      },
      orderBy: { name: 'asc' }, ...ref,
    });
    demand(isWide || viewer.role === 'head');
    return found;
  }

  async sheet(viewer: Viewer, month: string): Promise<AttendanceSheetDto> {
    const [staff, payroll, holidays] = await Promise.all([this.reach(viewer), this.db.payroll.findUnique({ where: { month } }), this.holidays()]);
    const sheets = await this.month(this.db, staff.map((p) => p.id), month);
    return {
      month, locked: payroll !== null, holidays: holidays.filter((h) => h.day.startsWith(month)),
      rows: staff.flatMap((person) => {
        const sheet = sheets.get(person.id);
        return sheet?.employedDays ? [{ person, days: sheet.days, unmarked: sheet.unmarked, unpaidDays: sheet.unpaidDays }] : [];
      }),
    };
  }

  /** What each day of a month was for each person, and what of it is unpaid. */
  async month(tx: Tx, personIds: string[], month: string) {
    const today = agencyToday();
    const [first, last] = [`${month}-01`, `${month}-${daysIn(month)}`];
    const within = { gte: new Date(first), lte: new Date(last) };
    const [{ daysOff }, employments, marks, leaves, holidays] = await Promise.all([
      this.settings(tx),
      tx.employment.findMany({ where: { personId: { in: personIds } } }),
      tx.attendanceMark.findMany({ where: { personId: { in: personIds }, day: within } }),
      tx.leave.findMany({ where: { personId: { in: personIds }, status: 'approved', fromDay: { lte: new Date(last) }, toDay: { gte: new Date(first) } } }),
      tx.holiday.findMany({ where: { day: within } }),
    ]);
    const closed = new Set(holidays.map((h) => day(h.day)));
    return new Map(employments.map((e) => {
      const until = [e.lastDay, e.endsOn].flatMap((d) => (d ? [day(d)] : [])).sort()[0];
      const own = new Map(marks.filter((m) => m.personId === e.personId).map((m) => [day(m.day), m.status]));
      const away = leaves.filter((l) => l.personId === e.personId);
      let unpaidDays = 0;
      let unmarked = 0;
      let employedDays = 0;
      const days = range(first, last).map((d): DayMark => {
        if (d < day(e.joinedOn) || (until && d > until)) return 'outside';
        employedDays++;
        if (daysOff.includes(weekday(d))) return 'off';
        if (closed.has(d)) return 'holiday';
        const leave = away.find((l) => day(l.fromDay) <= d && d <= day(l.toDay));
        const mark = own.get(d) ?? null;
        if (leave?.halfDay) {
          // The other half was worked unless it was marked absent.
          unpaidDays += (leave.type === UNPAID_LEAVE ? 0.5 : 0) + (mark === 'absent' ? 0.5 : 0);
          return 'half_leave';
        }
        const result: DayMark = leave ? (leave.type === UNPAID_LEAVE ? 'unpaid_leave' : 'leave') : mark;
        if (result) unpaidDays += UNPAID_SHARE[result] ?? 0;
        else if (d <= today) unmarked++;
        return result;
      });
      return [e.personId, { days, unpaidDays, unmarked, employedDays }] as const;
    }));
  }

  async today(personId: string) {
    const today = agencyToday();
    const sheet = (await this.month(this.db, [personId], today.slice(0, 7))).get(personId);
    const mark = sheet?.days[Number(today.slice(8)) - 1] ?? null;
    return { mark, canMark: !!sheet && (mark === null || mark === 'present' || mark === 'wfh' || mark === 'half_day') };
  }

  async mark(viewer: Viewer, { personId, day: date, status }: z.output<typeof markSchema>) {
    const today = agencyToday();
    const isOwn = viewer.id === personId && date === today && status !== 'absent';
    if (!isOwn) {
      const staff = await this.reach(viewer);
      demand(staff.some((p) => p.id === personId) && (viewer.id !== personId || isHr(viewer.role)), 'You can mark only your own day, or your team’s.');
    }
    if (date > today) throw new ConflictException('This day has not come yet.');
    await this.demandOpen(date.slice(0, 7));
    const current = (await this.month(this.db, [personId], date.slice(0, 7))).get(personId)?.days[Number(date.slice(8)) - 1];
    if (current === undefined) throw new ConflictException('HR has not added a staff record yet.');
    if (current === 'outside' || current === 'off' || current === 'holiday' || current === 'leave' || current === 'unpaid_leave') throw new ConflictException('This is not a working day for this person.');
    const key = { personId, day: new Date(date) };
    if (status) await this.db.attendanceMark.upsert({ where: { personId_day: key }, create: { ...key, status }, update: { status } });
    else await this.db.attendanceMark.deleteMany({ where: key });
    if (!isOwn) await record(this.db, 'attendance.corrected', viewer.id, { name: (await this.db.person.findUniqueOrThrow({ where: { id: personId } })).name, day: date });
  }

  async balances(personId: string, year = agencyToday().slice(0, 4), tx: Tx = this.db): Promise<LeaveBalanceDto[]> {
    const [{ leaveTypes }, leaves] = await Promise.all([
      this.settings(tx),
      tx.leave.findMany({ where: { personId, status: { in: ['pending', 'approved'] }, fromDay: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } } }),
    ]);
    const sum = (type: string, status: string) => leaves.filter((l) => l.type === type && l.status === status).reduce((total, l) => total + l.days, 0);
    return leaveTypes.map((t) => ({ type: t.name, total: t.days, used: sum(t.name, 'approved'), waiting: sum(t.name, 'pending') }));
  }

  async askLeave(viewer: Viewer, { type, from, to, halfDay, reason }: z.output<typeof leaveRequestSchema>) {
    await this.db.$transaction(async (tx) => {
      // Two requests sent at once must not both fit in the same balance.
      await tx.$queryRaw`SELECT "personId" FROM "Employment" WHERE "personId" = ${viewer.id}::uuid FOR UPDATE`;
      const employment = await tx.employment.findUnique({ where: { personId: viewer.id } });
      if (!employment || employment.type === 'freelancer') throw new ConflictException('HR has not set up leave for you yet.');
      const balance = (await this.balances(viewer.id, from.slice(0, 4), tx)).find((b) => b.type === type);
      if (!balance && type !== UNPAID_LEAVE) throw new ConflictException('This leave type is not set up. Ask HR.');
      await this.demandOpen(from.slice(0, 7));
      const [{ daysOff }, holidays] = await Promise.all([this.settings(tx), tx.holiday.findMany({ where: { day: { gte: new Date(from), lte: new Date(to) } } })]);
      const closed = new Set(holidays.map((h) => day(h.day)));
      const working = range(from, to).filter((d) => !daysOff.includes(weekday(d)) && !closed.has(d)).length;
      if (!working) throw new ConflictException('These are not working days, so no leave is needed.');
      const days = halfDay ? 0.5 : working;
      const clash = await tx.leave.findFirst({ where: { personId: viewer.id, status: { in: ['pending', 'approved'] }, fromDay: { lte: new Date(to) }, toDay: { gte: new Date(from) } } });
      if (clash) throw new ConflictException('You already asked for leave on one of these days.');
      const left = balance ? balance.total - balance.used - balance.waiting : Infinity;
      if (days > left) throw new ConflictException(`You have ${left} ${type.toLowerCase()} ${left === 1 ? 'day' : 'days'} left. Ask for the rest as unpaid leave.`);
      await tx.leave.create({ data: { personId: viewer.id, type, fromDay: new Date(from), toDay: new Date(to), halfDay, days, reason } });
    });
    const { name } = await this.db.person.findUniqueOrThrow({ where: { id: viewer.id } });
    await this.tell(await this.deciders(viewer.id), `Leave request from ${name}`, `${name} asked for ${type.toLowerCase()} leave from ${from} to ${to}.\n\nAnswer here:\n${env.WEB_ORIGIN}/hr?tab=leave`);
    return {};
  }

  async leaves(viewer: Viewer): Promise<LeaveDto[]> {
    const staff = await this.reach(viewer);
    const rows = await this.db.leave.findMany({ where: { personId: { in: staff.map((p) => p.id) } }, include: people, orderBy: { fromDay: 'desc' }, take: 200 });
    return rows.map((l) => this.toLeave(viewer, l, true));
  }

  async ownLeaves(viewer: Viewer): Promise<LeaveDto[]> {
    const rows = await this.db.leave.findMany({ where: { personId: viewer.id }, include: people, orderBy: { fromDay: 'desc' }, take: 100 });
    return rows.map((l) => this.toLeave(viewer, l, false));
  }

  async decide(viewer: Viewer, id: string, { approve, note }: z.output<typeof decideLeaveSchema>) {
    const leave = await this.leave(id);
    demand(canDecideLeave(viewer, leave.personId, await this.heads(viewer.id, leave.personId)));
    await this.demandOpen(day(leave.fromDay).slice(0, 7));
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.leave.updateMany({ where: { id, status: 'pending' }, data: { status: approve ? 'approved' : 'refused', note, decidedById: viewer.id } });
      if (!count) throw new ConflictException('This request was already answered.');
      await record(tx, approve ? 'leave.approved' : 'leave.refused', viewer.id, { name: leave.person.name });
    });
    await this.tell([leave.personId], `Your leave was ${approve ? 'approved' : 'refused'}`, `Your ${leave.type.toLowerCase()} leave from ${day(leave.fromDay)} to ${day(leave.toDay)} was ${approve ? 'approved' : 'refused'}.${note ? `\n\n${note}` : ''}\n\n${env.WEB_ORIGIN}/me`);
  }

  async cancelLeave(viewer: Viewer, id: string) {
    const leave = await this.leave(id);
    demand(leave.personId === viewer.id || isHr(viewer.role));
    if (leave.personId === viewer.id && leave.status === 'approved' && day(leave.fromDay) <= agencyToday()) throw new ConflictException('This leave has started. Ask HR to change it.');
    await this.demandOpen(day(leave.fromDay).slice(0, 7));
    const { count } = await this.db.leave.updateMany({ where: { id, status: { in: ['pending', 'approved'] } }, data: { status: 'cancelled' } });
    if (!count) throw new ConflictException('This leave was already refused or cancelled.');
  }

  private toLeave(viewer: Viewer, l: LeaveRow, inReach: boolean): LeaveDto {
    const isOwn = l.personId === viewer.id;
    return {
      id: l.id, person: l.person, type: l.type, from: day(l.fromDay), to: day(l.toDay), days: l.days, halfDay: l.halfDay, reason: l.reason, status: l.status, note: l.note, decidedBy: l.decidedBy,
      canDecide: l.status === 'pending' && canDecideLeave(viewer, l.personId, inReach),
      canCancel: (l.status === 'pending' && isOwn) || (l.status === 'approved' && (isHr(viewer.role) || (isOwn && day(l.fromDay) > agencyToday()))),
    };
  }

  private async leave(id: string) {
    const leave = await this.db.leave.findUnique({ where: { id }, include: people });
    if (!leave) throw new NotFoundException('Request not found.');
    return leave;
  }

  private async heads(headId: string, personId: string) {
    return (await this.db.team.count({ where: { AND: [{ members: { some: { personId: headId, isHead: true } } }, { members: { some: { personId } } }] } })) > 0;
  }

  /** Their team heads, or HR and founders when they have none. */
  private async deciders(personId: string) {
    const others = { active: true, id: { not: personId } };
    const heads = await this.db.person.findMany({ where: { ...others, teams: { some: { isHead: true, team: { members: { some: { personId } } } } } } });
    const found = heads.length ? heads : await this.db.person.findMany({ where: { ...others, role: { in: ['hr', 'founder'] } } });
    return found.map((p) => p.id);
  }

  private async demandOpen(month: string) {
    if (await this.db.payroll.findUnique({ where: { month } })) throw new ConflictException('Payroll for this month is final, so its days cannot change.');
  }

  private async tell(personIds: string[], subject: string, text: string) {
    try {
      const found = await this.db.person.findMany({ where: { id: { in: personIds }, active: true, email: { not: null } } });
      for (const { email } of found) await this.mailer.send(email!, subject, text);
    } catch (error) {
      this.logger.error(`Leave email failed: ${error instanceof Error ? error.name : 'unknown'}`);
    }
  }
}
