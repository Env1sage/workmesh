import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import {
  addMonths, decisionSchema, filesUnlocked, FINAL_STATUSES, onlyDues, portalStatus,
  type ClientInvoiceDto, type PortalDto, type PortalFinalsDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Db, record } from '../common/db.js';
import type { Client } from '../generated/prisma/client.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import { toClientInvoice } from '../invoices/invoices.service.js';
import { agencyToday } from '../months/months.service.js';
import { TasksService } from '../tasks/tasks.service.js';
import { previewPath } from './watermark.js';

const VISIT_MS = 30 * 60_000;
const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

interface Billed { month: string; paidOn: unknown }

/** After a client has left with nothing owed, every month opens, invoiced or not. */
const isUnlocked = (month: string, invoices: Billed[], client: Client) =>
  client.exitClosedOn ? invoices.every((i) => i.paidOn !== null)
  : !onlyDues(client.exitStartedOn !== null, invoices) && filesUnlocked(invoices.filter((i) => i.month === month).map(({ paidOn }) => ({ paidOn, cancelled: false })));

@Injectable()
export class PortalService {
  constructor(private readonly db: Db, private readonly tasks: TasksService) {}

  async overview(viewer: Viewer): Promise<PortalDto> {
    const { client, ...person } = await this.contact(viewer);
    const since = `${addMonths(agencyToday().slice(0, 7), -1)}-01`;
    const invoices = await this.db.invoice.findMany({
      where: { clientId: client.id, cancelledAt: null }, orderBy: [{ dueOn: 'desc' }, { number: 'desc' }],
    }).then((rows) => rows.map(toClientInvoice));
    const shared = { client: { name: client.name }, person: { id: person.id, name: person.name } };
    if (onlyDues(client.exitStartedOn !== null, invoices)) return { ...shared, onlyDues: true, invoices: invoices.filter((i) => !i.paidOn), finals: [], posts: [] };
    const tasks = await this.db.task.findMany({
      where: {
        ...this.posts(client.id),
        OR: [{ publishDate: { gte: new Date(since) } }, { status: 'client_review' }],
      },
      orderBy: [{ publishDate: { sort: 'asc', nulls: 'last' } }, { number: 'asc' }],
      include: {
        designs: {
          where: { sharedAt: { not: null } }, orderBy: { version: 'desc' }, take: 1,
          include: { files: { select: { id: true }, orderBy: { position: 'asc' } } },
        },
        comments: { where: { author: { clientId: client.id } }, orderBy: { createdAt: 'asc' }, include: { author: true } },
      },
    });
    return {
      ...shared, onlyDues: false, invoices,
      finals: await this.finals(client, invoices),
      posts: tasks.map((t) => {
        const status = portalStatus(t.status);
        const [design] = t.designs;
        return {
          id: t.id, title: t.title, status, platform: t.platform, brief: t.description, version: t.designVersion,
          publishDate: t.publishDate?.toISOString().slice(0, 10) ?? null,
          caption: status === 'planned' || status === 'in_progress' ? '' : t.caption,
          design: design ? { version: design.version, files: design.files } : null,
          feedback: t.comments.map((c) => ({ id: c.id, at: c.createdAt.toISOString(), author: c.author.name, body: c.body })),
        };
      }),
    };
  }

  async decide(viewer: Viewer, id: string, { approve, note, version }: z.output<typeof decisionSchema>) {
    const client = await this.openClient(viewer);
    if (!(await this.db.task.findFirst({ where: { id, ...this.posts(client.id) } }))) throw new NotFoundException('Post not found.');
    if (!approve && !note) throw new BadRequestException('Tell us what you would like changed.');
    const task = await this.tasks.row(id);
    if (task.status !== 'client_review') throw new ConflictException('This post is not waiting for your approval any more.');
    await this.tasks.transition(task, approve ? 'ready' : 'in_progress', viewer.id, { note, version, byClient: true });
  }

  async preview(viewer: Viewer, fileId: string, isCover: boolean) {
    const client = await this.openClient(viewer);
    const file = await this.db.designFile.findFirst({
      where: { id: fileId, design: { sharedAt: { not: null }, task: this.posts(client.id) } },
      include: { design: { include: { task: true } } },
    });
    if (!file) throw new NotFoundException('Design not found.');
    const name = await previewPath(UPLOAD_DIR, file.id, client.name).catch(() => {
      throw new UnprocessableEntityException('This image cannot be shown. Ask your account manager to upload it again.');
    });
    if (!isCover) await this.recordView(viewer.id, file.taskId, file.version, file.design.task.title);
    return name;
  }

