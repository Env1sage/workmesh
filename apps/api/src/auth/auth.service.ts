import { ForbiddenException, HttpException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { AGENCY_NAME, canUseStaffPortal, type Viewer } from '@workmesh/contracts';
import { Db, record, type Tx } from '../common/db.js';
import { env } from '../common/env.js';
import type { Person } from '../generated/prisma/client.js';
import { hashPassword, passwordMatches } from '../mail/passwords.js';
import { Mailer } from './mailer.js';
import { hash, newToken, type Visit } from './sign-ins.js';

const LINK_MS = 15 * 60_000;
const LINKS_PER_WINDOW = 5;
const GUESS_WINDOW_MS = 15 * 60_000;
const GUESSES_PER_ADDRESS = 10;
const GUESSES_PER_IP = 50;
export const SESSION_MS = 12 * 60 * 60_000;

const canSignIn = (person: Pick<Person, 'active' | 'role' | 'clientId'>) =>
  person.active && (canUseStaffPortal(person.role) || person.clientId !== null);

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(private readonly db: Db, private readonly mailer: Mailer) {}

  async requestLink(email: string) {
    const person = await this.db.person.findUnique({ where: { email } });
    if (!person || !canSignIn(person)) return;
    const recent = await this.db.signInLink.count({
      where: { personId: person.id, createdAt: { gt: new Date(Date.now() - LINK_MS) } },
    });
    if (recent >= LINKS_PER_WINDOW) return;
    const token = newToken();
    await this.db.signInLink.create({
      data: { tokenHash: hash(token), personId: person.id, expiresAt: new Date(Date.now() + LINK_MS) },
    });
    await this.mailer.sendSignInLink(email, `${env.WEB_ORIGIN}/sign-in/verify#${token}`, person.role === 'client' ? AGENCY_NAME : 'WorkMesh');
  }

  requestLinkInBackground(email: string) {
    this.requestLink(email).catch((error: unknown) =>
      this.logger.error(`Sign-in email failed: ${error instanceof Error ? error.name : 'unknown'}`),
    );
  }

  async createSession(linkToken: string, visit: Visit) {
    const attempt = await this.attempt('link', null, visit);
    return this.db.$transaction(async (tx) => {
      const tokenHash = hash(linkToken);
      const { count } = await tx.signInLink.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      const link = count ? await tx.signInLink.findUnique({ where: { tokenHash }, include: { person: true } }) : null;
      if (!link || !canSignIn(link.person)) {
        throw new UnauthorizedException('This link has expired or was already used. Ask for a new one.');
      }
      return this.start(tx, link.person, visit, attempt.id);
    });
  }

  async createPasswordSession(address: string, password: string, visit: Visit) {
    // Saved as failed first, so guesses made at the same moment still count.
    const attempt = await this.attempt('password', address, visit);
    const recent = { ok: false, method: 'password', at: { gt: new Date(Date.now() - GUESS_WINDOW_MS) } };
    const [byAddress, byIp] = await Promise.all([
      this.db.signIn.count({ where: { ...recent, address } }), this.db.signIn.count({ where: { ...recent, ip: visit.ip } }),
    ]);
    if (byAddress > GUESSES_PER_ADDRESS || byIp > GUESSES_PER_IP) {
      throw new HttpException('Too many wrong tries. Wait 15 minutes, or ask for a link by email.', 429);
    }
    const mail = await this.db.mailAddress.findUnique({
      where: { address }, include: { mailbox: { include: { owner: { include: { credential: true } } } } },
    });
    const owner = mail?.mailbox.active ? mail.mailbox.owner : null;
    const matches = await passwordMatches(password, owner?.credential?.hash);
    if (!owner || !matches || !canSignIn(owner) || !canUseStaffPortal(owner.role)) {
      throw new UnauthorizedException('That email and password do not match.');
    }
    return this.db.$transaction((tx) => this.start(tx, owner, visit, attempt.id, true));
  }

  async changePassword(viewer: Viewer, current: string, next: string, sessionToken: string) {
    const credential = await this.db.credential.findUnique({ where: { personId: viewer.id } });
    if (!(await passwordMatches(current, credential?.hash))) throw new ForbiddenException('The current password is not right.');
    if (current === next) throw new ForbiddenException('Choose a password you have not used here.');
    const newHash = await hashPassword(next);
    await this.db.$transaction(async (tx) => {
      await tx.credential.update({ where: { personId: viewer.id }, data: { hash: newHash, mustChange: false } });
      await tx.session.deleteMany({ where: { personId: viewer.id, tokenHash: { not: hash(sessionToken) } } });
      await record(tx, 'password.changed', viewer.id);
    });
  }

  private attempt(method: 'link' | 'password', address: string | null, { ip, place, userAgent }: Visit) {
    return this.db.signIn.create({ data: { method, address, ip, place, userAgent } });
  }

  private async start(tx: Tx, person: Person, visit: Visit, attemptId: string, byPassword = false) {
    const token = newToken();
    await tx.session.create({ data: { tokenHash: hash(token), personId: person.id, byPassword, expiresAt: new Date(Date.now() + SESSION_MS) } });
    await record(tx, 'session.started', person.id);
    const tokenHash = hash(`${person.id}:${visit.device}`);
    const [seen, others] = await Promise.all([
      tx.device.findUnique({ where: { tokenHash } }), tx.device.count({ where: { personId: person.id } }),
    ]);
    if (!seen) await tx.device.create({ data: { tokenHash, personId: person.id } });
    await tx.signIn.update({ where: { id: attemptId }, data: { ok: true, personId: person.id, newDevice: !seen } });
    if (!seen && others && person.email) this.warnOfNewDevice(person.email, visit);
    return token;
  }

  private warnOfNewDevice(email: string, { ip, place, userAgent }: Visit) {
    const text = `Someone signed in to your WorkMesh account from a device we have not seen before.\n\nWhere: ${place ? `${place} (${ip})` : ip}\nBrowser: ${userAgent || 'unknown'}\n\nIf this was you, there is nothing to do. If not, tell your IT admin now.`;
    this.mailer.send(email, 'New sign-in to WorkMesh', text).catch((error: unknown) =>
      this.logger.error(`New-device email failed: ${error instanceof Error ? error.name : 'unknown'}`),
    );
  }

  async viewer(sessionToken: string): Promise<{ viewer: Viewer; mustChangePassword: boolean } | null> {
    const session = await this.db.session.findUnique({
      where: { tokenHash: hash(sessionToken) },
      include: { person: { include: { credential: true } } },
    });
    if (!session || session.expiresAt < new Date() || !canSignIn(session.person)) return null;
    const { role, credential } = session.person;
    return { viewer: { id: session.personId, role }, mustChangePassword: credential?.mustChange === true && session.byPassword };
  }

  async endSession(sessionToken: string) {
    await this.db.session.deleteMany({ where: { tokenHash: hash(sessionToken) } });
  }
}
