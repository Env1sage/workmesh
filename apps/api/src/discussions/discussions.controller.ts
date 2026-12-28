import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { canDiscuss, createMessageSchema, mentionedIds, seesOnlyAssignedTasks, type DiscussionDto, type Viewer } from '@workmesh/contracts';
import { queueAlerts } from '../alerts/queue.js';
import { AccessService } from '../clients/access.service.js';
import { Db } from '../common/db.js';
import { CurrentViewer, demand, parse } from '../common/http.js';

const LATEST = 200;

@Controller('clients/:id/messages')
export class DiscussionsController {
  constructor(private readonly db: Db, private readonly access: AccessService) {}

  @Get()
  async list(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) clientId: string): Promise<DiscussionDto> {
    demand(canDiscuss(viewer, await this.access.link(viewer, clientId)));
    const [messages, people] = await Promise.all([
      this.db.clientMessage.findMany({
        where: { clientId }, orderBy: { createdAt: 'desc' }, take: LATEST, include: { author: { select: { id: true, name: true } } },
      }),
      this.people(clientId),
    ]);
    return {
      messages: messages.reverse().map((m) => ({ id: m.id, at: m.createdAt.toISOString(), author: m.author, body: m.body })),
      people: people.map(({ id, name }) => ({ id, name })),
    };
  }

  @Post()
  async add(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) clientId: string, @Body() input: unknown) {
    demand(canDiscuss(viewer, await this.access.link(viewer, clientId)));
    const { body } = parse(createMessageSchema, input);
    const mentioned = mentionedIds(body, await this.people(clientId));
    return this.db.$transaction(async (tx) => {
      const { id } = await tx.clientMessage.create({ data: { clientId, authorId: viewer.id, body } });
      await queueAlerts(tx, 'mention', viewer.id, mentioned.map((personId) => ({ clientId, personId })));
      return { id };
    });
  }

  private async people(clientId: string) {
    return (await this.access.staff(clientId)).filter((p) => !seesOnlyAssignedTasks(p.role));
  }
}
