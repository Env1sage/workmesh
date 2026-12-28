import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  adjustmentSchema, assetSchema, candidateSchema, checklistItemSchema, cycleSchema, decideLeaveSchema, doneSchema, employmentSchema, feedbackSchema, headReviewSchema, holidaySchema,
  hrSettingsSchema, isHr, jobSchema, joinerSchema, leaveRequestSchema, leavingSchema, markSchema, MAX_STAFF_DOCUMENT_MB, monthQuerySchema, moveCandidateSchema, payFileSchema, policySchema,
  privateDetailsSchema, proposeSalarySchema, selfReviewSchema, signPolicySchema, updateJobSchema, type MyHrDto, type Viewer,
} from '@workmesh/contracts';
import type { Request, Response } from 'express';
import { visitOf } from '../auth/sign-ins.js';
import { CurrentViewer, demand, parse, sendDownload } from '../common/http.js';
import { UPLOAD_DIR } from '../designs/designs.service.js';
import type { Upload } from '../references/references.service.js';
import { sendSheet } from '../reports/spreadsheet.js';
import { HiringService } from './hiring.service.js';
import { PayrollService } from './payroll.service.js';
import { StaffService } from './staff.service.js';
import { TimeService } from './time.service.js';

const Id = () => Param('id', ParseUUIDPipe);
const OneFile = () => UseInterceptors(FilesInterceptor('files', 1, { dest: UPLOAD_DIR, limits: { fileSize: MAX_STAFF_DOCUMENT_MB * 1024 * 1024 } }));
const monthOf = (month: string) => parse(monthQuerySchema, { month }).month;

@Controller('hr')
export class HrController {
  constructor(private readonly staff: StaffService, private readonly time: TimeService, private readonly payroll: PayrollService, private readonly hiring: HiringService) {}

  @Get('me')
  async me(@CurrentViewer() viewer: Viewer): Promise<MyHrDto> {
    const [record, today, balances, leaves, steps, policies, appraisals] = await Promise.all([
      this.staff.show(viewer, viewer.id), this.time.today(viewer.id), this.time.balances(viewer.id), this.time.ownLeaves(viewer),
      this.staff.stepsFor(viewer), this.staff.policies(viewer), this.hiring.ownAppraisals(viewer),
    ]);
    return {
      record, today: today.mark, canMark: today.canMark && record.employment?.type !== 'freelancer', balances, leaves, steps, appraisals,
      policies: policies.map((p) => ({ ...p, signedBy: [], waitingFor: [] })),
    };
  }

  @Get('people') people(@CurrentViewer() v: Viewer) { return this.staff.list(v); }
  @Post('joiners') addJoiner(@CurrentViewer() v: Viewer, @Body() body: unknown) { return this.staff.addJoiner(v, parse(joinerSchema, body)); }
  @Get('people/:id') person(@CurrentViewer() v: Viewer, @Id() id: string) { return this.staff.show(v, id); }
  @Put('people/:id/employment') @HttpCode(204) setEmployment(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.staff.setEmployment(v, id, parse(employmentSchema, body)); }
  @Put('people/:id/details') @HttpCode(204) setDetails(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.staff.setDetails(v, id, parse(privateDetailsSchema, body)); }
  @Post('people/:id/documents') @OneFile() addDocument(@CurrentViewer() v: Viewer, @Id() id: string, @UploadedFiles() files?: Upload[]) { return this.staff.addDocument(v, id, files); }
  @Get('documents/:id') async document(@CurrentViewer() v: Viewer, @Id() id: string, @Res() response: Response) { sendDownload(response, UPLOAD_DIR, id, (await this.staff.document(v, id)).name); }
  @Delete('documents/:id') @HttpCode(204) removeDocument(@CurrentViewer() v: Viewer, @Id() id: string) { return this.staff.removeDocument(v, id); }
  @Post('people/:id/checklist') addStep(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.staff.addStep(v, id, parse(checklistItemSchema, body)); }
  @Patch('checklist/:id') @HttpCode(204) setStep(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.staff.setStep(v, id, parse(doneSchema, body).done); }
  @Post('people/:id/leaving') @HttpCode(204) setLeaving(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.staff.setLeaving(v, id, parse(leavingSchema, body).lastDay); }
  @Delete('people/:id/leaving') @HttpCode(204) cancelLeaving(@CurrentViewer() v: Viewer, @Id() id: string) { return this.staff.setLeaving(v, id, null); }
  @Post('people/:id/assets') addAsset(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.staff.addAsset(v, id, parse(assetSchema, body)); }
  @Patch('assets/:id') @HttpCode(204) returnAsset(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.staff.returnAsset(v, id, parse(doneSchema, body).done); }
  @Post('people/:id/salaries') proposeSalary(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.staff.proposeSalary(v, id, parse(proposeSalarySchema, body)); }
  @Post('salaries/:id/approval') @HttpCode(204) approveSalary(@CurrentViewer() v: Viewer, @Id() id: string) { return this.staff.approveSalary(v, id); }
  @Delete('salaries/:id') @HttpCode(204) dropSalary(@CurrentViewer() v: Viewer, @Id() id: string) { return this.staff.dropSalary(v, id); }

