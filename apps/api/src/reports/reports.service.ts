import { Injectable } from '@nestjs/common';
import {
  canSeeReports, deadline, DELIVERABLE_KIND_LABELS, DELIVERABLE_KINDS, FINAL_STATUSES, isClosed, isLate, isReview, STATUS_LABELS,
  type ReportColumn, type ReportDto, type ReportName, type Status, type TaskDto, type Viewer,
} from '@workmesh/contracts';
import { AccessService } from '../clients/access.service.js';
import { Db } from '../common/db.js';
import { demand } from '../common/http.js';
import { agencyDay, agencyToday } from '../months/months.service.js';
import { TasksService } from '../tasks/tasks.service.js';
import { workload } from './workload.js';

const DAY_MS = 86_400_000;
const text = (label: string): ReportColumn => ({ label, kind: 'text' });
const number = (label: string): ReportColumn => ({ label, kind: 'number' });
const date = (label: string): ReportColumn => ({ label, kind: 'date' });
const COUNTS = ['Tasks', 'Finished', 'Open', 'Waiting for approval', 'Overdue'].map(number);

function counts(tasks: TaskDto[], today: string) {
  const finished = tasks.filter((t) => isClosed(t.status)).length;
  return [
    tasks.length, finished, tasks.length - finished,
    tasks.filter((t) => isReview(t.status)).length, tasks.filter((t) => isLate(t, today)).length,
  ];
}

@Injectable()
export class ReportsService {
  constructor(private readonly db: Db, private readonly tasks: TasksService, private readonly access: AccessService) {}

  run(viewer: Viewer, name: ReportName, month: string): Promise<ReportDto> {
    demand(canSeeReports(viewer.role));
    return this[name](viewer, month);
  }

  private async clients(viewer: Viewer, month: string): Promise<ReportDto> {
    const [{ tasks, links }, today] = [await this.tasks.ofMonth(viewer, month), agencyToday()];
    const clients = await this.names([...links.keys()]);
    return {
      columns: [text('Client'), ...COUNTS],
      rows: clients.map((c) => ({ cells: [c.name, ...counts(tasks.filter((t) => t.client.id === c.id), today)] })),
    };
  }

  private async people(viewer: Viewer, month: string): Promise<ReportDto> {
    const [{ tasks }, staff] = await Promise.all([this.tasks.ofMonth(viewer, month), this.access.team(viewer)]);
    const today = agencyToday();
    const nobody = tasks.filter((t) => !t.assignees.length);
    return {
      columns: [text('Person'), ...COUNTS],
      rows: [
        ...staff.map((p) => ({ cells: [p.name, ...counts(tasks.filter((t) => t.assignees.some((a) => a.id === p.id)), today)] })),
        ...(nobody.length ? [{ cells: ['Nobody assigned', ...counts(nobody, today)] }] : []),
      ],
    };
  }

  private async overdue(viewer: Viewer): Promise<ReportDto> {
    const [{ tasks }, today] = [await this.tasks.open(viewer), agencyToday()];
    const late = tasks.filter((t) => isLate(t, today)).sort((a, b) => deadline(a)!.localeCompare(deadline(b)!));
    return {
      columns: [text('Task'), text('Number'), text('Client'), text('Assigned to'), text('Status'), date('Due'), number('Days late')],
      rows: late.map((t) => ({
        taskId: t.id,
        cells: [
          t.title, t.ref, t.client.name, t.assignees.map((a) => a.name).join(', ') || null, STATUS_LABELS[t.status],
          deadline(t), (Date.parse(today) - Date.parse(deadline(t)!)) / DAY_MS,
        ],
      })),
    };
  }

  /** Every wait for an approval, longest first. A wait starts when work enters a review step and ends when it leaves. */
  private async approvals(viewer: Viewer, month: string): Promise<ReportDto> {
    const { tasks } = await this.tasks.ofMonth(viewer, month);
    const moves = await this.db.activity.findMany({
      where: { type: 'task.moved', taskId: { in: tasks.map((t) => t.id) } }, orderBy: { at: 'asc' }, select: { taskId: true, at: true, detail: true },
    });
    const byTask = Map.groupBy(moves, (m) => m.taskId);
    const waits = tasks.flatMap((task) => {
      const own = byTask.get(task.id) ?? [];
      return own.flatMap(({ at, detail }, i) => {
        const { to } = detail as { to: Status };
        if (!isReview(to)) return [];
        const answered = own[i + 1]?.at ?? null;
        return [{ task, stage: to, at, answered, days: Math.round(((answered?.getTime() ?? Date.now()) - at.getTime()) / DAY_MS * 10) / 10 }];
      });
    });
    return {
      columns: [text('Task'), text('Client'), text('Approval'), date('Sent'), date('Answered'), number('Days waited')],
      rows: waits.sort((a, b) => b.days - a.days).map((w) => ({
        taskId: w.task.id,
        cells: [w.task.title, w.task.client.name, STATUS_LABELS[w.stage], agencyDay(w.at), w.answered && agencyDay(w.answered), w.days],
      })),
    };
  }

  private async workload(viewer: Viewer): Promise<ReportDto> {
    const [{ tasks }, staff] = await Promise.all([this.tasks.open(viewer), this.access.team(viewer)]);
    return {
      columns: [text('Person'), number('Open tasks'), number('Due within 7 days'), number('Overdue')],
      rows: workload(staff, tasks, agencyToday()).map((w) => ({ cells: [w.person.name, w.open, w.dueThisWeek, w.late] })),
    };
  }

  private async deliverables(viewer: Viewer, month: string): Promise<ReportDto> {
    const { tasks, links } = await this.tasks.ofMonth(viewer, month);
    const [clients, agreed] = await Promise.all([
      this.names([...links.keys()]), this.db.deliverable.findMany({ where: { clientId: { in: [...links.keys()] } } }),
    ]);
    return {
      columns: [text('Client'), text('Work'), number('Agreed per month'), number('In the calendar'), number('Approved'), number('Published')],
      rows: clients.flatMap((client) =>
        DELIVERABLE_KINDS.flatMap((kind) => {
          const work = DELIVERABLE_KIND_LABELS[kind];
          const posts = tasks.filter((t) => t.client.id === client.id && t.list.name === work && !t.parentId);
          const target = agreed.filter((d) => d.clientId === client.id && d.kind === kind).reduce((sum, d) => sum + d.quantity, 0);
          if (!posts.length && !target) return [];
          const approved = posts.filter((t) => FINAL_STATUSES.includes(t.status)).length;
          return [{ cells: [client.name, work, target, posts.length, approved, posts.filter((t) => isClosed(t.status)).length] }];
        }),
      ),
    };
  }

  private names(ids: string[]) {
    return this.db.client.findMany({ where: { id: { in: ids } }, orderBy: { position: 'asc' }, select: { id: true, name: true } });
  }
}
