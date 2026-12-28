import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { Db } from '../common/db.js';
import { env } from '../common/env.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import { FolderStore, parseIncoming, S3Store, type IncomingStore } from './incoming.js';
import { MailboxService } from './mailbox.service.js';

const CHECK_EVERY_MS = 30_000;
const KEEP_BIN_MS = 30 * 24 * 60 * 60_000;

export const incomingStore: IncomingStore | null =
  env.MAIL_BUCKET && env.AWS_REGION ? new S3Store(env.MAIL_BUCKET, env.AWS_REGION) : env.MAIL_DROP_DIR ? new FolderStore(env.MAIL_DROP_DIR) : null;

@Injectable()
export class ReceivingService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReceivingService.name);
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(private readonly db: Db, private readonly mailboxes: MailboxService) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), CHECK_EVERY_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.receiveAll();
      await this.mailboxes.discard({ folder: 'trash', trashedAt: { lt: new Date(Date.now() - KEEP_BIN_MS) } });
    } catch (error) {
      this.logger.error(`Checking for mail failed: ${error instanceof Error ? error.name : 'unknown'}`);
    } finally {
      this.busy = false;
    }
  }

  async receiveAll() {
    if (!incomingStore) return;
    for (const key of await incomingStore.list()) {
      const raw = await incomingStore.read(key);
      const mail = await parseIncoming(raw).catch(() => null);
      // A database problem must stop here and leave the email waiting, so only unreadable or unknown mail is set aside.
      if (mail && (await this.deliver(mail))) await incomingStore.remove(key);
      else await incomingStore.setAside(key);
    }
  }

  private async deliver(mail: Awaited<ReturnType<typeof parseIncoming>>) {
    const mailboxIds = new Set((await this.mailboxes.boxesFor(this.db, mail.recipients)).values());
    if (!mailboxIds.size) return false;
    const usesOurDomain = !!(await this.db.mailDomain.findUnique({ where: { name: mail.from.address.split('@').at(-1)! } }));
    const isFake = usesOurDomain && !mail.isProven;
    const warning =
      mail.hasVirus ? 'A virus was found in this email. Its attachments were removed.'
      : isFake ? 'This claims to come from our own company, but it was not sent by us.'
      : mail.isSpam ? 'Amazon marked this as spam.' : null;
    const files = (mail.hasVirus ? [] : mail.files).map(({ content, name, type }) => ({
      content, stored: { fileId: randomUUID(), name: name.replace(/[\p{Cc}\\/]/gu, '_').slice(-200) || 'attachment', type: type.slice(0, 200), size: content.length },
    }));
    const paths = files.map((f) => join(UPLOAD_DIR, f.stored.fileId));
    let saved = 0;
    try {
      await Promise.all(files.map((f, i) => writeFile(paths[i]!, f.content)));
      await this.db.$transaction(async (tx) => {
        const messageId = mail.messageId ?? `<${randomUUID()}@unknown>`;
        for (const mailboxId of mailboxIds) {
          if (await this.mailboxes.save(tx, mailboxId, { ...mail, messageId, warning, files: files.map((f) => f.stored) }, { outgoing: false, folder: warning ? 'spam' : 'inbox' })) saved++;
        }
      });
    } finally {
      if (!saved) await Promise.all(paths.map((path) => rm(path, { force: true })));
    }
    return true;
  }
}
