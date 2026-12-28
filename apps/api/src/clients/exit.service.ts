import { ConflictException, Injectable } from '@nestjs/common';
import { canSeeInvoices, FINAL_STATUSES, type ClientExitDto, type Viewer } from '@workmesh/contracts';
import { Db, record, type Tx } from '../common/db.js';
import { demand } from '../common/http.js';
import type { Client } from '../generated/prisma/client.js';
import { agencyToday } from '../months/months.service.js';
import { AccessService } from './access.service.js';

const day = (date: Date) => date.toISOString().slice(0, 10);
const openTasks = (clientId: string) => ({ deletedAt: null, status: { notIn: [...FINAL_STATUSES, 'done' as const] }, list: { folder: { clientId } } });

@Injectable()
export class ExitService {
  constructor(private readonly db: Db, private readonly access: AccessService) {}

  async status(viewer: Viewer, client: Client): Promise<ClientExitDto | null> {
    if (!client.exitStartedOn) return null;
    const [unpaid, open, approved, invoiced] = await Promise.all([
      this.unpaid(this.db, client.id),
      this.db.task.count({ where: openTasks(client.id) }),
      this.db.folder.findMany({
        where: { clientId: client.id, lists: { some: { tasks: { some: { deletedAt: null, status: { in: FINAL_STATUSES }, designVersion: { gt: 0 } } } } } },
        orderBy: { month: 'asc' },
      }),
      this.db.invoice.findMany({ where: { clientId: client.id, cancelledAt: null }, select: { month: true } }),
    ]);
    const billed = new Set(invoiced.map((i) => i.month));
    return {
      startedOn: day(client.exitStartedOn), closedOn: client.exitClosedOn && day(client.exitClosedOn), note: client.exitNote,
      unpaid: unpaid.length, amountDue: unpaid.reduce((sum, i) => sum + i.amount, 0), openTasks: open,
      notInvoiced: approved.map((f) => f.month).filter((month) => !billed.has(month)),
      canClose: viewer.role === 'founder',
    };
  }

  async start(viewer: Viewer, id: string, note: string) {
    demand(canSeeInvoices(viewer, await this.access.link(viewer, id)));
    await this.change(id, viewer, 'client.exit_started', { exitStartedOn: null }, { exitStartedOn: new Date(agencyToday()), exitNote: note });
  }

  async cancel(viewer: Viewer, id: string) {
    demand(canSeeInvoices(viewer, await this.access.link(viewer, id)));
    await this.change(id, viewer, 'client.exit_cancelled', { exitStartedOn: { not: null }, exitClosedOn: null }, { exitStartedOn: null, exitNote: '' });
  }

  /** Releases every final file, ends open work and ends staff access. */
  async close(viewer: Viewer, id: string) {
    demand(viewer.role === 'founder', 'Only a founder can do this, because it releases every final file.');
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.client.updateMany({
        where: { id, exitStartedOn: { not: null }, exitClosedOn: null }, data: { exitClosedOn: new Date(agencyToday()) },
      });
      if (!count) throw new ConflictException('This client is not leaving. Reload and try again.');
      if ((await this.unpaid(tx, id)).length) throw new ConflictException('This client still has unpaid invoices.');
      const ended = await tx.task.updateMany({ where: openTasks(id), data: { deletedAt: new Date() } });
      await tx.assignment.deleteMany({ where: { clientId: id } });
      const { name } = await tx.client.findUniqueOrThrow({ where: { id } });
      await record(tx, 'client.exit_closed', viewer.id, { client: name, endedTasks: ended.count, loginsHandedOver: true, accessRemoved: true }, null, id);
    });
  }

  private unpaid(tx: Tx, clientId: string) {
    return tx.invoice.findMany({ where: { clientId, paidOn: null, cancelledAt: null } });
  }

  private async change(id: string, viewer: Viewer, type: string, where: object, data: object) {
    await this.db.$transaction(async (tx) => {
      const [client] = await tx.client.updateManyAndReturn({ where: { id, ...where }, data });
      if (!client) throw new ConflictException('This was already changed. Reload and try again.');
      await record(tx, type, viewer.id, { client: client.name }, null, id);
    });
  }
}
