import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { addDays, AGENCY_NAME, canDiscuss, canUseStaffPortal, deadline, type TaskDto, type Viewer } from '@workmesh/contracts';
import { Mailer } from '../auth/mailer.js';
import { AccessService } from '../clients/access.service.js';
import { Db } from '../common/db.js';
import { env } from '../common/env.js';
import type { AlertKind } from '../generated/prisma/enums.js';
import { agencyToday } from '../months/months.service.js';
import { TasksService } from '../tasks/tasks.service.js';
import { approverIds } from './queue.js';

const SEND_EVERY_MS = 2 * 60_000;
const GIVE_UP_MS = 24 * 60 * 60_000;
const DIGEST_FROM_HOUR = 9;
const DIGEST_UNTIL_HOUR = 18;
const MAX_LINES = 20;

const KINDS: Record<AlertKind, { heading: string; stillTrue: (task: TaskDto, personId: string) => boolean }> = {
  mention: { heading: 'Mentioned you', stillTrue: () => true },
  senior_review: { heading: 'Waiting for your senior review', stillTrue: (t, id) => t.status === 'senior_review' && t.reviewer?.id === id },
  review: { heading: 'Waiting for your approval', stillTrue: (t) => t.status === 'account_review' },
  changes: { heading: 'Changes requested', stillTrue: (t) => t.status === 'in_progress' },
  assigned: { heading: 'New task', stillTrue: (t, id) => t.assignees.some((a) => a.id === id) && t.status !== 'published' && t.status !== 'done' },
  client_approval: { heading: 'Ready for your approval', stillTrue: (t) => t.status === 'client_review' },
  approved: { heading: 'Approved', stillTrue: (t) => t.status !== 'todo' && t.status !== 'in_progress' },
};

const agencyHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
const weekday = (day: string) => new Date(day).getUTCDay();
const formatDay = (day: string) => new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function line(task: TaskDto, forClient: boolean) {
  if (forClient) {
    return `- ${task.title}${task.publishDate ? `, planned for ${formatDay(task.publishDate)}` : ''}\n  ${env.WEB_ORIGIN}/portal?post=${task.id}`;
  }
  const due = deadline(task);
  return `- ${task.title} (${task.client.name}, ${task.ref})${due ? `, due ${formatDay(due)}` : ''}\n  ${env.WEB_ORIGIN}/?task=${task.id}`;
}

interface Item { title: string; text: string }
interface Section { heading: string; items: Item[] }
const item = (task: TaskDto, forClient = false): Item => ({ title: task.title, text: line(task, forClient) });

function letter(sections: Section[]) {
  return sections
    .filter((s) => s.items.length)
    .map(({ heading, items }) => {
      const more = items.length > MAX_LINES ? `\n- and ${items.length - MAX_LINES} more` : '';
      return `${heading}\n${items.slice(0, MAX_LINES).map((i) => i.text).join('\n')}${more}`;
    })
    .join('\n\n');
}

