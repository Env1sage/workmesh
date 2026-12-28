import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { canManageClient, canSeeInvoices, historyQuerySchema, type ClientHistoryDto, type HistoryKind, type Viewer } from '@workmesh/contracts';
import type { z } from 'zod';
import { Db, record } from '../common/db.js';
import { demand } from '../common/http.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { cleanName, type Upload } from '../references/references.service.js';
import { AccessService } from './access.service.js';

const PER_PAGE = 50;
const MONEY: Prisma.ActivityWhereInput[] = [{ type: { startsWith: 'invoice.' } }, { type: { startsWith: 'contract.' } }];
const KINDS: Record<HistoryKind, Prisma.ActivityWhereInput> = {
  tasks: { type: { startsWith: 'task.' } },
  approvals: { OR: [{ type: { in: ['design.viewed', 'file.downloaded', 'design.uploaded'] } }, { type: 'task.moved', detail: { path: ['from'], string_ends_with: '_review' } }] },
  payments: { type: { startsWith: 'invoice.' } },
};

@Injectable()
export class RecordsService {
  constructor(private readonly db: Db, private readonly access: AccessService) {}

  async history(viewer: Viewer, clientId: string, { kind, before }: z.output<typeof historyQuerySchema>): Promise<ClientHistoryDto> {
    const link = await this.access.link(viewer, clientId);
    demand(canManageClient(viewer, link));
    const rows = await this.db.activity.findMany({
      where: {
        AND: [{ OR: [{ clientId }, { task: { list: { folder: { clientId } } } }] }, kind ? KINDS[kind] : {}],
        ...(canSeeInvoices(viewer, link) ? {} : { NOT: MONEY }),
        ...(before ? { at: { lt: new Date(before) } } : {}),
      },
      orderBy: { at: 'desc' }, take: PER_PAGE + 1, include: { actor: { select: { id: true, name: true } } },
    });
    return {
      more: rows.length > PER_PAGE,
      events: rows.slice(0, PER_PAGE).map((r) => ({ id: r.id, at: r.at.toISOString(), actor: r.actor, type: r.type, detail: r.detail as Record<string, unknown> })),
    };
  }

  async addContract(viewer: Viewer, clientId: string, uploads: Upload[]) {
    const [upload] = uploads;
    const id = randomUUID();
    try {
      demand(canSeeInvoices(viewer, await this.access.link(viewer, clientId)));
      if (!upload) throw new BadRequestException('Choose the signed contract.');
      const name = cleanName(upload.originalname);
      await this.db.$transaction(async (tx) => {
        const { client } = await tx.contract.create({ data: { id, clientId, uploaderId: viewer.id, name, size: upload.size }, include: { client: true } });
        await record(tx, 'contract.added', viewer.id, { client: client.name, name }, null, clientId);
        await rename(upload.path, join(UPLOAD_DIR, id));
      });
      return { id };
    } catch (error) {
      if (upload) await rm(upload.path, { force: true });
      await rm(join(UPLOAD_DIR, id), { force: true });
      throw error;
    }
  }

  async contract(viewer: Viewer, id: string) {
    const contract = await this.db.contract.findUnique({ where: { id }, include: { client: true } });
    if (!contract) throw new NotFoundException('Contract not found.');
    demand(canSeeInvoices(viewer, await this.access.link(viewer, contract.clientId)));
    return contract;
  }

  async removeContract(viewer: Viewer, id: string) {
    const { clientId, name, client } = await this.contract(viewer, id);
    demand(viewer.role === 'founder', 'Only a founder can delete a contract.');
    await this.db.$transaction(async (tx) => {
      await tx.contract.delete({ where: { id } });
      await record(tx, 'contract.removed', viewer.id, { client: client.name, name }, null, clientId);
    });
    await rm(join(UPLOAD_DIR, id), { force: true });
  }
}
