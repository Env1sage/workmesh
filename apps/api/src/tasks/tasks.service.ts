import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  addDays, allowedMoves, APPROVAL_LEAD_DAYS, canAttachDesign, canChangeCaption, canChangeDesign, canCreateTask, canEditTask, canOpenFile, canSeeTask, canUseStaffPortal, CAPTION_OPEN_STATUSES, createCommentSchema, createTaskSchema, isChangeRequest, mentionedIds,
  moveTaskSchema, seesOnlyAssignedTasks, STATUS_LABELS, taskQuerySchema, updateTaskSchema,
  type ClientLink, type PersonRef, type Status, type TaskDetailDto, type TaskDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { approverIds, contactIds, moveAlert, queueAlerts } from '../alerts/queue.js';
import { AccessService } from '../clients/access.service.js';
import { Db, record, type Tx } from '../common/db.js';
import { demand } from '../common/http.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { AlertKind } from '../generated/prisma/enums.js';

const include = {
  list: { include: { folder: { include: { client: true } } } },
  assignees: { include: { person: { select: { id: true, name: true } } }, orderBy: { person: { name: 'asc' } } },
  reviewer: { select: { id: true, name: true } },
  _count: { select: { comments: true, subtasks: { where: { deletedAt: null } } } },
  comments: { where: { fileId: { not: null }, resolved: false }, select: { file: { select: { version: true } } } },
} satisfies Prisma.TaskInclude;
type Row = Prisma.TaskGetPayload<{ include: typeof include }>;

const toRef = ({ id, name }: PersonRef): PersonRef => ({ id, name });
const toDay = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const toDate = (day: string | null) => (day ? new Date(`${day}T00:00:00Z`) : null);
const clientOf = (task: Row) => task.list.folder.client;
const openPins = (task: Row) => task.comments.filter((c) => c.file?.version === task.designVersion).length;
export const facts = (task: Row) => ({
  creatorId: task.creatorId,
  assigneeIds: task.assignees.map((a) => a.personId),
  workflow: task.list.workflow,
  status: task.status,
  clientHasReviewed: task.clientHasReviewed,
  reviewerId: task.reviewerId,
});

function toDto(viewer: Viewer, link: ClientLink, task: Row): TaskDto {
  const client = clientOf(task);
  return {
    id: task.id, ref: `${client.code}-${task.number}`, title: task.title, status: task.status,
    workflow: task.list.workflow, priority: task.priority,
    startDate: toDay(task.startDate), dueDate: toDay(task.dueDate), parentId: task.parentId,
    list: { id: task.list.id, name: task.list.name }, client: { id: client.id, name: client.name },
    assignees: task.assignees.map((a) => a.person), reviewer: task.reviewer,
    subtaskCount: task._count.subtasks, commentCount: task._count.comments,
    platform: task.platform, caption: task.caption, publishDate: toDay(task.publishDate), designUrl: task.designUrl,
    moves: allowedMoves(viewer, link, facts(task)), canEdit: canEditTask(viewer, link, facts(task)),
    canWriteCaption: canChangeCaption(viewer, link, facts(task)), canChangeDesign: canChangeDesign(viewer, link, facts(task)),
    designVersion: task.designVersion, openPins: openPins(task),
    statusSince: task.statusSince.toISOString(), changesRequested: task.changesRequested,
  };
}

const dueBefore = (publishDate: string) => addDays(publishDate, -APPROVAL_LEAD_DAYS);

function assertPublishable(workflow: string, publishDate: string | null | undefined) {
  if (publishDate && workflow !== 'publishing') throw new BadRequestException('Only posts have a planned date.');
}

function assertDateOrder(start: Date | null, due: Date | null) {
  if (start && due && start > due) throw new BadRequestException('The due date is before the start date.');
}

@Injectable()
export class TasksService {
  constructor(private readonly db: Db, private readonly access: AccessService) {}

