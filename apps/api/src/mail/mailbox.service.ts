import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DAILY_RECIPIENTS, MAX_MAIL_MB, threadQuerySchema, updateThreadSchema,
  type MailboxDto, type MailMessageDto, type MailPerson, type ThreadDto, type ThreadPageDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Mailer } from '../auth/mailer.js';
import { AccessService } from '../clients/access.service.js';
import { Db, type Tx } from '../common/db.js';
import { demand } from '../common/http.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import type { sendMailSchema } from '@workmesh/contracts';
import type { MailAttachment, MailMessage, Prisma } from '../generated/prisma/client.js';

const PER_PAGE = 50;
const DAY_MS = 24 * 60 * 60_000;

export interface StoredFile { fileId: string; name: string; type: string; size: number }
export interface NewMail {
  messageId: string; references: string[]; from: MailPerson; to: MailPerson[]; cc: MailPerson[]; bcc?: MailPerson[];
  subject: string; text: string; html: string | null; warning?: string | null; files: StoredFile[];
}

const people = (value: Prisma.JsonValue) => value as unknown as MailPerson[];
const json = (value: MailPerson | MailPerson[]) => value as unknown as Prisma.InputJsonValue;
const label = (p: MailPerson) => p.name || p.address;
const openTo = (viewer: Viewer) => ({ active: true, OR: [{ ownerId: viewer.id }, { members: { some: { personId: viewer.id } } }] });

@Injectable()
export class MailboxService {
  constructor(private readonly db: Db, private readonly mailer: Mailer, private readonly access: AccessService) {}

