import {
  ForbiddenException, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { env } from '../common/env.js';
import type { Audience, SignedInRequest } from '../common/http.js';
import { AuthService } from './auth.service.js';
import { cookieFrom } from './sign-ins.js';

export const SESSION_COOKIE = env.NODE_ENV === 'production' ? '__Host-workmesh' : 'workmesh';

export const sessionToken = (request: Request) => cookieFrom(request, SESSION_COOKIE);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<SignedInRequest>();
    if (request.method !== 'GET' && request.headers.origin !== env.WEB_ORIGIN) {
      throw new ForbiddenException('Request came from another site.');
    }
    if (this.reflector.get<boolean>('public', context.getHandler())) return true;
    const token = sessionToken(request);
    const session = token ? await this.auth.viewer(token) : null;
    if (!session) throw new UnauthorizedException('Sign in to continue.');
    const { viewer, mustChangePassword } = session;
    const audience = this.reflector.getAllAndOverride<Audience | undefined>('audience', [context.getHandler(), context.getClass()]) ?? 'staff';
    if (audience !== 'everyone' && (audience === 'client') !== (viewer.role === 'client')) {
      throw new ForbiddenException('You do not have permission to do this.');
    }
    if (mustChangePassword && audience !== 'everyone') throw new ForbiddenException('Choose your own password first.');
    request.viewer = viewer;
    return true;
  }
}