@Injectable()
export class AlertsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AlertsService.name);
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(private readonly db: Db, private readonly tasks: TasksService, private readonly mailer: Mailer, private readonly access: AccessService) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), SEND_EVERY_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.sendPending();
      const hour = agencyHour();
      if (hour >= DIGEST_FROM_HOUR && hour < DIGEST_UNTIL_HOUR) await this.sendDigests(agencyToday());
    } catch (error) {
      this.logFailure(error);
    } finally {
      this.busy = false;
    }
  }

  async sendPending() {
    const alerts = await this.db.alert.findMany({
      where: { sentAt: null, createdAt: { gt: new Date(Date.now() - GIVE_UP_MS) } },
      orderBy: { createdAt: 'asc' },
      include: { person: true },
    });
    for (const mine of Map.groupBy(alerts, (a) => a.personId).values()) {
      const { person } = mine[0]!;
      try {
        if (person.active && person.email) {
          const forClient = person.role === 'client';
          const ids = mine.flatMap((a) => a.taskId ?? []);
          const found = forClient ? await this.tasks.waitingForClient(person, ids) : await this.tasks.visible(person, ids);
          const tasks = new Map(found.map((t) => [t.id, t]));
          const sections: Section[] = (Object.keys(KINDS) as AlertKind[]).map((kind) => ({
            heading: KINDS[kind].heading,
            items: [...new Set(mine.filter((a) => a.kind === kind).flatMap((a) => a.taskId ?? []))]
              .flatMap((id) => tasks.get(id) ?? [])
              .filter((t) => KINDS[kind].stillTrue(t, person.id))
              .map((t) => item(t, forClient)),
          }));
          sections.push({ heading: 'Mentioned you in a client discussion', items: await this.discussions(person, mine.flatMap((a) => a.clientId ?? [])) });
          const filled = sections.filter((s) => s.items.length);
          const total = filled.reduce((sum, s) => sum + s.items.length, 0);
          if (total) {
            const subject = total === 1
              ? `${filled[0]!.heading}: ${filled[0]!.items[0]!.title}`
              : `${forClient ? AGENCY_NAME : 'WorkMesh'}: ${filled.map((s) => `${s.heading.toLowerCase()} (${s.items.length})`).join(', ')}`;
            await this.mailer.send(person.email, subject, letter(filled));
          }
        }
        await this.db.alert.updateMany({ where: { id: { in: mine.map((a) => a.id) } }, data: { sentAt: new Date() } });
      } catch (error) {
        this.logFailure(error);
      }
    }
  }

  /** Only clients whose discussion this person can still open. */
  private async discussions(person: Viewer, clientIds: string[]): Promise<Item[]> {
    if (!clientIds.length) return [];
    const links = await this.access.links(person);
    const clients = await this.db.client.findMany({ where: { id: { in: clientIds } } });
    return clients.flatMap(({ id, name }) => {
      const link = links.get(id);
      return link && canDiscuss(person, link) ? [{ title: name, text: `- ${name}\n  ${env.WEB_ORIGIN}/c/${id}` }] : [];
    });
  }

  async sendDigests(today: string) {
    if ([0, 6].includes(weekday(today))) return;
    const date = new Date(today);
    const people = await this.db.person.findMany({
      where: { active: true, email: { not: null }, OR: [{ digestOn: null }, { digestOn: { lt: date } }] },
    });
    const clients = await this.db.client.findMany({ select: { id: true } });
    const approvers = new Map(await Promise.all(clients.map(async ({ id }) => [id, await approverIds(this.db, id)] as const)));
    const nextWorkingDay = addDays(today, weekday(today) === 5 ? 3 : 1);

    for (const person of people) {
      if (!canUseStaffPortal(person.role)) continue;
      try {
        const { tasks } = await this.tasks.open(person);
        const making = tasks.filter((t) => ['todo', 'in_progress'].includes(t.status) && t.assignees.some((a) => a.id === person.id));
        const approving = tasks.filter((t) => approvers.get(t.client.id)?.includes(person.id));
        const due = (from: string, to: string) => making.filter((t) => t.dueDate && t.dueDate >= from && t.dueDate <= to);
        const text = letter([
          { heading: 'Overdue', tasks: due('', addDays(today, -1)) },
          { heading: 'Due today', tasks: due(today, today) },
          { heading: 'Due next', tasks: due(addDays(today, 1), nextWorkingDay) },
          { heading: 'Waiting for your senior review', tasks: tasks.filter((t) => t.status === 'senior_review' && t.reviewer?.id === person.id) },
          { heading: 'Waiting for your approval', tasks: approving.filter((t) => t.status === 'account_review') },
          { heading: 'Waiting for the client', tasks: approving.filter((t) => t.status === 'client_review') },
          { heading: 'Approved posts to publish', tasks: approving.filter((t) => ['ready', 'scheduled'].includes(t.status) && t.publishDate && t.publishDate <= today) },
        ].map((s) => ({ heading: s.heading, items: s.tasks.map((t) => item(t)) })));
        if (text) await this.mailer.send(person.email!, `Your day in WorkMesh: ${formatDay(today)}`, text);
        await this.db.person.update({ where: { id: person.id }, data: { digestOn: date } });
      } catch (error) {
        this.logFailure(error);
      }
    }
  }

  private logFailure(error: unknown) {
    this.logger.error(`Alert email failed: ${error instanceof Error ? error.name : 'unknown'}`);
  }
}