  async list(viewer: Viewer): Promise<MailboxDto[]> {
    const boxes = await this.db.mailbox.findMany({
      where: openTo(viewer),
      include: { addresses: { orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }] }, _count: { select: { messages: { where: { folder: 'inbox', read: false } } } } },
      orderBy: { createdAt: 'asc' },
    });
    return boxes
      .map((b) => ({
        id: b.id, name: b.name, address: b.addresses[0]!.address, aliases: b.addresses.slice(1).map((a) => a.address),
        personal: b.ownerId === viewer.id, unread: b._count.messages, signature: b.signature,
      }))
      .sort((a, b) => Number(b.personal) - Number(a.personal));
  }

  /** Colleagues, and the contacts of clients this person can open. */
  async contacts(viewer: Viewer): Promise<MailPerson[]> {
    const links = await this.access.links(viewer);
    const [colleagues, clients] = await Promise.all([
      this.db.mailbox.findMany({ where: { active: true }, include: { addresses: { where: { isMain: true } } }, orderBy: { name: 'asc' } }),
      this.db.person.findMany({ where: { active: true, email: { not: null }, clientId: { in: [...links.keys()] } }, include: { client: true }, orderBy: { name: 'asc' } }),
    ]);
    return [
      ...colleagues.map((b) => ({ name: b.name, address: b.addresses[0]!.address })),
      ...clients.map((p) => ({ name: `${p.name}, ${p.client!.name}`, address: p.email! })),
    ];
  }

  async setSignature(viewer: Viewer, id: string, signature: string) {
    await this.open(viewer, id);
    await this.db.mailbox.update({ where: { id }, data: { signature } });
  }

  async threads(viewer: Viewer, id: string, { folder, q, page }: z.output<typeof threadQuerySchema>): Promise<ThreadPageDto> {
    await this.open(viewer, id);
    const contains = { contains: q, mode: 'insensitive' as const };
    const where: Prisma.MailMessageWhereInput = { mailboxId: id, folder, ...(q ? { OR: [{ subject: contains }, { people: contains }, { text: contains }] } : {}) };
    const [groups, all] = await Promise.all([
      this.db.mailMessage.groupBy({ by: ['threadId'], where, _max: { at: true }, orderBy: { _max: { at: 'desc' } }, skip: page * PER_PAGE, take: PER_PAGE }),
      this.db.mailMessage.findMany({ where, distinct: ['threadId'], select: { threadId: true } }),
    ]);
    const messages = await this.db.mailMessage.findMany({
      where: { mailboxId: id, threadId: { in: groups.map((g) => g.threadId) }, ...(folder === 'trash' || folder === 'spam' ? { folder } : { folder: { notIn: ['trash', 'spam'] } }) },
      omit: { html: true }, include: { _count: { select: { attachments: true } } }, orderBy: { at: 'asc' },
    });
    const clientOf = await this.clientFinder(viewer, messages);
    const threads = groups.map(({ threadId }): ThreadDto => {
      const items = messages.filter((m) => m.threadId === threadId);
      const last = items.at(-1)!;
      const others = items.flatMap((m) => (m.outgoing ? people(m.to) : [people([m.from] as Prisma.JsonArray)[0]!]));
      return {
        id: threadId, subject: items[0]!.subject || '(no subject)', people: [...new Set(others.map(label))].slice(0, 3).join(', '),
        snippet: last.text.replace(/\s+/g, ' ').trim().slice(0, 140), at: last.at.toISOString(), count: items.length,
        unread: items.some((m) => !m.read), starred: items.some((m) => m.starred), hasFiles: items.some((m) => m._count.attachments > 0),
        failed: items.some((m) => m.status === 'failed'), client: clientOf(others),
      };
    });
    return { threads, total: all.length };
  }

  async thread(viewer: Viewer, id: string, threadId: string): Promise<MailMessageDto[]> {
    await this.open(viewer, id);
    const messages = await this.db.mailMessage.findMany({ where: { mailboxId: id, threadId }, include: { attachments: true }, orderBy: { at: 'asc' } });
    if (!messages.length) throw new NotFoundException('Email not found.');
    return messages.map(toDto);
  }

  async updateThread(viewer: Viewer, id: string, threadId: string, { read, starred, folder }: z.output<typeof updateThreadSchema>) {
    await this.open(viewer, id);
    const where = { mailboxId: id, threadId };
    await this.db.$transaction(async (tx) => {
      await tx.mailMessage.updateMany({ where, data: { read, starred, ...(folder ? { trashedAt: folder === 'trash' ? new Date() : null } : {}) } });
      if (folder === 'inbox') await tx.mailMessage.updateMany({ where: { ...where, outgoing: true }, data: { folder: 'sent' } });
      if (folder) await tx.mailMessage.updateMany({ where: { ...where, ...(folder === 'inbox' ? { outgoing: false } : {}) }, data: { folder } });
    });
  }

  async deleteThread(viewer: Viewer, id: string, threadId: string) {
    await this.open(viewer, id);
    const { count } = await this.discard({ mailboxId: id, threadId, folder: 'trash' });
    if (!count) throw new ConflictException('Move this to the bin first.');
  }

  /** Deletes messages, and their files once no other copy uses them. */
  async discard(where: Prisma.MailMessageWhereInput) {
    const files = await this.db.mailAttachment.findMany({ where: { message: where }, select: { fileId: true } });
    const result = await this.db.mailMessage.deleteMany({ where });
    for (const fileId of new Set(files.map((f) => f.fileId))) {
      if (!(await this.db.mailAttachment.count({ where: { fileId } }))) await rm(join(UPLOAD_DIR, fileId), { force: true });
    }
    return result;
  }

  async file(viewer: Viewer, id: string) {
    const file = await this.db.mailAttachment.findFirst({ where: { id, message: { mailbox: openTo(viewer) } } });
    if (!file) throw new NotFoundException('File not found.');
    return file;
  }

  async send(viewer: Viewer, id: string, input: z.output<typeof sendMailSchema>, uploads: StoredFile[]) {
    const box = await this.open(viewer, id);
    demand(box.addresses.some((a) => a.address === input.from), 'You cannot send from this address.');
    const [to, cc, bcc] = [input.to, input.cc, input.bcc].map((list) => [...new Set(list)].map((address) => ({ name: '', address })));
    const recipients = new Set([...to!, ...cc!, ...bcc!].map((p) => p.address));
    const forwarded = await this.db.mailAttachment.findMany({
      where: { id: { in: input.fileIds }, message: { mailbox: openTo(viewer) } }, select: { fileId: true, name: true, type: true, size: true },
    });
    const files = [...uploads, ...forwarded];
    if (files.reduce((sum, file) => sum + file.size, 0) > MAX_MAIL_MB * 1024 * 1024) throw new BadRequestException(`Attachments can be up to ${MAX_MAIL_MB} MB together.`);
    const answered = input.replyTo ? await this.db.mailMessage.findFirst({ where: { id: input.replyTo, mailboxId: id } }) : null;
    const mail: NewMail = {
      messageId: `<${randomUUID()}@${input.from.split('@')[1]}>`,
      references: answered ? [...answered.references, answered.messageId] : [],
      from: { name: box.name, address: input.from }, to: to!, cc: cc!, bcc: bcc!, subject: input.subject, text: input.text, html: null, files,
    };
    const messageId = await this.db.$transaction(async (tx) => {
      // Two emails sent at once must not both slip under the daily limit.
      await tx.$queryRaw`SELECT id FROM "Mailbox" WHERE id = ${id}::uuid FOR UPDATE`;
      const { _sum } = await tx.mailMessage.aggregate({ where: { mailboxId: id, outgoing: true, at: { gt: new Date(Date.now() - DAY_MS) } }, _sum: { recipients: true } });
      if ((_sum.recipients ?? 0) + recipients.size > DAILY_RECIPIENTS) {
        throw new HttpException(`This mailbox can reach ${DAILY_RECIPIENTS} people a day. Try again tomorrow.`, 429);
      }
      const saved = await this.save(tx, id, mail, { outgoing: true, senderId: viewer.id, recipients: recipients.size, threadId: answered?.threadId });
      const local = await this.boxesFor(tx, [...recipients]);
      for (const mailboxId of new Set(local.values())) await this.save(tx, mailboxId, { ...mail, bcc: [] }, { outgoing: false });
      return saved!;
    });
    return this.post(messageId);
  }

  async retry(viewer: Viewer, id: string) {
    const { count } = await this.db.mailMessage.updateMany({ where: { id, status: 'failed', mailbox: openTo(viewer) }, data: { status: 'sending' } });
    if (!count) throw new ConflictException('This email has already gone out.');
    return this.post(id);
  }

  /** Hands an email to the mail server. Colleagues already have theirs. */
  private async post(id: string): Promise<{ id: string; status: MailMessage['status'] }> {
    const message = await this.db.mailMessage.findUniqueOrThrow({ where: { id }, include: { attachments: true } });
    const from = message.from as unknown as MailPerson;
    const everyone = [...people(message.to), ...people(message.cc), ...people(message.bcc)].map((p) => p.address);
    const local = await this.boxesFor(this.db, everyone);
    const outside = everyone.filter((address) => !local.has(address));
    let status: MailMessage['status'] = 'sent';
    let warning: string | null = null;
    if (outside.length) {
      try {
        await this.mailer.post({
          envelope: { from: from.address, to: outside }, from, to: people(message.to), cc: people(message.cc),
          subject: message.subject, text: message.text, messageId: message.messageId,
          inReplyTo: message.references.at(-1), references: message.references,
          attachments: message.attachments.map((a) => ({ filename: a.name, contentType: a.type, path: join(UPLOAD_DIR, a.fileId) })),
        });
      } catch (error) {
        status = 'failed';
        const code = (error as { responseCode?: number }).responseCode;
        warning = code ? `The mail server refused this email (code ${code}).` : 'The mail server could not be reached.';
      }
    }
    await this.db.mailMessage.update({ where: { id }, data: { status, warning } });
    return { id, status };
  }

  /** Saves one email in one mailbox. Returns null if it is already there. */
  async save(tx: Tx, mailboxId: string, mail: NewMail, how: { outgoing: boolean; folder?: 'inbox' | 'spam'; senderId?: string; recipients?: number; threadId?: string }) {
    const key = { mailboxId, messageId: mail.messageId, outgoing: how.outgoing };
    if (await tx.mailMessage.findUnique({ where: { mailboxId_messageId_outgoing: key } })) return null;
    const related = how.threadId || !mail.references.length ? null
      : await tx.mailMessage.findFirst({ where: { mailboxId, messageId: { in: mail.references } }, orderBy: { at: 'desc' } });
    const { id } = await tx.mailMessage.create({
      data: {
        ...key, threadId: how.threadId ?? related?.threadId ?? randomUUID(), folder: how.outgoing ? 'sent' : (how.folder ?? 'inbox'),
        status: how.outgoing ? 'sending' : 'received', read: how.outgoing, senderId: how.senderId, recipients: how.recipients ?? 0,
        references: mail.references.slice(-50), from: json(mail.from), to: json(mail.to), cc: json(mail.cc), bcc: json(mail.bcc ?? []),
        people: [mail.from, ...mail.to, ...mail.cc, ...(mail.bcc ?? [])].map((p) => `${p.name} ${p.address}`).join(' '),
        subject: mail.subject.slice(0, 1000), text: mail.text, html: mail.html, warning: mail.warning,
        attachments: { create: mail.files },
      },
    });
    return id;
  }

  async boxesFor(tx: Tx, addresses: string[]) {
    const found = await tx.mailAddress.findMany({ where: { address: { in: addresses }, mailbox: { active: true } } });
    return new Map(found.map((a) => [a.address, a.mailboxId]));
  }

  private async open(viewer: Viewer, id: string) {
    const box = await this.db.mailbox.findFirst({ where: { id, ...openTo(viewer) }, include: { addresses: true } });
    if (!box) throw new NotFoundException('Mailbox not found.');
    return box;
  }

  private async clientFinder(viewer: Viewer, messages: Pick<MailMessage, 'from' | 'to'>[]) {
    const addresses = messages.flatMap((m) => [m.from as unknown as MailPerson, ...people(m.to)]).map((p) => p.address);
    const links = await this.access.links(viewer);
    const contacts = await this.db.person.findMany({
      where: { email: { in: addresses }, clientId: { in: [...links.keys()] } },
      select: { email: true, client: { select: { id: true, code: true, name: true } } },
    });
    const byEmail = new Map(contacts.map((c) => [c.email, c.client]));
    return (others: MailPerson[]) => others.map((p) => byEmail.get(p.address)).find((c) => c) ?? null;
  }
}

const toDto = (m: MailMessage & { attachments: MailAttachment[] }): MailMessageDto => ({
  id: m.id, at: m.at.toISOString(), outgoing: m.outgoing, status: m.status, folder: m.folder, from: m.from as unknown as MailPerson,
  to: people(m.to), cc: people(m.cc), bcc: people(m.bcc), subject: m.subject, text: m.text, html: m.html, warning: m.warning,
  files: m.attachments.map(({ id, name, size }) => ({ id, name, size })),
});
