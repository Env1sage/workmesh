import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  createCommentSchema, createTaskSchema, moveTaskSchema, taskQuerySchema, updateCommentSchema, updateTaskSchema, type Viewer,
} from '@workmesh/contracts';
import { CurrentViewer, parse } from '../common/http.js';
import { TasksService } from './tasks.service.js';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  list(@CurrentViewer() viewer: Viewer, @Query() query: unknown) {
    return this.tasks.list(viewer, parse(taskQuerySchema, query));
  }

  @Post()
  create(@CurrentViewer() viewer: Viewer, @Body() body: unknown) {
    return this.tasks.create(viewer, parse(createTaskSchema, body));
  }

  @Get(':id')
  detail(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.tasks.detail(viewer, id);
  }

  @Patch(':id')
  @HttpCode(204)
  update(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.tasks.update(viewer, id, parse(updateTaskSchema, body));
  }

  @Post(':id/moves')
  @HttpCode(204)
  move(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.tasks.move(viewer, id, parse(moveTaskSchema, body));
  }

  @Post(':id/comments')
  comment(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.tasks.comment(viewer, id, parse(createCommentSchema, body));
  }

  @Patch(':id/comments/:commentId')
  @HttpCode(204)
  resolvePin(
    @CurrentViewer() viewer: Viewer,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() body: unknown,
  ) {
    return this.tasks.resolvePin(viewer, id, commentId, parse(updateCommentSchema, body).resolved);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentViewer() viewer: Viewer, @Param('id', ParseUUIDPipe) id: string) {
    return this.tasks.remove(viewer, id);
  }
}
