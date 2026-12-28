import { Controller, Get } from '@nestjs/common';
import { Db } from './db.js';
import { Public } from './http.js';

@Controller('health')
export class HealthController {
  constructor(private readonly db: Db) {}

  /** Fails when the database cannot be reached, so an uptime monitor notices. */
  @Public()
  @Get()
  async check() {
    await this.db.$queryRaw`SELECT 1`;
    return { ok: true };
  }
}
