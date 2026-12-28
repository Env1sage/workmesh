import { z } from 'zod';
import type { PersonRef } from './api.js';
import type { Viewer } from './access.js';
import { salarySchema, payRatesSchema, type Pay, type PayRates, type Salary } from './payroll.js';
import { ROLES, type Role } from './roles.js';

const id = z.uuid();
const day = z.iso.date();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const text = (max: number) => z.string().trim().max(max).default('');
const need = (max: number) => z.string().trim().min(1).max(max);

/** Only HR and founders see personal details and salaries. */
export const isHr = (role: Role) => role === 'founder' || role === 'hr';
/** HR may prepare a salary. A founder approves it. */
export const canApproveSalary = (role: Role) => role === 'founder';
export const canDecideLeave = (viewer: Viewer, personId: string, headsTheirTeam: boolean) =>
  viewer.id !== personId && (isHr(viewer.role) || headsTheirTeam);

export const EMPLOYMENT_TYPES = ['full_time', 'intern', 'freelancer'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = { full_time: 'Full-time', intern: 'Intern', freelancer: 'Freelancer' };

const employment = z.object({
  employeeCode: need(20), type: z.enum(EMPLOYMENT_TYPES), designation: text(120), managerId: id.nullable().default(null),
  joinedOn: day, endsOn: day.nullable().default(null),
});
const endsAfterJoining = (v: { joinedOn: string; endsOn: string | null; type: EmploymentType }, context: z.RefinementCtx) => {
  if (v.endsOn && v.endsOn < v.joinedOn) context.addIssue({ code: 'custom', path: ['endsOn'], message: 'The end date cannot be before the joining date' });
  if (v.type === 'intern' && !v.endsOn) context.addIssue({ code: 'custom', path: ['endsOn'], message: 'An internship needs an end date' });
};
export const employmentSchema = employment.superRefine(endsAfterJoining);
const joiner = z.object({
  name: need(120), email: z.email().max(254).transform((v) => v.toLowerCase()).nullable().default(null), role: z.enum(ROLES), teamId: id.nullable().default(null),
});
export const joinerSchema = employment.extend(joiner.shape).superRefine(endsAfterJoining);

export const privateDetailsSchema = z.object({
  phone: text(40), personalEmail: text(254), address: text(500), emergencyContact: text(200),
  bankName: text(120), accountNumber: z.string().trim().regex(/^\d{6,20}$/, 'Use 6 to 20 digits').or(z.literal('')).default(''),
  ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Use 11 characters, like HDFC0001234').or(z.literal('')).default(''),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Use 10 characters, like ABCDE1234F').or(z.literal('')).default(''),
  uan: text(20), esiNumber: text(20),
});
export type PrivateDetails = z.output<typeof privateDetailsSchema>;

export const checklistItemSchema = z.object({ kind: z.enum(['joining', 'leaving']), title: need(200), assigneeId: id.nullable().default(null) });
export const doneSchema = z.object({ done: z.boolean() });
export const leavingSchema = z.object({ lastDay: day });
export const assetSchema = z.object({ name: need(200) });
export const proposeSalarySchema = salarySchema.extend({ from: month });
export const policySchema = z.object({ title: need(200), body: need(50_000) });
export const signPolicySchema = z.object({ name: need(120) });
export const MAX_STAFF_DOCUMENT_MB = 15;

export const ATTENDANCE = ['present', 'wfh', 'half_day', 'absent'] as const;
export type Attendance = (typeof ATTENDANCE)[number];
export type DayMark = Attendance | 'leave' | 'half_leave' | 'unpaid_leave' | 'holiday' | 'off' | 'outside' | null;
export const DAY_MARK_LABELS: Record<Exclude<DayMark, null>, string> = {
  present: 'Present', wfh: 'Work from home', half_day: 'Half day', absent: 'Absent', leave: 'On leave', half_leave: 'Half-day leave',
  unpaid_leave: 'Unpaid leave', holiday: 'Holiday', off: 'Day off', outside: 'Not employed',
};
export const markSchema = z.object({ personId: id, day, status: z.enum(ATTENDANCE).nullable() });
export const monthQuerySchema = z.object({ month });

export const UNPAID_LEAVE = 'Unpaid';
export const leaveRequestSchema = z.object({ type: need(40), from: day, to: day, halfDay: z.boolean().default(false), reason: text(500) })
  .refine((v) => v.to >= v.from, { path: ['to'], error: 'The last day cannot be before the first' })
  .refine((v) => v.from.slice(0, 4) === v.to.slice(0, 4), { path: ['to'], error: 'Ask separately for each calendar year' })
  .refine((v) => !v.halfDay || v.from === v.to, { path: ['halfDay'], error: 'A half day covers one date' });
export const decideLeaveSchema = z.object({ approve: z.boolean(), note: text(500) });
export const holidaySchema = z.object({ day, name: need(120) });
export type LeaveStatus = 'pending' | 'approved' | 'refused' | 'cancelled';
export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = { pending: 'Waiting', approved: 'Approved', refused: 'Refused', cancelled: 'Cancelled' };

export const hrSettingsSchema = z.object({
  daysOff: z.array(z.number().int().min(0).max(6)).max(6),
  leaveTypes: z.array(z.object({ name: need(40), days: z.number().min(0).max(365) })).max(10)
    .refine((v) => new Set(v.map((t) => t.name.toLowerCase())).size === v.length && !v.some((t) => t.name.toLowerCase() === UNPAID_LEAVE.toLowerCase()), 'Give each leave type its own name'),
  rates: payRatesSchema.nullable(),
});
export type HrSettings = z.output<typeof hrSettingsSchema>;

