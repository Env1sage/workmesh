import { z } from 'zod';
import type { ClientInvoiceDto } from './invoices.js';
import type { Platform } from './posts.js';
import type { Status } from './workflow.js';

export const AGENCY_NAME = 'Cranberry Design Studio';

export type PortalStatus = 'planned' | 'in_progress' | 'waiting' | 'approved' | 'scheduled' | 'published';
export const PORTAL_STATUS_LABELS: Record<PortalStatus, string> = {
  planned: 'Planned', in_progress: 'In progress', waiting: 'Waiting for you', approved: 'Approved', scheduled: 'Scheduled', published: 'Published',
};

const PORTAL_STATUSES: Record<Status, PortalStatus> = {
  todo: 'planned', in_progress: 'in_progress', senior_review: 'in_progress', account_review: 'in_progress', client_review: 'waiting',
  ready: 'approved', scheduled: 'scheduled', published: 'published', done: 'published',
};
export const portalStatus = (status: Status) => PORTAL_STATUSES[status];

/** The client has approved these, so their latest design is final. */
export const FINAL_STATUSES: Status[] = ['ready', 'scheduled', 'published'];

export const createContactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(254).transform((v) => v.toLowerCase()),
});
export const decisionSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(5000).default(''),
  version: z.number().int().min(0),
});

export interface ContactDto { id: string; name: string; email: string | null }
export interface PortalPostDto {
  id: string; title: string; status: PortalStatus; platform: Platform | null; publishDate: string | null;
  brief: string; caption: string; version: number;
  design: { version: number; files: { id: string }[] } | null;
  feedback: { id: string; at: string; author: string; body: string }[];
}
/** Final files for one month. They open once that month is paid. */
export interface PortalFinalsDto { month: string; unlocked: boolean; posts: { id: string; title: string; files: { id: string }[]; sources: { id: string; name: string; size: number }[] }[] }
export interface PortalDto {
  client: { name: string }; person: { id: string; name: string };
  /** The client is leaving and still owes money, so nothing else is shown. */
  onlyDues: boolean;
  posts: PortalPostDto[]; invoices: ClientInvoiceDto[]; finals: PortalFinalsDto[];
}
