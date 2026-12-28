import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import { cleanName, type Upload } from '../references/references.service.js';

/** Stores one uploaded file and saves its record. If anything fails, no file is left behind. */
export async function keepUpload(uploads: Upload[] | undefined, save: (file: { id: string; name: string; size: number }) => Promise<unknown>) {
  const [upload] = uploads ?? [];
  if (!upload) throw new BadRequestException('Choose a file.');
  const file = { id: randomUUID(), name: cleanName(upload.originalname), size: upload.size };
  const target = join(UPLOAD_DIR, file.id);
  try {
    await rename(upload.path, target);
    await save(file);
    return { id: file.id };
  } catch (error) {
    await Promise.all([upload.path, target].map((path) => rm(path, { force: true })));
    throw error;
  }
}

export const dropUpload = (id: string) => rm(join(UPLOAD_DIR, id), { force: true });
