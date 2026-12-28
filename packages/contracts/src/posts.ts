import type { Status } from './workflow.js';

export const PLATFORMS = ['instagram', 'linkedin', 'facebook', 'x', 'youtube', 'website', 'email'] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABELS: Record<Platform, string> = {
  instagram: 'Instagram', linkedin: 'LinkedIn', facebook: 'Facebook', x: 'X', youtube: 'YouTube', website: 'Website', email: 'Email',
};

export const DELIVERABLE_KINDS = ['post', 'video', 'written'] as const;
export type DeliverableKind = (typeof DELIVERABLE_KINDS)[number];
export const DELIVERABLE_KIND_LABELS: Record<DeliverableKind, string> = {
  post: 'Design', video: 'Video', written: 'Writing',
};

/** Each post must be approved at least this many days before it goes out. */
export const APPROVAL_LEAD_DAYS = 3;

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const addMonths = (month: string, months: number) => {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 7);
};

const UNAPPROVED: Status[] = ['todo', 'in_progress', 'senior_review', 'account_review', 'client_review'];
export const isApprovalLate = (status: Status, publishDate: string, today: string) =>
  UNAPPROVED.includes(status) && today > addDays(publishDate, -APPROVAL_LEAD_DAYS);
