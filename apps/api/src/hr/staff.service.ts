import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  assetSchema, canApproveSalary, checklistItemSchema, employmentSchema, isHr, joinerSchema, privateDetailsSchema, proposeSalarySchema, RESPONSIBILITY_LABELS,
  type ChecklistItemDto, type EmploymentDto, type PersonDto, type PolicyDto, type PrivateDetails, type StaffRecordDto, type StaffRowDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Db, record, type Tx } from '../common/db.js';
import { demand } from '../common/http.js';
import { seal, unseal } from '../common/secrets.js';
import { dropUpload, keepUpload } from '../common/uploads.js';
import type { Prisma } from '../generated/prisma/client.js';
import { agencyToday } from '../months/months.service.js';
import { PeopleService } from '../people/people.service.js';
import type { Upload } from '../references/references.service.js';

export const ref = { select: { id: true, name: true } } as const;
export const day = (date: Date) => date.toISOString().slice(0, 10);
const dayOrNull = (date: Date | null) => date && day(date);
const dateOrNull = (value: string | null) => (value ? new Date(value) : null);
const step = { person: ref, assignee: ref, doneBy: ref } as const;

const JOINING = ['Confirm role and team', 'Give induction and first tasks', 'Collect ID proof, PAN and bank details', 'Get company policies signed', 'Set up company mail and logins', 'Hand over laptop and tools'];
const LEAVING = ['Reassign open tasks and clients', 'Collect laptop and other assets', 'Take over company mail', 'Remove logins and vault access', 'Check unpaid days and extras for the final settlement'];
/** The first steps belong to the department head, the rest to HR. */
const HEAD_STEPS = { joining: 2, leaving: 1 };

export const toEmployment = (e: Prisma.EmploymentGetPayload<{ include: { manager: typeof ref } }>): EmploymentDto => ({
  employeeCode: e.employeeCode, type: e.type, designation: e.designation, manager: e.manager, joinedOn: day(e.joinedOn), endsOn: dayOrNull(e.endsOn), lastDay: dayOrNull(e.lastDay),
});
const toStep = (s: Prisma.ChecklistItemGetPayload<{ include: typeof step }>): ChecklistItemDto => ({
  id: s.id, kind: s.kind, title: s.title, person: s.person, assignee: s.assignee, doneAt: s.doneAt?.toISOString() ?? null, doneBy: s.doneBy,
});
export const openDetails = (personId: string, sealed: string | null): PrivateDetails | null =>
  sealed ? privateDetailsSchema.parse(JSON.parse(unseal(sealed, personId))) : null;

@Injectable()
export class StaffService {
  constructor(private readonly db: Db, private readonly people: PeopleService) {}

  async list(viewer: Viewer): Promise<StaffRowDto[]> {
    demand(isHr(viewer.role));
    const rows = await this.db.person.findMany({
      where: { role: { not: 'client' } }, orderBy: { name: 'asc' },
      include: {
        employment: { include: { manager: ref } }, teams: { include: { team: true } }, salaries: { where: { approvedById: { not: null } }, take: 1 },
        _count: { select: { steps: { where: { doneAt: null } } } },
      },
    });
    return rows.map((p) => ({
      id: p.id, name: p.name, role: p.role, active: p.active, teams: p.teams.map((t) => t.team.name),
      employment: p.employment && toEmployment(p.employment), stepsLeft: p._count.steps, hasSalary: p.salaries.length > 0,
    }));
  }

