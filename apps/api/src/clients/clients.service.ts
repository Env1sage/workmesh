import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AGENCY_NAME, canAddClient, canCreateTask, canDiscuss, canManageClient, canSeeInvoices, canUseStaffPortal, createClientSchema, createContactSchema, createListSchema,
  RESPONSIBILITIES, seesOnlyAssignedTasks, setAssignmentSchema, setDeliverablesSchema, updateClientSchema,
  type ClientDetailDto, type ClientDto, type ClientLink, type Responsibility, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Mailer } from '../auth/mailer.js';
import { Db, record } from '../common/db.js';
import { env } from '../common/env.js';
import { demand } from '../common/http.js';
import type { Prisma } from '../generated/prisma/client.js';
import { MonthsService } from '../months/months.service.js';
import { AccessService } from './access.service.js';
import { ExitService } from './exit.service.js';

const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

@Injectable()
export class ClientsService {
  private readonly logger = new Logger(ClientsService.name);

  constructor(
    private readonly db: Db, private readonly access: AccessService,
    private readonly months: MonthsService, private readonly mailer: Mailer, private readonly exits: ExitService,
  ) {}

  async list(viewer: Viewer): Promise<ClientDto[]> {
    const links = await this.access.links(viewer);
    return this.load(viewer, links, [...links.keys()]);
  }

  async detail(viewer: Viewer, id: string): Promise<ClientDetailDto> {
    const link = await this.access.link(viewer, id);
    const seesMoney = canSeeInvoices(viewer, link);
    const [[client], row, assignments, notes, deliverables, contacts] = await Promise.all([
      this.load(viewer, new Map([[id, link]]), [id]),
      this.db.client.findUniqueOrThrow({ where: { id }, include: { contracts: { orderBy: { createdAt: 'desc' }, include: { uploader: { select: { id: true, name: true } } } } } }),
      this.db.assignment.findMany({
        where: { clientId: id },
        include: { person: { select: { id: true, name: true } } },
        orderBy: { person: { name: 'asc' } },
      }),
      this.db.assignmentNote.findMany({ where: { clientId: id } }),
      this.db.deliverable.findMany({
        where: { clientId: id }, orderBy: { position: 'asc' }, select: { name: true, kind: true, platform: true, quantity: true },
      }),
      canManageClient(viewer, link)
        ? this.db.person.findMany({
            where: { clientId: id, active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true },
          })
        : [],
    ]);
    if (!client) throw new NotFoundException('Client not found.');
    return {
      ...client,
      driveUrl: seesOnlyAssignedTasks(viewer.role) ? null : row.driveUrl,
      seesMoney,
      billingDay: seesMoney ? row.billingDay : null,
      creditDays: seesMoney ? row.creditDays : null,
      contracts: seesMoney ? row.contracts.map((c) => ({ id: c.id, name: c.name, size: c.size, at: c.createdAt.toISOString(), by: c.uploader })) : [],
      exit: seesMoney ? await this.exits.status(viewer, row) : null,
      deliverables,
      contacts,
      assignments: RESPONSIBILITIES.map((responsibility) => ({
        responsibility,
        note: notes.find((n) => n.responsibility === responsibility)?.note ?? '',
        people: assignments.filter((a) => a.responsibility === responsibility).map((a) => a.person),
      })),
    };
  }

  async create(viewer: Viewer, input: z.output<typeof createClientSchema>) {
    const inServicing = await this.db.teamMember.count({ where: { personId: viewer.id, team: { name: 'Servicing' } } });
    demand(canAddClient(viewer, inServicing > 0));
    const taken = await this.db.client.findFirst({ where: { OR: [{ name: input.name }, { code: input.code }] } });
    if (taken) throw new ConflictException('A client with this name or code exists.');
    return this.db.$transaction(async (tx) => {
      const { id } = await tx.client.create({ data: { ...input, position: (await tx.client.count()) + 1 } });
      if (viewer.role !== 'founder') {
        await tx.assignment.create({ data: { clientId: id, personId: viewer.id, responsibility: 'servicing' } });
      }
      await record(tx, 'client.added', viewer.id, { client: input.name }, null, id);
      return { id };
    });
  }

