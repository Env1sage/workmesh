import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import {
  createPersonSchema, createTeamSchema, teamMemberSchema, updatePersonSchema, type Viewer,
} from '@workmesh/contracts';
import { CurrentViewer, parse } from '../common/http.js';
import { PeopleService } from './people.service.js';

@Controller()
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get('people')
  list(@CurrentViewer() viewer: Viewer) {
    return this.people.list(viewer);
  }

  @Post('people')
  create(@CurrentViewer() viewer: Viewer, @Body() body: unknown) {
    return this.people.create(viewer, parse(createPersonSchema, body));
  }

  @Patch('people/:id')
  update(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.people.update(viewer, id, parse(updatePersonSchema, body));
  }

  @Get('teams')
  teams(@CurrentViewer() viewer: Viewer) {
    return this.people.teams(viewer);
  }

  @Post('teams')
  createTeam(@CurrentViewer() viewer: Viewer, @Body() body: unknown) {
    return this.people.createTeam(viewer, parse(createTeamSchema, body).name);
  }

  @Put('teams/:id/members/:personId')
  @HttpCode(204)
  setMember(
    @CurrentViewer() viewer: Viewer,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('personId', ParseUUIDPipe) personId: string,
    @Body() body: unknown,
  ) {
    return this.people.setMember(viewer, id, personId, parse(teamMemberSchema, body).isHead);
  }

  @Delete('teams/:id/members/:personId')
  @HttpCode(204)
  removeMember(
    @CurrentViewer() viewer: Viewer,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('personId', ParseUUIDPipe) personId: string,
  ) {
    return this.people.removeMember(viewer, id, personId);
  }
}
