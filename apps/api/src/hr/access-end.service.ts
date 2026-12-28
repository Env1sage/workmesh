import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { Db, record } from '../common/db.js';
import { agencyToday } from '../months/months.service.js';

const CHECK_EVERY_MS = 10 * 60_000;

/** Turns off logins once an internship, contract or last working day has passed. */
@Injectable()
export class AccessEndService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AccessEndService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly db: Db) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), CHECK_EVERY_MS);
    void this.tick();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick() {
    try {
      await this.endAccess(agencyToday());
    } catch (error) {
      this.logger.error(`Ending access failed: ${error instanceof Error ? error.name : 'unknown'}`);
    }
  }

  async endAccess(today: string) {
    const before = { lt: new Date(today) };
    const people = await this.db.person.findMany({
      where: { active: true, role: { not: 'founder' }, employment: { OR: [{ lastDay: before }, { endsOn: before }] } },
    });
    for (const { id, name } of people) {
      await this.db.$transaction(async (tx) => {
        await tx.person.update({ where: { id }, data: { active: false } });
        await tx.session.deleteMany({ where: { personId: id } });
        await tx.signInLink.deleteMany({ where: { personId: id } });
        await record(tx, 'person.access_ended', null, { name });
      });
    }
  }
}
