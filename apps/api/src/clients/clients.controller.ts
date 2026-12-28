import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import {
  createClientSchema, createContactSchema, createListSchema, createMonthSchema, responsibilitySchema, setAssignmentSchema, setDeliverablesSchema,
  updateClientSchema, type Viewer,
} from '@workmesh/contracts';
import { CurrentViewer, parse } from '../common/http.js';
import { MonthsService } from '../months/months.service.js';
import { ClientsService } from './clients.service.js';

@Controller()
export class ClientsController {
  constructor(private readonly clients: ClientsService, private readonly months: MonthsService) {}

  @Get('clients')
  list(@CurrentViewer() viewer: Viewer) {
    return this.clients.list(viewer);
  }

  @Post('clients')
  create(@CurrentViewer() viewer: Viewer, @Body() body: unknown) {
    return this.clients.create(viewer, parse(createClientSchema, body));
  }

  @Get('clients/:id')
  detail(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.clients.detail(viewer, id);
  }

  @Patch('clients/:id')
  @HttpCode(204)
  update(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clients.update(viewer, id, parse(updateClientSchema, body));
  }

  @Put('clients/:id/assignments/:responsibility')
  @HttpCode(204)
  setAssignment(
    @CurrentViewer() viewer: Viewer,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('responsibility') responsibility: string,
    @Body() body: unknown,
  ) {
    return this.clients.setAssignment(
      viewer, id, parse(responsibilitySchema, responsibility), parse(setAssignmentSchema, body),
    );
  }

  @Put('clients/:id/deliverables')
  @HttpCode(204)
  setDeliverables(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clients.setDeliverables(viewer, id, parse(setDeliverablesSchema, body));
  }

  @Post('clients/:id/contacts')
  addContact(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clients.addContact(viewer, id, parse(createContactSchema, body));
  }

  @Delete('clients/:id/contacts/:personId')
  @HttpCode(204)
  removeContact(
    @CurrentViewer() viewer: Viewer,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('personId', ParseUUIDPipe) personId: string,
  ) {
    return this.clients.removeContact(viewer, id, personId);
  }

  @Post('months')
  planMonth(@CurrentViewer() viewer: Viewer, @Body() body: unknown) {
    return this.months.planForManagedClients(viewer, parse(createMonthSchema, body).month);
  }

  @Post('clients/:id/months')
  @HttpCode(204)
  addMonth(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clients.addMonth(viewer, id, parse(createMonthSchema, body).month);
  }

  @Post('folders/:id/lists')
  addList(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.clients.addList(viewer, id, parse(createListSchema, body));
  }
}
