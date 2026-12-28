import { Controller, Get } from '@nestjs/common';
import { canSeeActivity, type ActivityDto, type SignInDto, type Viewer } from '@workmesh/contracts';
import { Db } from '../common/db.js';
import { CurrentViewer, demand } from '../common/http.js';

@Controller()
export class ActivityController {
  constructor(private readonly db: Db) {}

  @Get('activity')
  async list(@CurrentViewer() viewer: Viewer): Promise<ActivityDto[]> {
    demand(canSeeActivity(viewer.role));
    const rows = await this.db.activity.findMany({
      where: viewer.role === 'founder' ? {} : { taskId: null },
      orderBy: { at: 'desc' },
      take: 200,
      include: { actor: { select: { id: true, name: true } } },
    });
    return rows.map((r) => ({
      id: r.id, at: r.at.toISOString(), actor: r.actor, type: r.type, detail: r.detail as Record<string, unknown>,
    }));
  }

  @Get('sign-ins')
  async signIns(@CurrentViewer() viewer: Viewer): Promise<SignInDto[]> {
    demand(canSeeActivity(viewer.role));
    const rows = await this.db.signIn.findMany({ orderBy: { at: 'desc' }, take: 200, include: { person: { select: { id: true, name: true } } } });
    return rows.map(({ id, at, person, address, method, ok, ip, place, userAgent, newDevice }) => ({
      id, at: at.toISOString(), person, address, method, ok, ip, place, userAgent, newDevice,
    }));
  }
}