  async show(viewer: Viewer, id: string): Promise<StaffRecordDto> {
    demand(isHr(viewer.role) || viewer.id === id);
    const p = await this.db.person.findFirst({
      where: { id, role: { not: 'client' } },
      include: {
        employment: { include: { manager: ref } }, documents: { include: { uploader: ref }, orderBy: { createdAt: 'asc' } },
        steps: { include: step, orderBy: { id: 'asc' } }, assets: { orderBy: { givenOn: 'asc' } }, payslips: { orderBy: { month: 'desc' } },
        salaries: { include: { proposedBy: ref, approvedBy: ref }, orderBy: [{ from: 'desc' }, { id: 'desc' }] },
        assignments: { include: { client: ref } },
      },
    });
    if (!p) throw new NotFoundException('Person not found.');
    const openTasks = await this.db.task.count({ where: { deletedAt: null, status: { notIn: ['published', 'done'] }, assignees: { some: { personId: id } } } });
    return {
      person: { id: p.id, name: p.name, role: p.role, active: p.active },
      employment: p.employment && toEmployment(p.employment), details: openDetails(id, p.employment?.details ?? null),
      documents: p.documents.map((d) => ({ id: d.id, name: d.name, size: d.size, by: d.uploader, canRemove: isHr(viewer.role) })),
      checklist: isHr(viewer.role) ? p.steps.map(toStep) : [],
      assets: p.assets.map((a) => ({ id: a.id, name: a.name, givenOn: day(a.givenOn), returnedOn: dayOrNull(a.returnedOn) })),
      salaries: p.salaries.filter((s) => isHr(viewer.role) || s.approvedBy)
        .map(({ id, from, basic, hra, allowance, tds, pf, esi, professionalTax, proposedBy, approvedBy }) => ({ id, from, basic, hra, allowance, tds, pf, esi, professionalTax, proposedBy, approvedBy })),
      payslips: p.payslips.map((s) => ({ id: s.id, month: s.month, net: s.net })),
      openTasks, clients: [...new Set(p.assignments.map((a) => `${a.client.name} (${RESPONSIBILITY_LABELS[a.responsibility]})`))],
    };
  }

  /** Joining and leaving steps this person has to do for others. */
  async stepsFor(viewer: Viewer) {
    const items = await this.db.checklistItem.findMany({ where: { assigneeId: viewer.id, doneAt: null }, include: step, orderBy: { id: 'asc' } });
    return items.map(toStep);
  }

  async addJoiner(viewer: Viewer, input: z.output<typeof joinerSchema>) {
    demand(isHr(viewer.role));
    return this.db.$transaction((tx) => this.join(tx, viewer, input));
  }

  async join(tx: Tx, viewer: Viewer, { name, email, role, teamId, ...employment }: z.output<typeof joinerSchema>): Promise<PersonDto> {
    const person = await this.people.add(tx, viewer, { name, email, role });
    if (teamId) {
      const team = await tx.team.findUnique({ where: { id: teamId } });
      if (!team || team.isFounders) throw new BadRequestException('Choose a team.');
      await tx.teamMember.create({ data: { teamId, personId: person.id } });
    }
    await this.saveEmployment(tx, viewer, person.id, employment);
    return person;
  }

  async setEmployment(viewer: Viewer, personId: string, input: z.output<typeof employmentSchema>) {
    demand(isHr(viewer.role));
    await this.staffMember(personId);
    await this.db.$transaction((tx) => this.saveEmployment(tx, viewer, personId, input));
  }

  private async saveEmployment(tx: Tx, viewer: Viewer, personId: string, { joinedOn, endsOn, ...fields }: z.output<typeof employmentSchema>) {
    if (fields.managerId === personId) throw new BadRequestException('Someone cannot report to themself.');
    if (fields.managerId && !(await tx.person.findFirst({ where: { id: fields.managerId, role: { not: 'client' } } }))) throw new BadRequestException('Choose a reporting head who works here.');
    const taken = await tx.employment.findUnique({ where: { employeeCode: fields.employeeCode } });
    if (taken && taken.personId !== personId) throw new ConflictException('Someone already has this employee ID.');
    const data = { ...fields, joinedOn: new Date(joinedOn), endsOn: dateOrNull(endsOn) };
    const isNew = !(await tx.employment.findUnique({ where: { personId } }));
    await tx.employment.upsert({ where: { personId }, create: { personId, ...data }, update: data });
    if (isNew) await this.addSteps(tx, viewer, personId, 'joining');
    await this.log(tx, viewer, isNew ? 'staff.added' : 'staff.changed', personId);
  }

