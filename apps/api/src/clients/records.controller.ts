import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { closeExitSchema, historyQuerySchema, MAX_CONTRACT_MB, startExitSchema, type Viewer } from '@workmesh/contracts';
import type { Response } from 'express';
import { CurrentViewer, parse, sendDownload } from '../common/http.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import type { Upload } from '../references/references.service.js';
import { ExitService } from './exit.service.js';
import { RecordsService } from './records.service.js';

@Controller()
export class RecordsController {
  constructor(private readonly records: RecordsService, private readonly exits: ExitService) {}

  @Get('clients/:id/history')
  history(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    return this.records.history(viewer, id, parse(historyQuerySchema, query));
  }

  @Post('clients/:id/contracts')
  @UseInterceptors(FilesInterceptor('files', 1, { dest: UPLOAD_DIR, limits: { fileSize: MAX_CONTRACT_MB * 1024 * 1024 } }))
  addContract(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files: Upload[] | undefined) {
    return this.records.addContract(viewer, id, files ?? []);
  }

  @Get('contracts/:id')
  async contract(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Res() response: Response) {
    const { name } = await this.records.contract(viewer, id);
    sendDownload(response, UPLOAD_DIR, id, name);
  }

  @Delete('contracts/:id')
  @HttpCode(204)
  removeContract(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.records.removeContract(viewer, id);
  }

  @Post('clients/:id/exit')
  startExit(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.exits.start(viewer, id, parse(startExitSchema, body).note);
  }

  @Delete('clients/:id/exit')
  @HttpCode(204)
  cancelExit(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.exits.cancel(viewer, id);
  }

  @Post('clients/:id/exit/closing')
  @HttpCode(204)
  closeExit(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    parse(closeExitSchema, body);
    return this.exits.close(viewer, id);
  }
}
