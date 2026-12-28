import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { MAX_REFERENCE_FILES, MAX_REFERENCE_MB, MAX_SOURCE_MB, type Viewer } from '@workmesh/contracts';
import type { Response } from 'express';
import { CurrentViewer, sendDownload } from '../common/http.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import { ReferencesService, type Upload } from './references.service.js';

@Controller()
export class ReferencesController {
  constructor(private readonly references: ReferencesService) {}

  @Post('tasks/:id/references')
  @UseInterceptors(FilesInterceptor('files', MAX_REFERENCE_FILES, { dest: UPLOAD_DIR, limits: { fileSize: MAX_REFERENCE_MB * 1024 * 1024 } }))
  add(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files: Upload[] | undefined) {
    return this.references.add(viewer, id, files ?? []);
  }

  @Post('tasks/:id/sources')
  @UseInterceptors(FilesInterceptor('files', 1, { dest: UPLOAD_DIR, limits: { fileSize: MAX_SOURCE_MB * 1024 * 1024 } }))
  addSource(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files: Upload[] | undefined) {
    return this.references.add(viewer, id, files ?? [], true);
  }

  @Get('references/:id')
  async file(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Res() response: Response) {
    const { name } = await this.references.file(viewer, id);
    sendDownload(response, UPLOAD_DIR, id, name);
  }

  @Delete('references/:id')
  @HttpCode(204)
  remove(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.references.remove(viewer, id);
  }
}
