import { randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { canChangeDesign, DESIGN_OPEN_STATUSES, FINAL_STATUSES, type Viewer } from '@workmesh/contracts';
import { Db, record } from '../common/db.js';
import { env } from '../common/env.js';
import { demand } from '../common/http.js';
import { previewPath } from '../portal/watermark.js';
import { facts, TasksService } from '../tasks/tasks.service.js';

export const UPLOAD_DIR = resolve(env.UPLOAD_DIR);

const SIGNATURES: [type: string, matches: (head: Buffer) => boolean][] = [
  ['image/png', (head) => head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))],
  ['image/jpeg', (head) => head.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))],
  ['image/webp', (head) => head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP'],
  ['image/gif', (head) => /^GIF8[79]a/.test(head.toString('latin1', 0, 6))],
];

async function imageType(path: string) {
  const file = await open(path);
  try {
    const { buffer } = await file.read(Buffer.alloc(12), 0, 12, 0);
    return SIGNATURES.find(([, matches]) => matches(buffer))?.[0];
  } finally {
    await file.close();
  }
}

@Injectable()
export class DesignsService {
  constructor(private readonly db: Db, private readonly tasks: TasksService) {}

  async upload(viewer: Viewer, taskId: string, uploads: { path: string }[]) {
    const paths = uploads.map((u) => u.path);
    try {
      const { task, link } = await this.tasks.find(viewer, taskId);
      demand(canChangeDesign(viewer, link, facts(task)), 'This design is locked. Request changes first to replace it.');
      if (!paths.length) throw new BadRequestException('Choose at least one image.');
      const types = await Promise.all(paths.map(imageType));
      const files = types.map((contentType, position) => {
        if (!contentType) throw new BadRequestException('Upload PNG, JPG, WebP or GIF images.');
        return { id: randomUUID(), contentType, position };
      });
      for (const [i, file] of files.entries()) {
        const target = join(UPLOAD_DIR, file.id);
        await rename(paths[i]!, target);
        paths[i] = target;
      }
      return await this.db.$transaction(async (tx) => {
        const [updated] = await tx.task.updateManyAndReturn({
          where: { id: taskId, deletedAt: null, status: { in: DESIGN_OPEN_STATUSES } },
          data: { designVersion: { increment: 1 } },
          select: { designVersion: true },
        });
        if (!updated) throw new ConflictException('This task was just moved. Reload and try again.');
        const version = updated.designVersion;
        await tx.design.create({ data: { taskId, version, uploaderId: viewer.id, files: { create: files } } });
        await record(tx, 'design.uploaded', viewer.id, { title: task.title, version }, taskId);
        return { version };
      });
    } catch (error) {
      await Promise.all(paths.map((path) => rm(path, { force: true })));
      throw error;
    }
  }

  async file(viewer: Viewer, id: string) {
    const file = await this.db.designFile.findUnique({ where: { id }, include: { design: true } });
    if (!file) throw new NotFoundException('Design not found.');
    const { task } = await this.tasks.find(viewer, file.design.taskId);
    if (viewer.role === 'intern' && FINAL_STATUSES.includes(task.status)) {
      return { name: await previewPath(UPLOAD_DIR, file.id, task.list.folder.client.name), contentType: 'image/webp' };
    }
    return { name: file.id, contentType: file.contentType };
  }
}
