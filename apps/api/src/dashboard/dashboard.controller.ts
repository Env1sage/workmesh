import { Controller, Get } from '@nestjs/common';
import {
  addMonths, canApprove, deadline, isClosed, isLate, isReview,
  type DashboardDto, type DashboardSection, type TaskDto, type Viewer,
} from '@workmesh/contracts';
import { AccessService } from '../clients/access.service.js';
import { Db } from '../common/db.js';
import { CurrentViewer } from '../common/http.js';
import { InvoicesService } from '../invoices/invoices.service.js';
import { agencyToday } from '../months/months.service.js';
import { dueWithin, workload } from '../reports/workload.js';
import { TasksService } from '../tasks/tasks.service.js';

const MAX_TASKS = 50;
const WEEK = 7;
const byDeadline = (a: TaskDto, b: TaskDto) => (deadline(a) ?? '9999').localeCompare(deadline(b) ?? '9999');
const byWaiting = (a: TaskDto, b: TaskDto) => a.statusSince.localeCompare(b.statusSince);

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly db: Db, private readonly tasks: TasksService, private readonly invoices: InvoicesService, private readonly access: AccessService) {}

  @Get()
  async get(@CurrentViewer() viewer: Viewer): Promise<DashboardDto> {
    const today = agencyToday();
    const [{ tasks, links }, staff, invoices] = await Promise.all([
      this.tasks.open(viewer), this.access.team(viewer), this.invoices.unpaid(viewer),
    ]);
    const managed = new Set([...links].filter(([, link]) => canApprove(viewer, link)).map(([id]) => id));
    const team = new Set([viewer.id, ...(viewer.role === 'head' ? staff.map((p) => p.id) : [])]);
    const covered = tasks.filter((t) => t.reviewer?.id === viewer.id || managed.has(t.client.id) || t.assignees.some((a) => team.has(a.id)));
    const section = (pick: (task: TaskDto) => boolean, order = byDeadline): DashboardSection => {
      const found = covered.filter(pick).sort(order);
      return { total: found.length, tasks: found.slice(0, MAX_TASKS) };
    };

    return {
      scope: viewer.role === 'founder' ? 'agency' : staff.length ? 'team' : managed.size ? 'clients' : 'mine',
      changes: section((t) => t.changesRequested),
      late: section((t) => isLate(t, today)),
      today: section((t) => dueWithin(t, today, 0, 0)),
      upcoming: section((t) => dueWithin(t, today, 1, WEEK)),
      reviews: section((t) => isReview(t.status) && (managed.has(t.client.id) || viewer.role === 'head' || (t.status === 'senior_review' && t.reviewer?.id === viewer.id)), byWaiting),
      unassigned: section((t) => !t.assignees.length && (isLate(t, today) || dueWithin(t, today, 0, WEEK))),
      clients: await this.clients([...managed], tasks, today),
      invoices,
      workload: workload(staff, tasks, today),
    };
  }

  private async clients(ids: string[], tasks: TaskDto[], today: string) {
    const month = today.slice(0, 7);
    const [clients, posts] = await Promise.all([
      this.db.client.findMany({ where: { id: { in: ids }, exitClosedOn: null }, orderBy: { position: 'asc' }, select: { id: true, code: true, name: true } }),
      this.db.task.findMany({
        where: {
          deletedAt: null,
          publishDate: { gte: new Date(`${month}-01`), lt: new Date(`${addMonths(month, 1)}-01`) },
          list: { folder: { clientId: { in: ids } } },
        },
        select: { status: true, list: { select: { folder: { select: { clientId: true } } } } },
      }),
    ]);
    return clients.map((client) => {
      const theirs = tasks.filter((t) => t.client.id === client.id);
      const thisMonth = posts.filter((p) => p.list.folder.clientId === client.id);
      return {
        ...client,
        open: theirs.length,
        late: theirs.filter((t) => isLate(t, today)).length,
        inReview: theirs.filter((t) => isReview(t.status)).length,
        posted: thisMonth.filter((p) => isClosed(p.status)).length,
        planned: thisMonth.length,
      };
    });
  }
}
