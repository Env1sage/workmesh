import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { canAttachDesign, canEditTask, canOpenFile, type Viewer } from '@workmesh/contracts';
import { Db, record } from '../common/db.js';
import { demand } from '../common/http.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import { facts, TasksService } from '../tasks/tasks.service.js';

export interface Upload { path: string; originalname: string; size: number }

/** Browsers send file names as UTF-8, but the upload parser reads them as Latin-1. */
export const cleanName = (name: string) =>
  Buffer.from(name, 'latin1').toString('utf8').replace(/[\p{Cc}\\/]/gu, '_').slice(-200) || 'file';

@Injectable()
export class ReferencesService {
  constructor(private readonly db: Db, private readonly tasks: TasksService) {}

  async add(viewer: Viewer, taskId: string, uploads: Upload[], isSource = false) {
    const paths = uploads.map((u) => u.path);
    try {
      const { task, link } = await this.tasks.find(viewer, taskId);
      demand(canAttachDesign(viewer, link, facts(task)));
      if (!uploads.length) throw new BadRequestException('Choose at least one file.');
      const files = uploads.map(({ originalname, size }) => ({ id: randomUUID(), name: cleanName(originalname), size }));
      for (const [i, file] of files.entries()) {
        const target = join(UPLOAD_DIR, file.id);
        await rename(paths[i]!, target);
        paths[i] = target;
      }
      await this.db.$transaction(async (tx) => {
        await tx.reference.createMany({ data: files.map((f) => ({ ...f, taskId, isSource, uploaderId: viewer.id })) });
        await record(tx, isSource ? 'source.added' : 'reference.added', viewer.id, { title: task.title, files: files.map((f) => f.name) }, taskId);
      });
    } catch (error) {
      await Promise.all(paths.map((path) => rm(path, { force: true })));
      throw error;
    }
  }

  async file(viewer: Viewer, id: string) {
    const { file } = await this.find(viewer, id);
    demand(canOpenFile(viewer, file), 'Interns and freelancers cannot download source files.');
    return file;
  }

  async remove(viewer: Viewer, id: string) {
    const { file, task, link } = await this.find(viewer, id);
    demand(file.uploaderId === viewer.id || canEditTask(viewer, link, facts(task)));
    await this.db.$transaction(async (tx) => {
      await tx.reference.delete({ where: { id } });
      await record(tx, file.isSource ? 'source.removed' : 'reference.removed', viewer.id, { title: task.title, files: [file.name] }, task.id);
    });
    await rm(join(UPLOAD_DIR, id), { force: true });
  }

  private async find(viewer: Viewer, id: string) {
    const file = await this.db.reference.findUnique({ where: { id } });
    if (!file) throw new NotFoundException('File not found.');
    return { file, ...(await this.tasks.find(viewer, file.taskId)) };
  }
}
