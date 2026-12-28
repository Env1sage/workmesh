import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { REPORT_LABELS, reportFileSchema, reportNameSchema, reportQuerySchema, type Viewer } from '@workmesh/contracts';
import type { Response } from 'express';
import { CurrentViewer, parse } from '../common/http.js';
import { ReportsService } from './reports.service.js';
import { sendSheet } from './spreadsheet.js';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get(':name')
  show(@CurrentViewer() viewer: Viewer, @Param('name') name: string, @Query() query: unknown) {
    return this.reports.run(viewer, parse(reportNameSchema, name), parse(reportQuerySchema, query).month);
  }

  @Get(':name/file')
  async file(@CurrentViewer() viewer: Viewer, @Param('name') param: string, @Query() query: unknown, @Res() response: Response) {
    const name = parse(reportNameSchema, param);
    const { month, format } = parse(reportFileSchema, query);
    const report = await this.reports.run(viewer, name, month);
    sendSheet(response, report, REPORT_LABELS[name], month, format);
  }
}
