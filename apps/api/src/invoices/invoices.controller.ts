import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { createInvoiceSchema, payInvoiceSchema, updateInvoiceSchema, type Viewer } from '@workmesh/contracts';
import { CurrentViewer, parse } from '../common/http.js';
import { InvoicesService } from './invoices.service.js';

@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  list(@CurrentViewer() viewer: Viewer) {
    return this.invoices.list(viewer);
  }

  @Get('to-raise')
  toRaise(@CurrentViewer() viewer: Viewer) {
    return this.invoices.toRaise(viewer);
  }

  @Post()
  create(@CurrentViewer() viewer: Viewer, @Body() body: unknown) {
    return this.invoices.create(viewer, parse(createInvoiceSchema, body));
  }

  @Patch(':id')
  @HttpCode(204)
  update(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.invoices.update(viewer, id, parse(updateInvoiceSchema, body));
  }

  @Put(':id/payment')
  @HttpCode(204)
  pay(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.invoices.pay(viewer, id, parse(payInvoiceSchema, body).paidOn);
  }

  @Delete(':id/payment')
  @HttpCode(204)
  undoPayment(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.undoPayment(viewer, id);
  }

  @Post(':id/cancellation')
  @HttpCode(204)
  cancel(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.cancel(viewer, id);
  }
}