export const adjustmentSchema = z.object({ personId: id, amount: z.number().int().min(-1_000_000_000).max(1_000_000_000).refine((v) => v !== 0), note: need(200) });
export const PAY_FILES = ['bank', 'statutory', 'register'] as const;
export type PayFile = (typeof PAY_FILES)[number];
export const PAY_FILE_LABELS: Record<PayFile, string> = { bank: 'Bank transfer sheet', statutory: 'PF, ESI and tax report', register: 'Full payroll' };
export const payFileSchema = z.object({ kind: z.enum(PAY_FILES), format: z.enum(['csv', 'xlsx']) });

export const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABELS: Record<Stage, string> = { applied: 'Applied', screening: 'Screening', interview: 'Interview', offer: 'Offer', hired: 'Hired', rejected: 'Rejected' };
export const jobSchema = z.object({ title: need(120), role: z.enum(ROLES).exclude(['client']), teamId: id.nullable().default(null), description: text(5000) });
export const updateJobSchema = z.object({ open: z.boolean() });
export const candidateSchema = z.object({ name: need(120), email: z.email().max(254).or(z.literal('')).default(''), phone: text(40), note: text(2000) });
export const moveCandidateSchema = z.object({ stage: z.enum(STAGES).exclude(['hired']) });
export const feedbackSchema = z.object({ rating: z.number().int().min(1).max(5), body: need(5000) });

export const cycleSchema = z.object({ name: need(120), dueOn: day });
export const selfReviewSchema = z.object({ goals: need(5000), selfReview: need(5000) });
export const headReviewSchema = z.object({ review: need(5000), rating: z.number().int().min(1).max(5) });

export interface EmploymentDto {
  employeeCode: string; type: EmploymentType; designation: string; manager: PersonRef | null; joinedOn: string; endsOn: string | null; lastDay: string | null;
}
export interface StaffRowDto { id: string; name: string; role: Role; active: boolean; teams: string[]; employment: EmploymentDto | null; stepsLeft: number; hasSalary: boolean }
export interface ChecklistItemDto { id: string; kind: 'joining' | 'leaving'; title: string; person: PersonRef; assignee: PersonRef | null; doneAt: string | null; doneBy: PersonRef | null }
export interface StaffDocumentDto { id: string; name: string; size: number; by: PersonRef; canRemove: boolean }
export interface AssetDto { id: string; name: string; givenOn: string; returnedOn: string | null }
export interface SalaryDto extends Salary { id: string; from: string; proposedBy: PersonRef | null; approvedBy: PersonRef | null }
export interface PolicyDto { id: string; title: string; body: string; at: string; signedAt: string | null; signedBy: { person: PersonRef; at: string }[]; waitingFor: PersonRef[] }
export interface PayslipRefDto { id: string; month: string; net: number }
export interface StaffRecordDto {
  person: PersonRef & { role: Role; active: boolean }; employment: EmploymentDto | null; details: PrivateDetails | null;
  documents: StaffDocumentDto[]; checklist: ChecklistItemDto[]; assets: AssetDto[]; salaries: SalaryDto[]; payslips: PayslipRefDto[];
  openTasks: number; clients: string[];
}
export interface LeaveDto {
  id: string; person: PersonRef; type: string; from: string; to: string; days: number; halfDay: boolean; reason: string; status: LeaveStatus;
  note: string; decidedBy: PersonRef | null; canDecide: boolean; canCancel: boolean;
}
export interface LeaveBalanceDto { type: string; total: number; used: number; waiting: number }
export interface MyHrDto {
  record: StaffRecordDto; today: DayMark; canMark: boolean; balances: LeaveBalanceDto[]; leaves: LeaveDto[]; steps: ChecklistItemDto[]; policies: PolicyDto[]; appraisals: AppraisalDto[];
}
export interface AttendanceSheetDto {
  month: string; rows: { person: PersonRef; days: DayMark[]; unmarked: number; unpaidDays: number }[]; locked: boolean; holidays: { day: string; name: string }[];
}
export interface PayRowDto { person: PersonRef; pay: Pay; unmarked: number; adjustments: { id: string; amount: number; note: string }[]; hasBank: boolean; leavingOn: string | null; payslipId: string | null }
export interface PayrollDto {
  month: string; final: { at: string; by: PersonRef | null } | null; rows: PayRowDto[]; withoutSalary: PersonRef[]; problems: string[]; canFinish: boolean; canReopen: boolean;
}
export interface FeedbackDto { id: string; at: string; by: PersonRef; rating: number; body: string }
export interface CandidateDto { id: string; name: string; email: string; phone: string; note: string; stage: Stage; cv: { name: string; size: number } | null; at: string; feedback: FeedbackDto[] }
export interface JobDto { id: string; title: string; role: Role; team: { id: string; name: string } | null; description: string; open: boolean; candidates: CandidateDto[] }
export interface AppraisalDto {
  id: string; cycle: { id: string; name: string; dueOn: string }; person: PersonRef; reviewer: PersonRef | null; goals: string; selfReview: string; selfAt: string | null;
  review: string; rating: number | null; reviewedAt: string | null; canWriteSelf: boolean; canReview: boolean;
}
export type { Pay, PayRates, Salary };
