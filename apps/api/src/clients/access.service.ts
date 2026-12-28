import { Injectable, NotFoundException } from '@nestjs/common';
import { canSeeClient, type ClientLink, type Viewer } from '@workmesh/contracts';
import { Db, type Tx } from '../common/db.js';

const NO_LINK: ClientLink = { responsibilities: [], headReach: false };

@Injectable()
export class AccessService {
  constructor(private readonly db: Db) {}

  /** The viewer's link to every client they may see. */
  async links(viewer: Viewer): Promise<Map<string, ClientLink>> {
    const [clients, own, reach] = await Promise.all([
      viewer.role === 'founder' ? this.db.client.findMany({ select: { id: true } }) : [],
      this.db.assignment.findMany({ where: { personId: viewer.id } }),
      viewer.role === 'head'
        ? this.db.assignment.findMany({
            where: { person: { teams: { some: { team: { members: { some: { personId: viewer.id, isHead: true } } } } } } },
            select: { clientId: true },
            distinct: ['clientId'],
          })
        : [],
    ]);
    const links = new Map<string, ClientLink>(clients.map((c) => [c.id, { ...NO_LINK }]));
    const entry = (clientId: string) => {
      const link = links.get(clientId) ?? { responsibilities: [], headReach: false };
      links.set(clientId, link);
      return link;
    };
    for (const { clientId, responsibility } of own) {
      const link = entry(clientId);
      link.responsibilities = [...link.responsibilities, responsibility];
    }
    for (const { clientId } of reach) entry(clientId).headReach = true;
    for (const [id, link] of links) if (!canSeeClient(viewer, link)) links.delete(id);
    return links;
  }

  /** Everyone who can open this client. */
  staff(clientId: string, tx: Tx = this.db) {
    return tx.person.findMany({
      where: {
        active: true, role: { not: 'client' },
        OR: [
          { role: 'founder' },
          { assignments: { some: { clientId } } },
          { role: 'head', teams: { some: { isHead: true, team: { members: { some: { person: { assignments: { some: { clientId } } } } } } } } },
        ],
      },
      orderBy: { name: 'asc' }, select: { id: true, name: true, role: true },
    });
  }

  /** Everyone for a founder, their teams for a head, nobody for others. */
  async team(viewer: Viewer) {
    if (viewer.role !== 'founder' && viewer.role !== 'head') return [];
    return this.db.person.findMany({
      where: {
        active: true,
        role: { not: 'client' },
        ...(viewer.role === 'head' ? { teams: { some: { team: { members: { some: { personId: viewer.id, isHead: true } } } } } } : {}),
      },
      orderBy: { name: 'asc' }, select: { id: true, name: true },
    });
  }

  async link(viewer: Viewer, clientId: string): Promise<ClientLink> {
    const link = (await this.links(viewer)).get(clientId);
    if (!link) throw new NotFoundException('Client not found.');
    return link;
  }
}
