import { rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  createDomainSchema, createMailboxSchema, mailAddressSchema, MAX_MAIL_FILES, MAX_MAIL_MB, sendMailSchema, signatureSchema,
  threadQuerySchema, updateMailboxSchema, updateThreadSchema, type Viewer,
} from '@workmesh/contracts';
import type { Response } from 'express';
import { CurrentViewer, parse, sendDownload } from '../common/http.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import { cleanName, type Upload } from '../references/references.service.js';
import { MailAdminService } from './admin.service.js';
import { MailboxService, type StoredFile } from './mailbox.service.js';

const MAX_BYTES = MAX_MAIL_MB * 1024 * 1024;

@Controller('mail')
export class MailController {
  constructor(private readonly mailboxes: MailboxService, private readonly admin: MailAdminService) {}

  @Get('boxes')
  boxes(@CurrentViewer() viewer: Viewer) {
    return this.mailboxes.list(viewer);
  }

  @Get('contacts')
  contacts(@CurrentViewer() viewer: Viewer) {
    return this.mailboxes.contacts(viewer);
  }

  @Put('boxes/:id/signature')
  @HttpCode(204)
  signature(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.mailboxes.setSignature(viewer, id, parse(signatureSchema, body).signature);
  }

  @Get('boxes/:id/threads')
  threads(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    return this.mailboxes.threads(viewer, id, parse(threadQuerySchema, query));
  }

  @Get('boxes/:id/threads/:threadId')
  thread(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Param('threadId', ParseUUIDPipe) threadId: string) {
    return this.mailboxes.thread(viewer, id, threadId);
  }

  @Patch('boxes/:id/threads/:threadId')
  @HttpCode(204)
  update(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Param('threadId', ParseUUIDPipe) threadId: string, @Body() body: unknown) {
    return this.mailboxes.updateThread(viewer, id, threadId, parse(updateThreadSchema, body));
  }

  @Delete('boxes/:id/threads/:threadId')
  @HttpCode(204)
  remove(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Param('threadId', ParseUUIDPipe) threadId: string) {
    return this.mailboxes.deleteThread(viewer, id, threadId);
  }

  @Post('boxes/:id/messages')
  @UseInterceptors(FilesInterceptor('files', MAX_MAIL_FILES, { dest: UPLOAD_DIR, limits: { fileSize: MAX_BYTES, fieldSize: 1024 * 1024 } }))
  async send(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body('message') message: unknown, @UploadedFiles() uploads: (Upload & { mimetype: string })[] = []) {
    const paths = uploads.map((u) => u.path);
    try {
      const input = parse(sendMailSchema, readJson(message));
      const files: StoredFile[] = [];
      for (const [i, u] of uploads.entries()) {
        const fileId = randomUUID();
        await rename(paths[i]!, join(UPLOAD_DIR, fileId));
        paths[i] = join(UPLOAD_DIR, fileId);
        files.push({ fileId, name: cleanName(u.originalname), type: u.mimetype, size: u.size });
      }
      return await this.mailboxes.send(viewer, id, input, files);
    } catch (error) {
      await Promise.all(paths.map((path) => rm(path, { force: true })));
      throw error;
    }
  }

  @Post('messages/:id/retry')
  retry(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.mailboxes.retry(viewer, id);
  }

  @Get('files/:id')
  async file(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Res() response: Response) {
    const { name, fileId } = await this.mailboxes.file(viewer, id);
    sendDownload(response, UPLOAD_DIR, fileId, name);
  }

  @Get('admin')
  overview(@CurrentViewer() viewer: Viewer) {
    return this.admin.overview(viewer);
  }

  @Post('admin/domains')
  addDomain(@CurrentViewer() viewer: Viewer, @Body() body: unknown) {
    return this.admin.addDomain(viewer, parse(createDomainSchema, body).name);
  }

  @Post('admin/domains/:id/check')
  @HttpCode(204)
  checkDomain(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.admin.checkDomain(viewer, id);
  }

  @Delete('admin/domains/:id')
  @HttpCode(204)
  removeDomain(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.admin.removeDomain(viewer, id);
  }

  @Post('admin/boxes')
  addMailbox(@CurrentViewer() viewer: Viewer, @Body() body: unknown) {
    return this.admin.addMailbox(viewer, parse(createMailboxSchema, body));
  }

  @Patch('admin/boxes/:id')
  @HttpCode(204)
  updateMailbox(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.admin.updateMailbox(viewer, id, parse(updateMailboxSchema, body));
  }

  @Post('admin/boxes/:id/addresses')
  addAddress(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.admin.addAddress(viewer, id, parse(mailAddressSchema, body));
  }

  @Delete('admin/boxes/:id/addresses/:address')
  @HttpCode(204)
  removeAddress(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Param('address') address: string) {
    return this.admin.removeAddress(viewer, id, address);
  }

  @Post('admin/boxes/:id/password')
  resetPassword(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.admin.resetPassword(viewer, id);
  }
}

function readJson(value: unknown): unknown {
  try {
    return JSON.parse(String(value));
  } catch {
    throw new BadRequestException('The email could not be read.');
  }
}
