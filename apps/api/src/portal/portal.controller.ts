import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { decisionSchema, type Viewer } from '@workmesh/contracts';
import type { Response } from 'express';
import { Audience, CurrentViewer, parse, sendDownload } from '../common/http.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import { PortalService } from './portal.service.js';

@Audience('client')
@Controller('portal')
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get()
  overview(@CurrentViewer() viewer: Viewer) {
    return this.portal.overview(viewer);
  }

  @Post('posts/:id/decision')
  @HttpCode(204)
  decide(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.portal.decide(viewer, id, parse(decisionSchema, body));
  }

  @Get('designs/:id')
  async preview(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Query('cover') cover: string | undefined, @Res() response: Response) {
    response.sendFile(await this.portal.preview(viewer, id, cover !== undefined), {
      root: UPLOAD_DIR,
      cacheControl: false,
      headers: { 'content-type': 'image/webp', 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff' },
    });
  }

  @Get('files/:id')
  async finalFile(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Res() response: Response) {
    const { name, contentType, filename } = await this.portal.finalFile(viewer, id);
    response.attachment(filename);
    response.sendFile(name, {
      root: UPLOAD_DIR,
      cacheControl: false,
      headers: { 'content-type': contentType, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' },
    });
  }

  @Get('sources/:id')
  async sourceFile(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Res() response: Response) {
    sendDownload(response, UPLOAD_DIR, id, await this.portal.sourceFile(viewer, id));
  }
}