  async finalFile(viewer: Viewer, fileId: string) {
    const { client } = await this.contact(viewer);
    const file = await this.db.designFile.findFirst({
      where: { id: fileId, design: { sharedAt: { not: null }, task: { ...this.posts(client.id), status: { in: FINAL_STATUSES } } } },
      include: { design: { include: { task: { include: { list: { include: { folder: true } } } } } } },
    });
    const task = file?.design.task;
    if (!file || !task || file.version !== task.designVersion) throw new NotFoundException('File not found.');
    await this.demandPaid(client, task.list.folder.month);
    await record(this.db, 'file.downloaded', viewer.id, { title: task.title, version: file.version }, task.id);
    return { name: file.id, contentType: file.contentType, filename: `${task.title} ${file.position + 1}.${EXTENSIONS[file.contentType]}` };
  }

  async sourceFile(viewer: Viewer, id: string) {
    const { client } = await this.contact(viewer);
    const file = await this.db.reference.findFirst({
      where: { id, isSource: true, task: { ...this.posts(client.id), status: { in: FINAL_STATUSES } } },
      include: { task: { include: { list: { include: { folder: true } } } } },
    });
    if (!file) throw new NotFoundException('File not found.');
    await this.demandPaid(client, file.task.list.folder.month);
    await record(this.db, 'file.downloaded', viewer.id, { title: file.task.title, name: file.name }, file.taskId);
    return file.name;
  }

  private async demandPaid(client: Client, month: string) {
    if (!isUnlocked(month, await this.db.invoice.findMany({ where: { clientId: client.id, cancelledAt: null } }), client)) {
      throw new ForbiddenException('Final files unlock when the invoice for this month is paid.');
    }
  }

  /** The viewer's client, unless they are leaving with money still owed. */
  private async openClient(viewer: Viewer) {
    const { client } = await this.contact(viewer);
    if (onlyDues(client.exitStartedOn !== null, await this.db.invoice.findMany({ where: { clientId: client.id, cancelledAt: null } }))) {
      throw new ForbiddenException('This opens again once your invoices are paid.');
    }
    return client;
  }

  private async finals(client: Client, invoices: ClientInvoiceDto[]): Promise<PortalFinalsDto[]> {
    const tasks = await this.db.task.findMany({
      where: { ...this.posts(client.id), status: { in: FINAL_STATUSES }, OR: [{ designVersion: { gt: 0 } }, { references: { some: { isSource: true } } }] },
      orderBy: [{ publishDate: { sort: 'asc', nulls: 'last' } }, { number: 'asc' }],
      include: {
        list: { include: { folder: true } },
        references: { where: { isSource: true }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, size: true } },
        designs: { orderBy: { version: 'desc' }, take: 1, include: { files: { select: { id: true }, orderBy: { position: 'asc' } } } },
      },
    });
    return [...Map.groupBy(tasks, (t) => t.list.folder.month)]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([month, inMonth]) => ({
        month,
        unlocked: isUnlocked(month, invoices, client),
        posts: inMonth.map((t) => ({ id: t.id, title: t.title, files: t.designs[0]?.files ?? [], sources: t.references })),
      }));
  }

  /** One entry per visit, even though a design can load ten images at once. */
  private async recordView(personId: string, taskId: string, version: number, title: string) {
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${personId}:${taskId}`}))`;
      const seen = await tx.activity.findFirst({
        where: {
          type: 'design.viewed', actorId: personId, taskId, at: { gt: new Date(Date.now() - VISIT_MS) },
          detail: { path: ['version'], equals: version },
        },
      });
      if (!seen) await record(tx, 'design.viewed', personId, { title, version }, taskId);
    });
  }

  private posts(clientId: string) {
    return { deletedAt: null, parentId: null, list: { workflow: 'publishing' as const, folder: { clientId } } };
  }

  private async contact(viewer: Viewer) {
    const person = await this.db.person.findUniqueOrThrow({ where: { id: viewer.id }, include: { client: true } });
    if (!person.client) throw new NotFoundException('Client not found.');
    return { id: person.id, name: person.name, client: person.client };
  }
}
