import { Controller, Get, Param, ParseUUIDPipe, Post, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { MAX_DESIGN_FILES, MAX_DESIGN_MB, type Viewer } from '@workmesh/contracts';
import type { Response } from 'express';
import { CurrentViewer } from '../common/http.js';
import { DesignsService, UPLOAD_DIR } from './designs.service.js';

@Controller()
export class DesignsController {
  constructor(private readonly designs: DesignsService) {}

  @Post('tasks/:id/designs')
  @UseInterceptors(FilesInterceptor('files', MAX_DESIGN_FILES, { dest: UPLOAD_DIR, limits: { fileSize: MAX_DESIGN_MB * 1024 * 1024 } }))
  upload(
    @CurrentViewer() viewer: Viewer,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: { path: string }[] | undefined,
  ) {
    return this.designs.upload(viewer, id, files ?? []);
  }

  @Get('designs/:id')
  async file(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Res() response: Response) {
    const { name, contentType } = await this.designs.file(viewer, id);
    response.sendFile(name, {
      root: UPLOAD_DIR,
      cacheControl: false,
      headers: { 'content-type': contentType, 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff' },
    });
  }
}
