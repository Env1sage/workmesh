import { createHash, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { env } from '../common/env.js';

export interface Visit { ip: string; place: string | null; userAgent: string; device: string }

export const DEVICE_COOKIE = env.NODE_ENV === 'production' ? '__Host-workmesh-device' : 'workmesh-device';
export const DEVICE_MS = 400 * 24 * 60 * 60_000;
export const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

export const cookieFrom = (request: Request, name: string) =>
  request.headers.cookie?.split('; ').find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);

const header = (request: Request, name: string) => (env.BEHIND_CLOUDFLARE ? request.get(name) : undefined);

/** Who is knocking. Cloudflare's headers are only believed when all traffic comes through it. */
export function visitOf(request: Request): Visit {
  const place = [header(request, 'cf-ipcity'), header(request, 'cf-ipcountry')].filter(Boolean).join(', ');
  return {
    ip: header(request, 'cf-connecting-ip') ?? request.ip ?? 'unknown',
    place: place || null,
    userAgent: (request.get('user-agent') ?? '').slice(0, 300),
    device: cookieFrom(request, DEVICE_COOKIE) ?? newToken(),
  };
}
