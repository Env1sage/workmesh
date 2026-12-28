import { Body, Controller, Delete, Get, HttpCode, Post, Put, Req, Res } from '@nestjs/common';
import {
  canAddClient, canManageMail, canManagePeople, changePasswordSchema, passwordSignInSchema, canManageTeams, canSeeActivity, canSeeDirectory, canSeeInvoices, canSeeReports, createSessionSchema,
  requestLinkSchema, type MeDto, type Viewer,
} from '@workmesh/contracts';
import type { Request, Response } from 'express';
import { Db } from '../common/db.js';
import { env } from '../common/env.js';
import { Audience, CurrentViewer, parse, Public } from '../common/http.js';
import { SESSION_COOKIE, sessionToken } from './auth.guard.js';
import { AuthService, SESSION_MS } from './auth.service.js';
import { DEVICE_COOKIE, DEVICE_MS, visitOf, type Visit } from './sign-ins.js';

const cookie = { httpOnly: true, sameSite: 'lax', secure: env.NODE_ENV === 'production', path: '/' } as const;

function remember(response: Response, token: string, { device }: Visit) {
  response.cookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_MS });
  response.cookie(DEVICE_COOKIE, device, { ...cookie, maxAge: DEVICE_MS });
}

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly db: Db) {}

  @Public()
  @Post('auth/links')
  @HttpCode(202)
  requestLink(@Body() body: unknown) {
    this.auth.requestLinkInBackground(parse(requestLinkSchema, body).email);
    return {};
  }

  @Public()
  @Post('auth/sessions')
  async signIn(@Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const visit = visitOf(request);
    remember(response, await this.auth.createSession(parse(createSessionSchema, body).token, visit), visit);
    return {};
  }

  @Public()
  @Post('auth/password-sessions')
  async signInWithPassword(@Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const { address, password } = parse(passwordSignInSchema, body);
    const visit = visitOf(request);
    remember(response, await this.auth.createPasswordSession(address, password, visit), visit);
    return {};
  }

  @Audience('everyone')
  @Put('me/password')
  @HttpCode(204)
  async changePassword(@CurrentViewer() viewer: Viewer, @Body() body: unknown, @Req() request: Request) {
    const { current, next } = parse(changePasswordSchema, body);
    await this.auth.changePassword(viewer, current, next, sessionToken(request)!);
  }

  @Audience('everyone')
  @Delete('auth/sessions/current')
  @HttpCode(204)
  async signOut(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.endSession(sessionToken(request) ?? '');
    response.clearCookie(SESSION_COOKIE, cookie);
  }

  @Audience('everyone')
  @Get('me')
  async me(@CurrentViewer() viewer: Viewer, @Req() request: Request): Promise<MeDto> {
    const mine = { active: true, OR: [{ ownerId: viewer.id }, { members: { some: { personId: viewer.id } } }] };
    const [session, boxes, unreadMail] = await Promise.all([
      this.auth.viewer(sessionToken(request) ?? ''), this.db.mailbox.count({ where: mine }),
      this.db.mailMessage.count({ where: { folder: 'inbox', read: false, mailbox: mine } }),
    ]);
    const { id, name, email, role, active, teams, assignments, credential } = await this.db.person.findUniqueOrThrow({
      where: { id: viewer.id },
      include: { credential: { select: { personId: true } }, teams: { include: { team: true } }, assignments: { where: { responsibility: 'servicing' }, take: 1 } },
    });
    return {
      person: { id, name, email, role, active },
      hasMail: boxes > 0, unreadMail, hasPassword: credential !== null, mustChangePassword: session?.mustChangePassword ?? false,
      can: {
        managePeople: canManagePeople(role),
        manageTeams: canManageTeams(role),
        addClient: canAddClient(viewer, teams.some((t) => t.team.name === 'Servicing')),
        seeDirectory: canSeeDirectory(role),
        seeActivity: canSeeActivity(role),
        manageMail: canManageMail(role),
        seeReports: canSeeReports(role),
        seeInvoices: canSeeInvoices(viewer, { responsibilities: assignments.map((a) => a.responsibility), headReach: false }),
      },
    };
  }
}
