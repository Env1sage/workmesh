import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  candidateSchema, canSetRole, employmentSchema, feedbackSchema, headReviewSchema, isHr, jobSchema, moveCandidateSchema, selfReviewSchema,
  type AppraisalDto, type JobDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Db, record } from '../common/db.js';
import { demand } from '../common/http.js';
import { dropUpload, keepUpload } from '../common/uploads.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Upload } from '../references/references.service.js';
import { day, ref, StaffService } from './staff.service.js';

const parts = { cycle: true, person: ref, reviewer: ref } as const;

@Injectable()
export class HiringService {
  constructor(private readonly db: Db, private readonly staff: StaffService) {}

  /** Every opening for HR, their own teams' for a head. */
  private jobsFor(viewer: Viewer): Prisma.JobWhereInput {
    demand(isHr(viewer.role) || viewer.role === 'head');
    return isHr(viewer.role) ? {} : { team: { members: { some: { personId: viewer.id, isHead: true } } } };
  }

  async jobs(viewer: Viewer): Promise<JobDto[]> {
    const jobs = await this.db.job.findMany({
      where: this.jobsFor(viewer), orderBy: [{ open: 'desc' }, { createdAt: 'asc' }],
      include: { team: ref, candidates: { orderBy: { createdAt: 'asc' }, include: { feedback: { include: { author: ref }, orderBy: { createdAt: 'asc' } } } } },
    });
    return jobs.map((j) => ({
      id: j.id, title: j.title, role: j.role, team: j.team, description: j.description, open: j.open,
      candidates: j.candidates.map((c) => ({
        id: c.id, name: c.name, email: c.email, phone: c.phone, note: c.note, stage: c.stage, at: c.createdAt.toISOString(),
        cv: c.cvId ? { name: c.cvName!, size: c.cvSize! } : null,
        feedback: c.feedback.map((f) => ({ id: f.id, at: f.createdAt.toISOString(), by: f.author, rating: f.rating, body: f.body })),
      })),
    }));
  }

  async addJob(viewer: Viewer, input: z.output<typeof jobSchema>) {
    demand(isHr(viewer.role));
    demand(canSetRole(viewer.role, null, input.role), 'Only a founder can hire for this role.');
    const { id } = await this.db.job.create({ data: input });
    await record(this.db, 'job.opened', viewer.id, { name: input.title });
    return { id };
  }

  async setOpen(viewer: Viewer, id: string, open: boolean) {
    demand(isHr(viewer.role));
    const { count } = await this.db.job.updateMany({ where: { id }, data: { open } });
    if (!count) throw new NotFoundException('Job not found.');
  }

  async addCandidate(viewer: Viewer, jobId: string, input: z.output<typeof candidateSchema>) {
    demand(isHr(viewer.role));
    if (!(await this.db.job.findFirst({ where: { id: jobId, open: true } }))) throw new ConflictException('This job is closed.');
    const { id } = await this.db.candidate.create({ data: { ...input, jobId } });
    return { id };
  }

  async setCv(viewer: Viewer, id: string, uploads: Upload[] | undefined) {
    let old: string | null = null;
    const saved = await keepUpload(uploads, async (file) => {
      demand(isHr(viewer.role));
      old = (await this.candidate(viewer, id)).cvId;
      await this.db.candidate.update({ where: { id }, data: { cvId: file.id, cvName: file.name, cvSize: file.size } });
    });
    if (old) await dropUpload(old);
    return saved;
  }

  async cv(viewer: Viewer, id: string) {
    const { cvId, cvName } = await this.candidate(viewer, id);
    if (!cvId || !cvName) throw new NotFoundException('No CV was added.');
    return { id: cvId, name: cvName };
  }

  async move(viewer: Viewer, id: string, { stage }: z.output<typeof moveCandidateSchema>) {
    demand(isHr(viewer.role));
    const { count } = await this.db.candidate.updateMany({ where: { id, stage: { not: 'hired' } }, data: { stage } });
    if (!count) throw new ConflictException('This person was already hired.');
  }

  async addFeedback(viewer: Viewer, id: string, input: z.output<typeof feedbackSchema>) {
    await this.candidate(viewer, id);
    await this.db.feedback.create({ data: { ...input, candidateId: id, authorId: viewer.id } });
    return {};
  }

  /** Deletes a candidate's details and CV, for people who were not hired. */
  async removeCandidate(viewer: Viewer, id: string) {
    demand(isHr(viewer.role));
    const { cvId, stage } = await this.candidate(viewer, id);
    if (stage === 'hired') throw new ConflictException('This person works here now.');
    await this.db.candidate.delete({ where: { id } });
    if (cvId) await dropUpload(cvId);
  }