  @Get('policies') policies(@CurrentViewer() v: Viewer) { return this.staff.policies(v); }
  @Post('policies') addPolicy(@CurrentViewer() v: Viewer, @Body() body: unknown) { return this.staff.addPolicy(v, parse(policySchema, body)); }
  @Delete('policies/:id') @HttpCode(204) retirePolicy(@CurrentViewer() v: Viewer, @Id() id: string) { return this.staff.retirePolicy(v, id); }
  @Post('policies/:id/signature') sign(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown, @Req() request: Request) { return this.staff.sign(v, id, parse(signPolicySchema, body).name, visitOf(request).ip); }

  @Get('settings') async settings(@CurrentViewer() v: Viewer) {
    demand(isHr(v.role));
    return { ...(await this.time.settings()), holidays: await this.time.holidays() };
  }
  @Put('settings') @HttpCode(204) saveSettings(@CurrentViewer() v: Viewer, @Body() body: unknown) { return this.time.saveSettings(v, parse(hrSettingsSchema, body)); }
  @Post('holidays') addHoliday(@CurrentViewer() v: Viewer, @Body() body: unknown) { return this.time.addHoliday(v, parse(holidaySchema, body)); }
  @Delete('holidays/:day') @HttpCode(204) removeHoliday(@CurrentViewer() v: Viewer, @Param('day') day: string) { return this.time.removeHoliday(v, parse(holidaySchema.shape.day, day)); }

  @Get('attendance') attendance(@CurrentViewer() v: Viewer, @Query() query: unknown) { return this.time.sheet(v, parse(monthQuerySchema, query).month); }
  @Put('attendance') @HttpCode(204) mark(@CurrentViewer() v: Viewer, @Body() body: unknown) { return this.time.mark(v, parse(markSchema, body)); }
  @Get('leaves') leaves(@CurrentViewer() v: Viewer) { return this.time.leaves(v); }
  @Post('leaves') askLeave(@CurrentViewer() v: Viewer, @Body() body: unknown) { return this.time.askLeave(v, parse(leaveRequestSchema, body)); }
  @Post('leaves/:id/decision') @HttpCode(204) decide(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.time.decide(v, id, parse(decideLeaveSchema, body)); }
  @Delete('leaves/:id') @HttpCode(204) cancelLeave(@CurrentViewer() v: Viewer, @Id() id: string) { return this.time.cancelLeave(v, id); }