  async setDetails(viewer: Viewer, personId: string, details: PrivateDetails) {
    demand(isHr(viewer.role));
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.employment.updateMany({ where: { personId }, data: { details: seal(JSON.stringify(details), personId) } });
      if (!count) throw new ConflictException('Save the job details first.');
      await this.log(tx, viewer, 'staff.details_changed', personId);
    });
  }

  async addDocument(viewer: Viewer, personId: string, uploads: Upload[] | undefined) {
    return keepUpload(uploads, async (file) => {
      demand(isHr(viewer.role) || viewer.id === personId);
      await this.staffMember(personId);
      await this.db.staffDocument.create({ data: { ...file, personId, uploaderId: viewer.id } });
      await this.log(this.db, viewer, 'staff.document_added', personId);
    });
  }

  async document(viewer: Viewer, id: string) {
    const file = await this.db.staffDocument.findUnique({ where: { id } });
    if (!file) throw new NotFoundException('File not found.');
    demand(isHr(viewer.role) || file.personId === viewer.id);
    return file;
  }

  async removeDocument(viewer: Viewer, id: string) {
    demand(isHr(viewer.role));
    const { personId } = await this.document(viewer, id);
    await this.db.staffDocument.delete({ where: { id } });
    await this.log(this.db, viewer, 'staff.document_removed', personId);
    await dropUpload(id);
  }

  async addStep(viewer: Viewer, personId: string, input: z.output<typeof checklistItemSchema>) {
    demand(isHr(viewer.role));
    await this.staffMember(personId);
    if (input.assigneeId) await this.staffMember(input.assigneeId);
    const { id } = await this.db.checklistItem.create({ data: { ...input, personId } });
    return { id };
  }

  async setStep(viewer: Viewer, id: string, done: boolean) {
    const item = await this.db.checklistItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Step not found.');
    demand(isHr(viewer.role) || item.assigneeId === viewer.id);
    await this.db.checklistItem.update({ where: { id }, data: { doneAt: done ? new Date() : null, doneById: done ? viewer.id : null } });
  }

  async setLeaving(viewer: Viewer, personId: string, lastDay: string | null) {
    demand(isHr(viewer.role));
    await this.db.$transaction(async (tx) => {
      const employment = await tx.employment.findUnique({ where: { personId } });
      if (!employment) throw new ConflictException('Save the job details first.');
      if (lastDay && lastDay < day(employment.joinedOn)) throw new BadRequestException('The last day cannot be before the joining date.');
      await tx.employment.update({ where: { personId }, data: { lastDay: dateOrNull(lastDay) } });
      if (!lastDay) await tx.checklistItem.deleteMany({ where: { personId, kind: 'leaving', doneAt: null } });
      else if (!employment.lastDay) await this.addSteps(tx, viewer, personId, 'leaving');
      await this.log(tx, viewer, lastDay ? 'staff.leaving' : 'staff.leaving_cancelled', personId);
    });
  }

  async addAsset(viewer: Viewer, personId: string, { name }: z.output<typeof assetSchema>) {
    demand(isHr(viewer.role));
    await this.staffMember(personId);
    const { id } = await this.db.asset.create({ data: { personId, name, givenOn: new Date(agencyToday()) } });
    return { id };
  }

  async returnAsset(viewer: Viewer, id: string, returned: boolean) {
    demand(isHr(viewer.role));
    const { count } = await this.db.asset.updateMany({ where: { id }, data: { returnedOn: returned ? new Date(agencyToday()) : null } });
    if (!count) throw new NotFoundException('Asset not found.');
  }

  async proposeSalary(viewer: Viewer, personId: string, input: z.output<typeof proposeSalarySchema>) {
    demand(isHr(viewer.role));
    const { role } = await this.staffMember(personId);
    demand(viewer.role === 'founder' || role !== 'founder', 'Only a founder can set this salary.');
    return this.db.$transaction(async (tx) => {
      const { id } = await tx.salary.create({ data: { ...input, personId, proposedById: viewer.id, approvedById: canApproveSalary(viewer.role) ? viewer.id : null } });
      await this.log(tx, viewer, canApproveSalary(viewer.role) ? 'salary.approved' : 'salary.proposed', personId);
      return { id };
    });
  }

  async approveSalary(viewer: Viewer, id: string) {
    demand(canApproveSalary(viewer.role), 'Only a founder can approve a salary.');
    await this.db.$transaction(async (tx) => {
      const [salary] = await tx.salary.updateManyAndReturn({ where: { id, approvedById: null }, data: { approvedById: viewer.id } });
      if (!salary) throw new ConflictException('This salary was already approved or removed.');
      await this.log(tx, viewer, 'salary.approved', salary.personId);
    });
  }

  async dropSalary(viewer: Viewer, id: string) {
    demand(isHr(viewer.role));
    const { count } = await this.db.salary.deleteMany({ where: { id, approvedById: null } });
    if (!count) throw new ConflictException('An approved salary cannot be removed. Add a new one instead.');
  }

  async policies(viewer: Viewer): Promise<PolicyDto[]> {
    const [policies, staff] = await Promise.all([
      this.db.policy.findMany({ where: { retiredAt: null }, orderBy: { createdAt: 'desc' }, include: { signatures: { include: { person: ref }, orderBy: { at: 'asc' } } } }),
      isHr(viewer.role) ? this.db.person.findMany({ where: { active: true, employment: { isNot: null } }, orderBy: { name: 'asc' }, ...ref }) : [],
    ]);
    return policies.map((p) => ({
      id: p.id, title: p.title, body: p.body, at: p.createdAt.toISOString(),
      signedAt: p.signatures.find((s) => s.personId === viewer.id)?.at.toISOString() ?? null,
      signedBy: isHr(viewer.role) ? p.signatures.map((s) => ({ person: s.person, at: s.at.toISOString() })) : [],
      waitingFor: staff.filter((person) => !p.signatures.some((s) => s.personId === person.id)),
    }));
  }

  async addPolicy(viewer: Viewer, input: { title: string; body: string }) {
    demand(isHr(viewer.role));
    const { id } = await this.db.policy.create({ data: input });
    await record(this.db, 'policy.added', viewer.id, { name: input.title });
    return { id };
  }

  async retirePolicy(viewer: Viewer, id: string) {
    demand(isHr(viewer.role));
    const [policy] = await this.db.policy.updateManyAndReturn({ where: { id, retiredAt: null }, data: { retiredAt: new Date() } });
    if (!policy) throw new NotFoundException('Policy not found.');
    await record(this.db, 'policy.retired', viewer.id, { name: policy.title });
  }

  async sign(viewer: Viewer, id: string, name: string, ip: string) {
    const [policy, person] = await Promise.all([
      this.db.policy.findFirst({ where: { id, retiredAt: null } }), this.db.person.findUniqueOrThrow({ where: { id: viewer.id } }),
    ]);
    if (!policy) throw new NotFoundException('Policy not found.');
    if (name.toLowerCase() !== person.name.trim().toLowerCase()) throw new BadRequestException(`Type your name as it is here: ${person.name}`);
    await this.db.policySignature.createMany({ data: { policyId: id, personId: viewer.id, name, ip }, skipDuplicates: true });
    await record(this.db, 'policy.signed', viewer.id, { name: policy.title });
    return {};
  }

  private async addSteps(tx: Tx, viewer: Viewer, personId: string, kind: 'joining' | 'leaving') {
    const { managerId } = await tx.employment.findUniqueOrThrow({ where: { personId } });
    const titles = kind === 'joining' ? JOINING : LEAVING;
    await tx.checklistItem.createMany({ data: titles.map((title, i) => ({ personId, kind, title, assigneeId: i < HEAD_STEPS[kind] && managerId ? managerId : viewer.id })) });
  }

  private async staffMember(id: string) {
    const person = await this.db.person.findFirst({ where: { id, role: { not: 'client' } } });
    if (!person) throw new NotFoundException('Person not found.');
    return person;
  }

  private async log(tx: Tx, viewer: Viewer, type: string, personId: string) {
    const { name } = await tx.person.findUniqueOrThrow({ where: { id: personId } });
    await record(tx, type, viewer.id, { name });
  }
}