  async list(viewer: Viewer, query: z.output<typeof taskQuerySchema>): Promise<TaskDto[]> {
    const { tasks } = await this.search(viewer, {
      ...(query.listId ? { listId: query.listId } : {}),
      ...(query.clientId ? { list: { folder: { clientId: query.clientId } } } : {}),
      ...(query.publishFrom || query.publishTo
        ? { publishDate: { gte: toDate(query.publishFrom ?? null) ?? undefined, lte: toDate(query.publishTo ?? null) ?? undefined } }
        : {}),
      ...(query.mine ? { assignees: { some: { personId: viewer.id } } } : {}),
    }, 1000);
    return tasks;
  }

  open(viewer: Viewer) {
    return this.search(viewer, { status: { notIn: ['published', 'done'] } });
  }

  ofMonth(viewer: Viewer, month: string) {
    return this.search(viewer, { list: { folder: { month } } });
  }

  async visible(viewer: Viewer, ids: string[]) {
    return (await this.search(viewer, { id: { in: ids } })).tasks;
  }

  private async search(viewer: Viewer, where: Prisma.TaskWhereInput, take?: number) {
    const links = await this.access.links(viewer);
    const rows = await this.db.task.findMany({
      where: {
        AND: [
          { deletedAt: null, list: { folder: { clientId: { in: [...links.keys()] } } } },
          seesOnlyAssignedTasks(viewer.role) ? { assignees: { some: { personId: viewer.id } } } : {},
          where,
        ],
      },
      include,
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { number: 'asc' }],
      take,
    });
    const tasks = rows.flatMap((task) => {
      const link = links.get(clientOf(task).id);
      return link ? [toDto(viewer, link, task)] : [];
    });
    return { tasks, links };
  }

  async detail(viewer: Viewer, id: string): Promise<TaskDetailDto> {
    const { task, link } = await this.find(viewer, id);
    const [subtasks, comments, events, creator, assignable, designs, references, mentionable] = await Promise.all([
      this.db.task.findMany({ where: { parentId: id, deletedAt: null }, include, orderBy: { number: 'asc' } }),
      this.db.comment.findMany({
        where: { taskId: id }, orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true } } },
      }),
      this.db.activity.findMany({
        where: { taskId: id }, orderBy: { at: 'asc' }, include: { actor: { select: { id: true, name: true } } },
      }),
      task.creatorId ? this.db.person.findUnique({ where: { id: task.creatorId }, select: { id: true, name: true } }) : null,
      canEditTask(viewer, link, facts(task)) ? this.assignable(clientOf(task).id) : [],
      this.db.design.findMany({
        where: { taskId: id },
        orderBy: { version: 'desc' },
        include: { uploader: { select: { id: true, name: true } }, files: { select: { id: true }, orderBy: { position: 'asc' } } },
      }),
      this.db.reference.findMany({ where: { taskId: id }, orderBy: { createdAt: 'asc' }, include: { uploader: { select: { id: true, name: true } } } }),
      this.mentionable(task),
    ]);
    const file = (r: (typeof references)[number]) => ({
      id: r.id, name: r.name, size: r.size, at: r.createdAt.toISOString(), by: r.uploader, canOpen: canOpenFile(viewer, r),
      canRemove: r.uploaderId === viewer.id || canEditTask(viewer, link, facts(task)),
    });
    const canResolveAny = canAttachDesign(viewer, link, facts(task));
    return {
      ...toDto(viewer, link, task),
      description: task.description,
      createdBy: creator,
      subtasks: subtasks.filter((s) => canSeeTask(viewer, link, facts(s))).map((s) => toDto(viewer, link, s)),
      comments: comments.map((c) => ({
        id: c.id, at: c.createdAt.toISOString(), author: c.author, body: c.body,
        pin: c.fileId && c.x !== null && c.y !== null
          ? { fileId: c.fileId, x: c.x, y: c.y, resolved: c.resolved, canResolve: canResolveAny || c.authorId === viewer.id }
          : null,
      })),
      designs: designs.map((d) => ({ version: d.version, at: d.createdAt.toISOString(), by: d.uploader, files: d.files })),
      events: events.map((e) => ({
        id: e.id, at: e.at.toISOString(), actor: e.actor, type: e.type, detail: e.detail as Record<string, unknown>,
      })),
      assignable: assignable.map(toRef),
      seniors: assignable.filter((p) => !seesOnlyAssignedTasks(p.role) && !facts(task).assigneeIds.includes(p.id)).map(toRef),
      mentionable: mentionable.map(toRef),
      references: references.filter((r) => !r.isSource).map(file),
      sources: references.filter((r) => r.isSource).map(file),
      canAddReferences: canResolveAny,
    };
  }

  async create(viewer: Viewer, input: z.output<typeof createTaskSchema>) {
    const list = await this.db.taskList.findUnique({ where: { id: input.listId }, include: { folder: true } });
    if (!list) throw new NotFoundException('List not found.');
    const { clientId } = list.folder;
    demand(canCreateTask(viewer, await this.access.link(viewer, clientId)));
    if (input.parentId) {
      const parent = await this.db.task.findFirst({ where: { id: input.parentId, listId: list.id, deletedAt: null } });
      if (!parent) throw new NotFoundException('Parent task not found.');
      if (parent.parentId) throw new ConflictException('Subtasks cannot have their own subtasks.');
    }
    const { assigneeIds, startDate, dueDate, publishDate, ...fields } = input;
    assertPublishable(list.workflow, publishDate);
    const dates = {
      startDate: toDate(startDate),
      dueDate: toDate(dueDate ?? (publishDate && dueBefore(publishDate))),
      publishDate: toDate(publishDate),
    };
    assertDateOrder(dates.startDate, dates.dueDate);
    const ids = await this.checkAssignees(clientId, assigneeIds);
    if (input.reviewerId) await this.checkReviewer(clientId, input.reviewerId, ids);
    return this.db.$transaction(async (tx) => {
      const { taskCounter } = await tx.client.update({ where: { id: clientId }, data: { taskCounter: { increment: 1 } } });
      const task = await tx.task.create({
        data: {
          ...fields, ...dates, number: taskCounter, creatorId: viewer.id,
          assignees: { create: ids.map((personId) => ({ personId })) },
        },
      });
      await queueAlerts(tx, 'assigned', viewer.id, ids.map((personId) => ({ taskId: task.id, personId })));
      await record(tx, 'task.created', viewer.id, { title: task.title }, task.id);
      return { id: task.id };
    });
  }

  async update(viewer: Viewer, id: string, input: z.output<typeof updateTaskSchema>) {
    const { task, link } = await this.find(viewer, id);
    if (input.designUrl !== undefined) {
      demand(canChangeDesign(viewer, link, facts(task)), 'This design is locked. Request changes first to replace it.');
    }
    if (input.caption !== undefined) {
      demand(canChangeCaption(viewer, link, facts(task)), 'The client has this caption. Request changes first to edit it.');
    }
    demand(
      canEditTask(viewer, link, facts(task)) ||
        Object.keys(input).every(
          (field) => field === 'caption' || field === 'designUrl',
        ),
    );
    const { assigneeIds, startDate, publishDate, ...rest } = input;
    assertPublishable(task.list.workflow, publishDate);
    const oldPublish = toDay(task.publishDate);
    const dueFollows = publishDate && (!task.dueDate || (oldPublish && toDay(task.dueDate) === dueBefore(oldPublish)));
    const { dueDate = dueFollows ? dueBefore(publishDate) : undefined, ...fields } = rest;
    const dates = {
      ...(publishDate === undefined ? {} : { publishDate: toDate(publishDate) }),
      startDate: startDate === undefined ? task.startDate : toDate(startDate),
      dueDate: dueDate === undefined ? task.dueDate : toDate(dueDate),
    };
    assertDateOrder(dates.startDate, dates.dueDate);
    const ids = assigneeIds && (await this.checkAssignees(clientOf(task).id, assigneeIds, facts(task).assigneeIds));
    const waiting = task.status === 'senior_review';
    if (input.reviewerId === null && waiting) throw new ConflictException('This is waiting for senior review. Choose another senior instead.');
    const reviewerId = input.reviewerId === undefined ? task.reviewerId : input.reviewerId;
    if (reviewerId && (ids || input.reviewerId)) {
      await this.checkReviewer(clientOf(task).id, reviewerId, ids ?? facts(task).assigneeIds, task.reviewerId);
    }
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { id, deletedAt: null, ...(input.reviewerId === undefined ? {} : { status: task.status }), ...(input.caption === undefined ? {} : { status: { in: CAPTION_OPEN_STATUSES } }) },
        data: { ...fields, ...dates },
      });
      if (!count) throw new ConflictException('This task was just moved. Reload and try again.');
      if (ids) {
        await tx.taskAssignee.deleteMany({ where: { taskId: id, personId: { notIn: ids } } });
        await tx.taskAssignee.createMany({ data: ids.map((personId) => ({ taskId: id, personId })), skipDuplicates: true });
        const added = ids.filter((personId) => !facts(task).assigneeIds.includes(personId));
        await queueAlerts(tx, 'assigned', viewer.id, added.map((personId) => ({ taskId: id, personId })));
      }
      if (waiting && input.reviewerId && input.reviewerId !== task.reviewerId) {
        await queueAlerts(tx, 'senior_review', viewer.id, [{ taskId: id, personId: input.reviewerId }]);
      }
      await record(tx, 'task.changed', viewer.id, { title: task.title, changed: Object.keys(input) }, id);
    });
  }

  async move(viewer: Viewer, id: string, { status: to, note, version }: z.output<typeof moveTaskSchema>) {
    const { task, link } = await this.find(viewer, id);
    demand(
      allowedMoves(viewer, link, facts(task)).includes(to),
      `You cannot move this from ${STATUS_LABELS[task.status]} to ${STATUS_LABELS[to]}.`,
    );
    if (to === 'scheduled' && !task.publishDate) throw new BadRequestException('Set the planned date first.');
    if (isChangeRequest(task.status, to) && !note && !openPins(task)) throw new BadRequestException('Say what needs to change, or pin a note to the design.');
    await this.transition(task, to, viewer.id, { note, version, byClient: false });
  }

  async transition(task: Row, to: Status, actorId: string, { note, version, byClient }: { note: string; version?: number; byClient: boolean }) {
    const alert = moveAlert(task.status, to);
    const { id, designVersion } = task;
    const clientId = clientOf(task).id;
    const mentioned = note && !byClient ? mentionedIds(note, await this.mentionable(task)) : [];
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({
        where: { id, status: task.status, reviewerId: task.reviewerId, designVersion: version ?? designVersion, deletedAt: null },
        data: {
          status: to, statusSince: new Date(), changesRequested: alert === 'changes',
          ...(task.status === 'client_review' ? { clientHasReviewed: true } : {}),
        },
      });
      if (!count) throw new ConflictException('This task or its design just changed. Reload and try again.');
      if (to === 'client_review' || to === 'ready') {
        await tx.design.updateMany({ where: { taskId: id, version: designVersion, sharedAt: null }, data: { sharedAt: new Date() } });
      }
      const notify = (kind: AlertKind, people: string[]) =>
        queueAlerts(tx, kind, actorId, [...new Set(people)].map((personId) => ({ taskId: id, personId })));
      if (alert === 'review') await notify('review', await approverIds(tx, clientId));
      else if (alert === 'senior_review') await notify(alert, task.reviewerId ? [task.reviewerId] : []);
      else if (alert) await notify(alert, [...facts(task).assigneeIds, ...(byClient ? await approverIds(tx, clientId) : [])]);
      if (to === 'client_review' && task.list.workflow === 'publishing') await notify('client_approval', await contactIds(tx, clientId));
      await notify('mention', mentioned);
      if (note) await tx.comment.create({ data: { taskId: id, authorId: actorId, body: note } });
      await record(tx, 'task.moved', actorId, {
        title: task.title, from: task.status, to, ...(designVersion ? { version: designVersion } : {}), ...(byClient ? { byClient } : {}),
      }, id);
    });
  }

  row(id: string) {
    return this.db.task.findUniqueOrThrow({ where: { id }, include });
  }

  async waitingForClient(contact: Viewer & { clientId: string | null }, ids: string[]) {
    const rows = await this.db.task.findMany({
      where: { id: { in: ids }, deletedAt: null, status: 'client_review', list: { folder: { clientId: contact.clientId ?? undefined } } },
      include,
    });
    return contact.clientId ? rows.map((row) => toDto(contact, { responsibilities: [], headReach: false }, row)) : [];
  }

  async comment(viewer: Viewer, id: string, { body, pin }: z.output<typeof createCommentSchema>) {
    const { task } = await this.find(viewer, id);
    if (pin && !(await this.db.designFile.findFirst({ where: { id: pin.fileId, taskId: id } }))) {
      throw new BadRequestException('That design is not on this task.');
    }
    const mentioned = mentionedIds(body, await this.mentionable(task));
    return this.db.$transaction(async (tx) => {
      const comment = await tx.comment.create({ data: { taskId: id, authorId: viewer.id, body, ...pin } });
      await queueAlerts(tx, 'mention', viewer.id, mentioned.map((personId) => ({ taskId: id, personId })));
      return { id: comment.id };
    });
  }

  async resolvePin(viewer: Viewer, id: string, commentId: string, resolved: boolean) {
    const { task, link } = await this.find(viewer, id);
    const pin = await this.db.comment.findFirst({ where: { id: commentId, taskId: id, fileId: { not: null } } });
    if (!pin) throw new NotFoundException('Note not found.');
    demand(pin.authorId === viewer.id || canAttachDesign(viewer, link, facts(task)));
    await this.db.$transaction(async (tx) => {
      await tx.comment.update({ where: { id: commentId }, data: { resolved } });
      await record(tx, resolved ? 'pin.resolved' : 'pin.reopened', viewer.id, { title: task.title }, id);
    });
  }

  async remove(viewer: Viewer, id: string) {
    const { task, link } = await this.find(viewer, id);
    demand(canEditTask(viewer, link, facts(task)));
    await this.db.$transaction(async (tx) => {
      await tx.task.updateMany({ where: { OR: [{ id }, { parentId: id }], deletedAt: null }, data: { deletedAt: new Date() } });
      await record(tx, 'task.deleted', viewer.id, { title: task.title }, id);
    });
  }

  async find(viewer: Viewer, id: string) {
    const [task, links] = await Promise.all([
      this.db.task.findFirst({ where: { id, deletedAt: null }, include }),
      this.access.links(viewer),
    ]);
    const link = task && links.get(clientOf(task).id);
    if (!task || !link || !canSeeTask(viewer, link, facts(task))) throw new NotFoundException('Task not found.');
    return { task, link };
  }

  private async assignable(clientId: string, tx: Tx = this.db) {
    const people = await tx.person.findMany({
      where: { active: true, OR: [{ role: 'founder' }, { assignments: { some: { clientId } } }] },
      orderBy: { name: 'asc' },
    });
    return people.filter((p) => canUseStaffPortal(p.role));
  }

  /** Only people who can open the task. */
  private async mentionable(task: Row) {
    const { assigneeIds } = facts(task);
    return (await this.access.staff(clientOf(task).id)).filter((p) => !seesOnlyAssignedTasks(p.role) || assigneeIds.includes(p.id));
  }

  private async checkReviewer(clientId: string, reviewerId: string, assigneeIds: string[], already: string | null = null) {
    if (assigneeIds.includes(reviewerId)) throw new ConflictException('The senior reviewer cannot be one of the people doing the work.');
    const seniors = (await this.assignable(clientId)).filter((p) => !seesOnlyAssignedTasks(p.role));
    if (reviewerId !== already && !seniors.some((p) => p.id === reviewerId)) {
      throw new ConflictException("Choose a senior from the client's team.");
    }
  }

  private async checkAssignees(clientId: string, ids: string[], already: string[] = []) {
    const allowed = new Set([...already, ...(await this.assignable(clientId)).map((p) => p.id)]);
    if (ids.some((id) => !allowed.has(id))) {
      throw new ConflictException("Add this person to the client's team before giving them a task.");
    }
    return [...new Set(ids)];
  }
}
