import { z } from 'zod';
import { DELIVERABLE_KINDS, PLATFORMS, type DeliverableKind, type Platform } from './posts.js';
import type { ContactDto } from './portal.js';
import { RESPONSIBILITIES, ROLES, type Responsibility, type Role } from './roles.js';
import { STATUSES, WORKFLOWS, type Status, type Workflow } from './workflow.js';

export const PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];

const name = z.string().trim().min(1).max(120);
const email = z.email().max(254).transform((v) => v.toLowerCase());
const day = z.iso.date();
const id = z.uuid();

export const requestLinkSchema = z.object({ email });
export const createSessionSchema = z.object({ token: z.string().min(20).max(200) });

export const createPersonSchema = z.object({ name, email: email.nullable().default(null), role: z.enum(ROLES) });
export const updatePersonSchema = z.object({
  name: name.optional(),
  email: email.nullable().optional(),
  role: z.enum(ROLES).optional(),
  active: z.boolean().optional(),
});

export const createTeamSchema = z.object({ name });
export const teamMemberSchema = z.object({ isHead: z.boolean().default(false) });

export const createClientSchema = z.object({
  name,
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,7}$/, 'Use 2–8 letters or digits'),
  scope: z.string().trim().max(500).default(''),
});
const driveLink = z.url({ protocol: /^https$/, hostname: /^drive\.google\.com$/, error: 'Use a link that starts with https://drive.google.com/' }).max(2000);
export const updateClientSchema = z.object({
  name: name.optional(), scope: z.string().trim().max(500).optional(), driveUrl: driveLink.nullable().optional(),
  /** Not past the 28th, so that every month has it. */
  billingDay: z.number().int().min(1).max(28).nullable().optional(),
  creditDays: z.number().int().min(0).max(180).nullable().optional(),
});
export const setAssignmentSchema = z.object({
  personIds: z.array(id).max(30),
  note: z.string().trim().max(200).default(''),
});
export const responsibilitySchema = z.enum(RESPONSIBILITIES);
export const createMonthSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
export const createListSchema = z.object({ name, workflow: z.enum(WORKFLOWS) });

export const setDeliverablesSchema = z.object({
  deliverables: z
    .array(z.object({
      name,
      kind: z.enum(DELIVERABLE_KINDS),
      platform: z.enum(PLATFORMS).nullable().default(null),
      quantity: z.number().int().min(1).max(60),
    }))
    .max(20),
});

const postFields = {
  platform: z.enum(PLATFORMS).nullable(),
  caption: z.string().max(5000),
  publishDate: day.nullable(),
  designUrl: z.url({ protocol: /^https$/, error: 'Use a full https:// link' }).max(2000).nullable(),
};

export const createTaskSchema = z.object({
  platform: postFields.platform.default(null),
  caption: postFields.caption.default(''),
  publishDate: postFields.publishDate.default(null),
  designUrl: postFields.designUrl.default(null),
  listId: id,
  parentId: id.nullable().default(null),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(20_000).default(''),
  priority: z.enum(PRIORITIES).default('normal'),
  startDate: day.nullable().default(null),
  dueDate: day.nullable().default(null),
  assigneeIds: z.array(id).max(20).default([]),
  reviewerId: id.nullable().default(null),
});
export const updateTaskSchema = z.object({
  platform: postFields.platform.optional(),
  caption: postFields.caption.optional(),
  publishDate: postFields.publishDate.optional(),
  designUrl: postFields.designUrl.optional(),
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().max(20_000).optional(),
  priority: z.enum(PRIORITIES).optional(),
  startDate: day.nullable().optional(),
  dueDate: day.nullable().optional(),
  assigneeIds: z.array(id).max(20).optional(),
  reviewerId: id.nullable().optional(),
});
export const moveTaskSchema = z.object({
  status: z.enum(STATUSES),
  note: z.string().trim().max(5000).default(''),
  version: z.number().int().min(0).optional(),
});
const fraction = z.number().min(0).max(1);
export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  pin: z.object({ fileId: id, x: fraction, y: fraction }).nullable().default(null),
});
export const createMessageSchema = z.object({ body: z.string().trim().min(1).max(5000) });
export const MAX_REFERENCE_FILES = 10;
export const MAX_REFERENCE_MB = 50;
/** Photoshop and Illustrator files, sent one at a time. */
export const MAX_SOURCE_MB = 200;
export const MAX_CONTRACT_MB = 25;
export const startExitSchema = z.object({ note: z.string().trim().max(1000).default('') });
export const closeExitSchema = z.object({ loginsHandedOver: z.literal(true), accessRemoved: z.literal(true) });
export const HISTORY_KINDS = ['tasks', 'approvals', 'payments'] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];
export const historyQuerySchema = z.object({ kind: z.enum(HISTORY_KINDS).or(z.literal('')).default(''), before: z.iso.datetime().optional() });
export const updateCommentSchema = z.object({ resolved: z.boolean() });
export const taskQuerySchema = z.object({
  listId: id.optional(),
  clientId: id.optional(),
  mine: z.literal('1').optional(),
  publishFrom: day.optional(),
  publishTo: day.optional(),
});

