import { randomUUID } from 'node:crypto';
import { access, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AGENCY_NAME } from '@workmesh/contracts';
import sharp from 'sharp';

const MAX_SIDE = 1200;
const escapeXml = (text: string) => text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

const overlay = (width: number, height: number, text: string) => {
  const tile = text.length * 13 + 80;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><pattern id="mark" width="${tile}" height="130" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
      <text x="10" y="70" font-family="sans-serif" font-size="24" font-weight="700" fill="#fff" fill-opacity="0.5" stroke="#000" stroke-opacity="0.35" stroke-width="1">${escapeXml(text)}</text>
    </pattern></defs>
    <rect width="100%" height="100%" fill="url(#mark)"/>
  </svg>`);
};

/** A small, watermarked copy of a design. Made once, then reused. */
export async function previewPath(folder: string, fileId: string, clientName: string) {
  const name = `${fileId}.preview.webp`;
  const target = join(folder, name);
  try {
    await access(target);
    return name;
  } catch {
    const { data, info } = await sharp(join(folder, fileId))
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const image = await sharp(data, { raw: { width, height, channels } })
      .composite([{ input: overlay(width, height, `${AGENCY_NAME} · Preview for ${clientName}`) }])
      .webp({ quality: 80 })
      .toBuffer();
    const draft = join(folder, `${randomUUID()}.tmp`);
    await writeFile(draft, image);
    await rename(draft, target);
    return name;
  }
}
