import {
  BadRequestException, createParamDecorator, ForbiddenException, SetMetadata, type ExecutionContext,
} from '@nestjs/common';
import type { Viewer } from '@workmesh/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';

export interface SignedInRequest extends Request {
  viewer: Viewer;
}

export const Public = () => SetMetadata('public', true);

/** Who may call a route. Staff only, unless the route says otherwise. */
export type Audience = 'staff' | 'client' | 'everyone';
export const Audience = (audience: Audience) => SetMetadata('audience', audience);

export const CurrentViewer = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<SignedInRequest>().viewer,
);

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new BadRequestException(`${issue?.path.join('.') || 'input'}: ${issue?.message ?? 'invalid'}`);
}

export function demand(allowed: boolean, message = 'You do not have permission to do this.') {
  if (!allowed) throw new ForbiddenException(message);
}

/** Always a download, never opened in the browser, whatever the file claims to be. */
export function sendDownload(response: Response, root: string, id: string, name: string) {
  response.attachment(name);
  response.sendFile(id, {
    root, cacheControl: false,
    headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' },
  });
}
