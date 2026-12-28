import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';
import { env } from './env.js';

@Injectable()
export class Db extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

export type Tx = Prisma.TransactionClient;

export const record = (
  tx: Tx,
  type: string,
  actorId: string | null,
  detail: Prisma.InputJsonObject = {},
  taskId: string | null = null,
  clientId: string | null = null,
) => tx.activity.create({ data: { type, actorId, detail, taskId, clientId } });