  async update(viewer: Viewer, id: string, input: z.output<typeof updateClientSchema>) {
    await this.demandManage(viewer, id);
    if (input.name && (await this.db.client.findFirst({ where: { name: input.name, id: { not: id } } }))) {
      throw new ConflictException('A client with this name exists.');
    }
    await this.db.$transaction(async (tx) => {
      const client = await tx.client.update({ where: { id }, data: input });
      await record(tx, 'client.changed', viewer.id, { client: client.name, changed: Object.keys(input) }, null, id);
    });
  }

  async setAssignment(
    viewer: Viewer, clientId: string, responsibility: Responsibility, input: z.output<typeof setAssignmentSchema>,
  ) {
    await this.demandManage(viewer, clientId);
    const personIds = [...new Set(input.personIds)];
    const people = await this.db.person.findMany({ where: { id: { in: personIds } } });
    const staff = people.filter((p) => p.active && canUseStaffPortal(p.role));
    if (staff.length !== personIds.length) throw new ConflictException('Choose active staff only.');
    if (responsibility === 'servicing' && staff.some((p) => seesOnlyAssignedTasks(p.role))) {
      throw new ConflictException('Interns and freelancers cannot be account managers.');
    }

    await this.db.$transaction(async (tx) => {
      await tx.assignment.deleteMany({ where: { clientId, responsibility, personId: { notIn: personIds } } });
      await tx.assignment.createMany({
        data: personIds.map((personId) => ({ clientId, responsibility, personId })),
        skipDuplicates: true,
      });
      await tx.assignmentNote.upsert({
        where: { clientId_responsibility: { clientId, responsibility } },
        create: { clientId, responsibility, note: input.note },
        update: { note: input.note },
      });
      const stranded = await tx.taskAssignee.findFirst({
        where: {
          task: { deletedAt: null, status: { notIn: ['published', 'done'] }, list: { folder: { clientId } } },
          person: { assignments: { none: { clientId } }, role: { not: 'founder' } },
        },
        include: { person: true },
      });
      if (stranded) throw new ConflictException(`Reassign ${stranded.person.name}'s open tasks for this client first.`);
      const { name } = await tx.client.findUniqueOrThrow({ where: { id: clientId } });
      await record(tx, 'client.team_changed', viewer.id, {
        client: name, responsibility, people: staff.map((p) => p.name),
      }, null, clientId);
    });
  }

  async setDeliverables(viewer: Viewer, clientId: string, { deliverables }: z.output<typeof setDeliverablesSchema>) {
    await this.demandManage(viewer, clientId);
    const firstTime = await this.db.$transaction(async (tx) => {
      const { count } = await tx.deliverable.deleteMany({ where: { clientId } });
      await tx.deliverable.createMany({ data: deliverables.map((d, position) => ({ ...d, clientId, position })) });
      const { name } = await tx.client.findUniqueOrThrow({ where: { id: clientId } });
      await record(tx, 'client.changed', viewer.id, { client: name, changed: ['deliverables'] }, null, clientId);
      return count === 0;
    });
    if (firstTime && deliverables.length) await this.months.replanFutureMonths(clientId, viewer.id);
  }

