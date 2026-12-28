import { BadRequestException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { addMonths, canManageClient, type Responsibility, type Viewer } from '@workmesh/contracts';
import { queueAlerts } from '../alerts/queue.js';
import { AccessService } from '../clients/access.service.js';
import { Db, record } from '../common/db.js';
import { LISTS, planMonth, type ListName } from './plan.js';

const HOUR = 60 * 60_000;
const MONTHS_AHEAD = 12;
const toDate = (day: string | null) => (day ? new Date(`${day}T00:00:00Z`) : null);

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
export const agencyDay = (at: Date) => dayFormat.format(at);
export const agencyToday = () => agencyDay(new Date());

@Injectable()
export class MonthsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MonthsService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly db: Db, private readonly access: AccessService) {}

  onApplicationBootstrap() {
    void this.planNextMonth();
    this.timer = setInterval(() => void this.planNextMonth(), HOUR);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Sets up next month for every client that does not have it yet. */
  async planNextMonth(today = agencyToday()) {
    const month = addMonths(today.slice(0, 7), 1);
    let planned = 0;
    try {
      const clients = await this.db.client.findMany({ where: { exitStartedOn: null, folders: { none: { month, plannedAt: { not: null } } } } });
      for (const { id, name } of clients) {
        try {
          if (await this.planClient(id, month, null, today)) planned += 1;
        } catch (error) {
          this.logger.error(`Could not set up ${month} for ${name}`, error);
        }
      }
    } catch (error) {
      this.logger.error(`Could not set up ${month}`, error);
    }
    if (planned) this.logger.log(`Set up ${month} for ${planned} clients`);
    return planned;
  }

  async planForManagedClients(viewer: Viewer, month: string) {
    const today = this.assertPlannable(month);
    let planned = 0;
    const leaving = new Set((await this.db.client.findMany({ where: { exitStartedOn: { not: null } }, select: { id: true } })).map((c) => c.id));
    for (const [clientId, link] of await this.access.links(viewer)) {
      if (!leaving.has(clientId) && canManageClient(viewer, link) && (await this.planClient(clientId, month, viewer.id, today))) planned += 1;
    }
    return { planned };
  }

  async replanFutureMonths(clientId: string, actorId: string) {
    const where = { clientId, month: { gt: agencyToday().slice(0, 7) }, plannedAt: { not: null } };
    const folders = await this.db.folder.findMany({ where });
    await this.db.folder.updateMany({ where, data: { plannedAt: null } });
    for (const { month } of folders) await this.planClient(clientId, month, actorId);
  }

  assertPlannable(month: string) {
    const today = agencyToday();
    const current = today.slice(0, 7);
    if (month < current || month > addMonths(current, MONTHS_AHEAD)) {
      throw new BadRequestException('Choose this month or one of the next 12.');
    }
    return today;
  }

  async planClient(clientId: string, month: string, actorId: string | null, today = agencyToday()) {
    return this.db.$transaction(async (tx) => {
      await tx.folder.createMany({ data: { clientId, month }, skipDuplicates: true });
      const { count } = await tx.folder.updateMany({ where: { clientId, month, plannedAt: null }, data: { plannedAt: new Date() } });
      if (!count) return false;

      const client = await tx.client.findUniqueOrThrow({
        where: { id: clientId },
        include: { assignments: { where: { person: { active: true } } }, deliverables: { orderBy: { position: 'asc' } } },
      });
      const folder = await tx.folder.findUniqueOrThrow({
        where: { clientId_month: { clientId, month } },
        include: { lists: { include: { tasks: { select: { title: true } } } } },
      });
      const team: Partial<Record<Responsibility, string[]>> = {};
      for (const { responsibility, personId } of client.assignments) (team[responsibility] ??= []).push(personId);

      const planned = planMonth({ month, today, clientPosition: client.position, team, deliverables: client.deliverables });
      const names = (Object.keys(LISTS) as ListName[]).filter((n) => n !== 'Writing' || planned.some((t) => t.list === n));
      await tx.taskList.createMany({
        data: names.map((name) => ({ folderId: folder.id, name, workflow: LISTS[name], position: Object.keys(LISTS).indexOf(name) })),
        skipDuplicates: true,
      });
      const lists = await tx.taskList.findMany({ where: { folderId: folder.id } });
      const existing = new Map(folder.lists.map((l) => [l.name, new Set(l.tasks.map((t) => t.title))]));
      const missing = planned.filter((t) => !existing.get(t.list)?.has(t.title));

      const { taskCounter } = await tx.client.update({ where: { id: clientId }, data: { taskCounter: { increment: missing.length } } });
      const tasks = await tx.task.createManyAndReturn({
        select: { id: true },
        data: missing.map((t, i) => ({
          listId: lists.find((l) => l.name === t.list)!.id,
          creatorId: actorId,
          number: taskCounter - missing.length + i + 1,
          title: t.title,
          platform: t.platform,
          startDate: toDate(t.startDate),
          dueDate: toDate(t.dueDate),
          publishDate: toDate(t.publishDate),
        })),
      });
      const assigned = missing.flatMap((t, i) => t.assigneeIds.map((personId) => ({ taskId: tasks[i]!.id, personId })));
      await tx.taskAssignee.createMany({ data: assigned });
      await queueAlerts(tx, 'assigned', actorId, assigned);
      await record(tx, 'month.planned', actorId, { client: client.name, month, tasks: missing.length }, null, clientId);
      return true;
    }, { timeout: 20_000 });
  }
}