  @Get('payroll/:month') show(@CurrentViewer() v: Viewer, @Param('month') month: string) { return this.payroll.show(v, monthOf(month)); }
  @Post('payroll/:month/adjustments') adjust(@CurrentViewer() v: Viewer, @Param('month') month: string, @Body() body: unknown) { return this.payroll.adjust(v, monthOf(month), parse(adjustmentSchema, body)); }
  @Delete('adjustments/:id') @HttpCode(204) removeAdjustment(@CurrentViewer() v: Viewer, @Id() id: string) { return this.payroll.removeAdjustment(v, id); }
  @Post('payroll/:month/final') finish(@CurrentViewer() v: Viewer, @Param('month') month: string) { return this.payroll.finish(v, monthOf(month)); }
  @Delete('payroll/:month/final') @HttpCode(204) reopen(@CurrentViewer() v: Viewer, @Param('month') month: string) { return this.payroll.reopen(v, monthOf(month)); }
  @Get('payroll/:month/file') async payFile(@CurrentViewer() v: Viewer, @Param('month') param: string, @Query() query: unknown, @Res() response: Response) {
    const month = monthOf(param);
    const { kind, format } = parse(payFileSchema, query);
    const { title, report } = await this.payroll.file(v, month, kind);
    sendSheet(response, report, title, month, format);
  }
  @Get('payslips/:id/file') async payslip(@CurrentViewer() v: Viewer, @Id() id: string, @Res() response: Response) {
    const { name, content } = await this.payroll.payslip(v, id);
    response.attachment(name);
    response.set({ 'content-type': 'application/pdf', 'cache-control': 'private, no-store' }).send(content);
  }

  @Get('jobs') jobs(@CurrentViewer() v: Viewer) { return this.hiring.jobs(v); }
  @Post('jobs') addJob(@CurrentViewer() v: Viewer, @Body() body: unknown) { return this.hiring.addJob(v, parse(jobSchema, body)); }
  @Patch('jobs/:id') @HttpCode(204) setOpen(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.hiring.setOpen(v, id, parse(updateJobSchema, body).open); }
  @Post('jobs/:id/candidates') addCandidate(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.hiring.addCandidate(v, id, parse(candidateSchema, body)); }
  @Post('candidates/:id/cv') @OneFile() setCv(@CurrentViewer() v: Viewer, @Id() id: string, @UploadedFiles() files?: Upload[]) { return this.hiring.setCv(v, id, files); }
  @Get('candidates/:id/cv') async cv(@CurrentViewer() v: Viewer, @Id() id: string, @Res() response: Response) {
    const file = await this.hiring.cv(v, id);
    sendDownload(response, UPLOAD_DIR, file.id, file.name);
  }
  @Patch('candidates/:id') @HttpCode(204) move(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.hiring.move(v, id, parse(moveCandidateSchema, body)); }
  @Delete('candidates/:id') @HttpCode(204) removeCandidate(@CurrentViewer() v: Viewer, @Id() id: string) { return this.hiring.removeCandidate(v, id); }
  @Post('candidates/:id/feedback') addFeedback(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.hiring.addFeedback(v, id, parse(feedbackSchema, body)); }
  @Post('candidates/:id/hire') hire(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.hiring.hire(v, id, parse(employmentSchema, body)); }

  @Get('appraisals') appraisals(@CurrentViewer() v: Viewer) { return this.hiring.appraisals(v); }
  @Post('appraisals') startCycle(@CurrentViewer() v: Viewer, @Body() body: unknown) {
    const { name, dueOn } = parse(cycleSchema, body);
    return this.hiring.startCycle(v, name, dueOn);
  }
  @Put('appraisals/:id/self') @HttpCode(204) writeSelf(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.hiring.writeSelf(v, id, parse(selfReviewSchema, body)); }
  @Put('appraisals/:id/review') @HttpCode(204) writeReview(@CurrentViewer() v: Viewer, @Id() id: string, @Body() body: unknown) { return this.hiring.writeReview(v, id, parse(headReviewSchema, body)); }
}