  async addContact(viewer: Viewer, clientId: string, { name, email }: z.output<typeof createContactSchema>) {
    await this.demandManage(viewer, clientId);
    const id = await this.db.$transaction(async (tx) => {
      const existing = await tx.person.findUnique({ where: { email } });
      if (existing && (existing.role !== 'client' || existing.clientId !== clientId || existing.active)) {
        throw new ConflictException('Someone already uses this email.');
      }
      const person = existing
        ? await tx.person.update({ where: { id: existing.id }, data: { name, active: true } })
        : await tx.person.create({ data: { name, email, role: 'client', clientId } });
      const client = await tx.client.findUniqueOrThrow({ where: { id: clientId } });
      await record(tx, 'contact.added', viewer.id, { name, client: client.name }, null, clientId);
      return person.id;
    });
    const text = `You can now see your upcoming posts and approve designs from ${AGENCY_NAME}.\n\nSign in with this email address:\n${env.WEB_ORIGIN}/sign-in`;
    this.mailer.send(email, `Your ${AGENCY_NAME} portal`, text).catch((error: unknown) =>
      this.logger.error(`Portal invitation failed: ${error instanceof Error ? error.name : 'unknown'}`),
    );
    return { id };
  }

  async removeContact(viewer: Viewer, clientId: string, personId: string) {
    await this.demandManage(viewer, clientId);
    await this.db.$transaction(async (tx) => {
      const person = await tx.person.findFirst({ where: { id: personId, clientId, role: 'client', active: true }, include: { client: true } });
      if (!person) throw new NotFoundException('Client login not found.');
      await tx.person.update({ where: { id: personId }, data: { active: false } });
      await tx.session.deleteMany({ where: { personId } });
      await tx.signInLink.deleteMany({ where: { personId } });
      await record(tx, 'contact.removed', viewer.id, { name: person.name, client: person.client?.name ?? '' }, null, clientId);
    });
  }

  async addMonth(viewer: Viewer, clientId: string, month: string) {
    await this.demandManage(viewer, clientId);
    this.months.assertPlannable(month);
    if (!(await this.months.planClient(clientId, month, viewer.id))) {
      throw new ConflictException(`${monthName(month)} is already set up.`);
    }
  }

  async addList(viewer: Viewer, folderId: string, input: z.output<typeof createListSchema>) {
    const folder = await this.db.folder.findUnique({ where: { id: folderId }, include: { lists: true } });
    if (!folder) throw new NotFoundException('Month not found.');
    await this.demandManage(viewer, folder.clientId);
    if (folder.lists.some((l) => l.name === input.name)) throw new ConflictException('A list with this name exists.');
    const { id } = await this.db.taskList.create({ data: { ...input, folderId, position: folder.lists.length } });
    return { id };
  }

  private async demandManage(viewer: Viewer, clientId: string) {
    demand(canManageClient(viewer, await this.access.link(viewer, clientId)));
  }

  private async load(viewer: Viewer, links: Map<string, ClientLink>, ids: string[]): Promise<ClientDto[]> {
    const open: Prisma.TaskWhereInput = {
      deletedAt: null,
      status: { notIn: ['published', 'done'] },
      ...(seesOnlyAssignedTasks(viewer.role) ? { assignees: { some: { personId: viewer.id } } } : {}),
    };
    const clients = await this.db.client.findMany({
      where: { id: { in: ids } },
      orderBy: { position: 'asc' },
      include: {
        folders: {
          orderBy: { month: 'desc' },
          include: { lists: { orderBy: { position: 'asc' }, include: { _count: { select: { tasks: { where: open } } } } } },
        },
      },
    });
    return clients.map(({ id, name, code, scope, folders, exitStartedOn, exitClosedOn }) => {
      const link = links.get(id) ?? { responsibilities: [], headReach: false };
      return {
        id, name, code, scope, exitState: exitClosedOn ? 'left' : exitStartedOn ? 'leaving' : null,
        folders: folders.map((f) => ({
          id: f.id, planned: f.plannedAt !== null, month: f.month, name: monthName(f.month),
          lists: f.lists.map((l) => ({ id: l.id, name: l.name, workflow: l.workflow, openTasks: l._count.tasks })),
        })),
        can: { manage: canManageClient(viewer, link), createTask: canCreateTask(viewer, link), discuss: canDiscuss(viewer, link) },
      };
    });
  }
}