export interface PersonDto { id: string; name: string; email: string | null; role: Role; active: boolean }
export interface PersonRef { id: string; name: string }
export interface MeDto {
  person: PersonDto;
  can: { managePeople: boolean; manageTeams: boolean; addClient: boolean; seeDirectory: boolean; seeActivity: boolean; seeInvoices: boolean; seeReports: boolean; manageMail: boolean };
  hasMail: boolean; unreadMail: number; mustChangePassword: boolean; hasPassword: boolean;
}
export interface TeamDto {
  id: string; name: string; isFounders: boolean;
  members: (PersonRef & { role: Role; isHead: boolean; active: boolean })[];
}
export interface ListDto { id: string; name: string; workflow: Workflow; openTasks: number }
export interface FolderDto { id: string; planned: boolean; name: string; month: string; lists: ListDto[] }
export type ExitState = 'leaving' | 'left';
export interface ClientExitDto {
  startedOn: string; closedOn: string | null; note: string; unpaid: number; amountDue: number; openTasks: number; notInvoiced: string[]; canClose: boolean;
}
export interface ContractDto { id: string; name: string; size: number; at: string; by: PersonRef }
export interface ClientHistoryDto { events: ActivityDto[]; more: boolean }
export interface ClientDto {
  id: string; name: string; code: string; scope: string; exitState: ExitState | null; folders: FolderDto[];
  can: { manage: boolean; createTask: boolean; discuss: boolean };
}
export interface AssignmentDto { responsibility: Responsibility; note: string; people: PersonRef[] }
export interface DeliverableDto { name: string; kind: DeliverableKind; platform: Platform | null; quantity: number }
export interface ClientDetailDto extends ClientDto { assignments: AssignmentDto[]; deliverables: DeliverableDto[]; contacts: ContactDto[]; driveUrl: string | null;
  seesMoney: boolean; billingDay: number | null; creditDays: number | null; contracts: ContractDto[]; exit: ClientExitDto | null;
}
export interface TaskDto {
  id: string; ref: string; title: string; status: Status; workflow: Workflow; priority: Priority;
  startDate: string | null; dueDate: string | null; parentId: string | null;
  list: { id: string; name: string }; client: { id: string; name: string };
  assignees: PersonRef[]; reviewer: PersonRef | null; subtaskCount: number; commentCount: number;
  platform: Platform | null; caption: string; publishDate: string | null; designUrl: string | null;
  designVersion: number; openPins: number; statusSince: string; changesRequested: boolean;
  moves: Status[]; canEdit: boolean; canWriteCaption: boolean; canChangeDesign: boolean;
}
export interface TaskEventDto { id: string; at: string; actor: PersonRef | null; type: string; detail: Record<string, unknown> }
export interface PinDto { fileId: string; x: number; y: number; resolved: boolean; canResolve: boolean }
export interface CommentDto { id: string; at: string; author: PersonRef; body: string; pin: PinDto | null }
export interface DesignDto { version: number; at: string; by: PersonRef; files: { id: string }[] }
export interface ReferenceDto { id: string; name: string; size: number; at: string; by: PersonRef; canOpen: boolean; canRemove: boolean }
export interface MessageDto { id: string; at: string; author: PersonRef; body: string }
export interface DiscussionDto { messages: MessageDto[]; people: PersonRef[] }
export interface TaskDetailDto extends TaskDto {
  description: string; createdBy: PersonRef | null; subtasks: TaskDto[]; comments: CommentDto[]; events: TaskEventDto[];
  assignable: PersonRef[]; seniors: PersonRef[]; mentionable: PersonRef[]; designs: DesignDto[]; references: ReferenceDto[]; sources: ReferenceDto[]; canAddReferences: boolean;
}
export interface ActivityDto { id: string; at: string; actor: PersonRef | null; type: string; detail: Record<string, unknown> }
export interface SignInDto {
  id: string; at: string; person: PersonRef | null; address: string | null; method: string; ok: boolean; ip: string; place: string | null; userAgent: string; newDevice: boolean;
}

export interface DashboardSection { total: number; tasks: TaskDto[] }
export interface DashboardDto {
  scope: 'agency' | 'team' | 'clients' | 'mine';
  changes: DashboardSection; late: DashboardSection; today: DashboardSection; upcoming: DashboardSection;
  reviews: DashboardSection; unassigned: DashboardSection;
  clients: { id: string; code: string; name: string; open: number; late: number; inReview: number; posted: number; planned: number }[];
  invoices: { unpaid: number; overdue: number; amount: number } | null;
  workload: { person: PersonRef; open: number; late: number; dueThisWeek: number }[];
}