  async hire(viewer: Viewer, id: string, employment: z.output<typeof employmentSchema>) {
    demand(isHr(viewer.role));
    const { name, email, job } = await this.candidate(viewer, id);
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.candidate.updateMany({ where: { id, stage: { not: 'hired' } }, data: { stage: 'hired' } });
      if (!count) throw new ConflictException('This person was already hired.');
      const person = await this.staff.join(tx, viewer, { ...employment, name, email: email.toLowerCase() || null, role: job.role, teamId: job.teamId });
      return { id: person.id };
    });
  }

  async appraisals(viewer: Viewer): Promise<AppraisalDto[]> {
    const rows = await this.db.appraisal.findMany({
      where: isHr(viewer.role) ? {} : { reviewerId: viewer.id }, include: parts, orderBy: [{ cycle: { createdAt: 'desc' } }, { person: { name: 'asc' } }],
    });
    return rows.map((a) => this.toAppraisal(viewer, a));
  }

  async ownAppraisals(viewer: Viewer): Promise<AppraisalDto[]> {
    const rows = await this.db.appraisal.findMany({ where: { personId: viewer.id }, include: parts, orderBy: { cycle: { createdAt: 'desc' } } });
    return rows.map((a) => this.toAppraisal(viewer, a));
  }

  async startCycle(viewer: Viewer, name: string, dueOn: string) {
    demand(isHr(viewer.role));
    return this.db.$transaction(async (tx) => {
      if (await tx.appraisalCycle.findUnique({ where: { name } })) throw new ConflictException('A cycle with this name exists.');
      const staff = await tx.employment.findMany({ where: { type: 'full_time', person: { active: true } } });
      const { id } = await tx.appraisalCycle.create({
        data: { name, dueOn: new Date(dueOn), appraisals: { create: staff.map((e) => ({ personId: e.personId, reviewerId: e.managerId })) } },
      });
      await record(tx, 'appraisal.started', viewer.id, { name });
      return { id };
    });
  }

  async writeSelf(viewer: Viewer, id: string, input: z.output<typeof selfReviewSchema>) {
    const row = await this.appraisal(id);
    demand(row.personId === viewer.id);
    const { count } = await this.db.appraisal.updateMany({ where: { id, reviewedAt: null }, data: { ...input, selfAt: new Date() } });
    if (!count) throw new ConflictException('Your head has already finished this review.');
  }

  async writeReview(viewer: Viewer, id: string, input: z.output<typeof headReviewSchema>) {
    const row = await this.appraisal(id);
    demand(this.canReview(viewer, row));
    if (!row.selfAt) throw new ConflictException(`${row.person.name} has not written their part yet.`);
    await this.db.appraisal.update({ where: { id }, data: { ...input, reviewedAt: new Date() } });
    await record(this.db, 'appraisal.reviewed', viewer.id, { name: row.person.name });
  }

  private canReview(viewer: Viewer, row: { personId: string; reviewerId: string | null }) {
    return row.personId !== viewer.id && (row.reviewerId === viewer.id || (!row.reviewerId && isHr(viewer.role)) || viewer.role === 'founder');
  }

  private toAppraisal(viewer: Viewer, a: Prisma.AppraisalGetPayload<{ include: typeof parts }>): AppraisalDto {
    return {
      id: a.id, cycle: { id: a.cycle.id, name: a.cycle.name, dueOn: day(a.cycle.dueOn) }, person: a.person, reviewer: a.reviewer, goals: a.goals, selfReview: a.selfReview,
      selfAt: a.selfAt?.toISOString() ?? null, review: a.review, rating: a.rating, reviewedAt: a.reviewedAt?.toISOString() ?? null,
      canWriteSelf: a.personId === viewer.id && !a.reviewedAt, canReview: this.canReview(viewer, a) && a.selfAt !== null,
    };
  }

  private async appraisal(id: string) {
    const row = await this.db.appraisal.findUnique({ where: { id }, include: parts });
    if (!row) throw new NotFoundException('Appraisal not found.');
    return row;
  }

  private async candidate(viewer: Viewer, id: string) {
    const row = await this.db.candidate.findFirst({ where: { id, job: this.jobsFor(viewer) }, include: { job: true } });
    if (!row) throw new NotFoundException('Candidate not found.');
    return row;
  }
}
