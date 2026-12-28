import { ConflictException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  canManageMail, canSetRole, canUseStaffPortal, createMailboxSchema, mailAddressSchema, updateMailboxSchema,
  type MailAdminDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Db, record, type Tx } from '../common/db.js';
import { demand } from '../common/http.js';
import { findRecords, recordsFor, registerDomain, sesConnected } from './domains.js';
import { hashPassword, newPassword } from './passwords.js';
import { incomingStore } from './receiving.service.js';

@Injectable()
export class MailAdminService {
  private readonly logger = new Logger(MailAdminService.name);

  constructor(private readonly db: Db) {}

  async overview(viewer: Viewer): Promise<MailAdminDto> {
    demand(canManageMail(viewer.role));
    const [domains, mailboxes] = await Promise.all([
      this.db.mailDomain.findMany({ orderBy: { createdAt: 'asc' } }),
      this.db.mailbox.findMany({
        orderBy: { name: 'asc' },
        include: {
          addresses: { orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }] }, owner: { select: { id: true, name: true, active: true } },
          members: { include: { person: { select: { id: true, name: true } } }, orderBy: { person: { name: 'asc' } } },
        },
      }),
    ]);
    return {
      sending: sesConnected, receiving: incomingStore !== null,
      domains: domains.map((d) => {
        const found = d.found as boolean[];
        const records = recordsFor(d.name, d.dkimTokens).map((r, i) => ({ ...r, ok: d.checkedAt ? (found[i] ?? false) : null }));
        return { id: d.id, name: d.name, connected: d.dkimTokens.length > 0 && records.every((r) => r.ok), checkedAt: d.checkedAt?.toISOString() ?? null, records };
      }),
      mailboxes: mailboxes.map((b) => ({
        id: b.id, name: b.name, active: b.active, addresses: b.addresses.map((a) => a.address), owner: b.owner, members: b.members.map((m) => m.person),
      })),
    };
  }

  async addDomain(viewer: Viewer, name: string) {
    demand(canManageMail(viewer.role));
    if (await this.db.mailDomain.findUnique({ where: { name } })) throw new ConflictException('This domain is already here.');
    const dkimTokens = await this.register(name);
    return this.db.$transaction(async (tx) => {
      const { id } = await tx.mailDomain.create({ data: { name, dkimTokens } });
      await record(tx, 'mail.domain_added', viewer.id, { name });
      return { id };
    });
  }

  async checkDomain(viewer: Viewer, id: string) {
    demand(canManageMail(viewer.role));
    const domain = await this.domain(this.db, id);
    const dkimTokens = domain.dkimTokens.length ? domain.dkimTokens : await this.register(domain.name);
    const found = await findRecords(recordsFor(domain.name, dkimTokens));
    await this.db.mailDomain.update({ where: { id }, data: { dkimTokens, found, checkedAt: new Date() } });
  }

  async removeDomain(viewer: Viewer, id: string) {
    demand(canManageMail(viewer.role));
    const domain = await this.domain(this.db, id);
    if (await this.db.mailAddress.count({ where: { domainId: id } })) throw new ConflictException('This domain still has mail addresses.');
    await this.db.$transaction(async (tx) => {
      await tx.mailDomain.delete({ where: { id } });
      await record(tx, 'mail.domain_removed', viewer.id, { name: domain.name });
    });
  }

  async addMailbox(viewer: Viewer, { local, domainId, name, ownerId, memberIds }: z.output<typeof createMailboxSchema>) {
    demand(canManageMail(viewer.role));
    const password = newPassword();
    const hash = await hashPassword(password);
    return this.db.$transaction(async (tx) => {
      const address = await this.freeAddress(tx, local, domainId, ownerId);
      const owner = ownerId ? await this.staffMember(tx, ownerId) : null;
      if (owner) {
        demand(canSetRole(viewer.role, owner.role, owner.role), 'Only a founder can set this person’s mail.');
        if (await tx.mailbox.findUnique({ where: { ownerId: owner.id } })) throw new ConflictException(`${owner.name} already has a mail address. Add an alias instead.`);
      }
      const { id } = await tx.mailbox.create({ data: { name, ownerId, addresses: { create: { address, domainId, isMain: true } } } });
      if (!owner) await this.setMembers(tx, id, memberIds);
      await record(tx, 'mail.box_added', viewer.id, { name: address });
      if (!owner) return { id, password: null };
      await tx.credential.upsert({ where: { personId: owner.id }, create: { personId: owner.id, hash }, update: { hash, mustChange: true } });
      if (!owner.email || owner.email.endsWith('.test')) await tx.person.update({ where: { id: owner.id }, data: { email: address } });
      return { id, password };
    });
  }

  async updateMailbox(viewer: Viewer, id: string, { name, active, memberIds, shared }: z.output<typeof updateMailboxSchema>) {
    demand(canManageMail(viewer.role));
    await this.db.$transaction(async (tx) => {
      const box = await this.mailbox(tx, id);
      if (box.owner) demand(canSetRole(viewer.role, box.owner.role, box.owner.role), 'Only a founder can change this mailbox.');
      if (shared && box.owner?.active) throw new ConflictException(`This is ${box.owner.name}’s own mailbox. It can only be shared after they leave.`);
      if (memberIds && box.owner && !shared) throw new ConflictException('A personal mailbox has no members.');
      await tx.mailbox.update({ where: { id }, data: { name, active, ...(shared ? { ownerId: null } : {}) } });
      if (memberIds) await this.setMembers(tx, id, memberIds);
      await record(tx, 'mail.box_changed', viewer.id, { name: box.addresses[0]!.address, shared: shared ?? false });
    });
  }

  async addAddress(viewer: Viewer, id: string, { local, domainId }: z.output<typeof mailAddressSchema>) {
    demand(canManageMail(viewer.role));
    return this.db.$transaction(async (tx) => {
      const { ownerId } = await this.mailbox(tx, id);
      const address = await this.freeAddress(tx, local, domainId, ownerId);
      await tx.mailAddress.create({ data: { address, domainId, mailboxId: id } });
      await record(tx, 'mail.address_added', viewer.id, { name: address });
      return { address };
    });
  }

  async removeAddress(viewer: Viewer, id: string, address: string) {
    demand(canManageMail(viewer.role));
    await this.db.$transaction(async (tx) => {
      const found = await tx.mailAddress.findFirst({ where: { address, mailboxId: id } });
      if (!found) throw new NotFoundException('Address not found.');
      if (found.isMain) throw new ConflictException('This is the mailbox’s main address.');
      await tx.mailAddress.delete({ where: { address } });
      await record(tx, 'mail.address_removed', viewer.id, { name: address });
    });
  }

  async resetPassword(viewer: Viewer, id: string) {
    demand(canManageMail(viewer.role));
    const { owner } = await this.mailbox(this.db, id);
    if (!owner) throw new ConflictException('Shared mailboxes have no password. People open them after signing in as themselves.');
    demand(canSetRole(viewer.role, owner.role, owner.role), 'Only a founder can reset this password.');
    const password = newPassword();
    const hash = await hashPassword(password);
    await this.db.$transaction(async (tx) => {
      await tx.credential.upsert({ where: { personId: owner.id }, create: { personId: owner.id, hash }, update: { hash, mustChange: true } });
      await tx.session.deleteMany({ where: { personId: owner.id } });
      await record(tx, 'mail.password_reset', viewer.id, { name: owner.name });
    });
    return { password };
  }

  private async register(name: string) {
    try {
      return await registerDomain(name);
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'unknown';
      this.logger.error(`Amazon SES refused a domain: ${reason}`);
      throw new HttpException(`Amazon SES did not accept this (${reason}). Check the Amazon keys on the server.`, 502);
    }
  }

  private async freeAddress(tx: Tx, local: string, domainId: string, ownerId: string | null) {
    const address = `${local}@${(await this.domain(tx, domainId)).name}`;
    if (await tx.mailAddress.findUnique({ where: { address } })) throw new ConflictException(`${address} is already in use.`);
    // Sign-in links go to a person's email, so nobody else may receive mail there.
    const user = await tx.person.findUnique({ where: { email: address } });
    if (user && user.id !== ownerId) throw new ConflictException(`${user.name} signs in with ${address}, so only they can have it.`);
    return address;
  }

  private async domain(tx: Tx, id: string) {
    const domain = await tx.mailDomain.findUnique({ where: { id } });
    if (!domain) throw new NotFoundException('Domain not found.');
    return domain;
  }

  private async mailbox(tx: Tx, id: string) {
    const box = await tx.mailbox.findUnique({ where: { id }, include: { owner: true, addresses: { orderBy: { isMain: 'desc' } } } });
    if (!box) throw new NotFoundException('Mailbox not found.');
    return box;
  }

  private async staffMember(tx: Tx, id: string) {
    const person = await tx.person.findUnique({ where: { id } });
    if (!person?.active || !canUseStaffPortal(person.role)) throw new ConflictException('Choose someone who works here.');
    return person;
  }

  private async setMembers(tx: Tx, mailboxId: string, ids: string[]) {
    for (const id of ids) await this.staffMember(tx, id);
    await tx.mailboxMember.deleteMany({ where: { mailboxId } });
    await tx.mailboxMember.createMany({ data: [...new Set(ids)].map((personId) => ({ mailboxId, personId })) });
  }
}
