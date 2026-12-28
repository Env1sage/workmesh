import { canApprove, canAttachDesign, canEditTask, canSeeTask, canWriteCaption, type ClientLink, type TaskFacts, type Viewer } from './access.js';

export const STATUSES = [
  'todo', 'in_progress', 'senior_review', 'account_review', 'client_review', 'ready', 'scheduled', 'published', 'done',
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  senior_review: 'Senior review',
  account_review: 'AM approval',
  client_review: 'Client approval',
  ready: 'Ready to publish',
  scheduled: 'Scheduled',
  published: 'Published',
  done: 'Done',
};

export const WORKFLOWS = ['publishing', 'simple'] as const;
export type Workflow = (typeof WORKFLOWS)[number];

export const WORKFLOW_STATUSES: Record<Workflow, Status[]> = {
  publishing: ['todo', 'in_progress', 'senior_review', 'account_review', 'client_review', 'ready', 'scheduled', 'published'],
  simple: ['todo', 'in_progress', 'senior_review', 'account_review', 'client_review', 'done'],
};

export const isClosed = (status: Status) => status === 'published' || status === 'done';
export const REVIEW_STATUSES: Status[] = ['senior_review', 'account_review', 'client_review'];
export const isReview = (status: Status) => REVIEW_STATUSES.includes(status);

interface Dated { status: Status; dueDate: string | null; publishDate: string | null }

/** The due date is for getting the design approved. After that, the posting date is what counts. */
export function deadline({ status, dueDate, publishDate }: Dated) {
  if (isClosed(status)) return null;
  return status === 'ready' || status === 'scheduled' ? publishDate : dueDate;
}

export function isLate(task: Dated, today: string) {
  const day = deadline(task);
  return day !== null && day < today;
}

export interface WorkflowTask extends TaskFacts {
  workflow: Workflow;
  status: Status;
  clientHasReviewed: boolean;
  /** The senior who checks this work before the account manager sees it. */
  reviewerId: string | null;
}

type Actor = 'worker' | 'editor' | 'senior' | 'approver';
interface Step {
  to: Status;
  by: Actor;
  afterClientReview?: boolean;
  withSenior?: boolean;
}

const START: Partial<Record<Status, Step[]>> = {
  todo: [{ to: 'in_progress', by: 'worker' }],
  in_progress: [
    { to: 'senior_review', by: 'worker', withSenior: true },
    { to: 'account_review', by: 'worker', withSenior: false },
    { to: 'todo', by: 'worker' },
  ],
  senior_review: [{ to: 'account_review', by: 'senior' }, { to: 'in_progress', by: 'senior' }],
};

const STEPS: Record<Workflow, Partial<Record<Status, Step[]>>> = {
  publishing: {
    ...START,
    account_review: [
      { to: 'client_review', by: 'approver' },
      { to: 'ready', by: 'approver', afterClientReview: true },
      { to: 'in_progress', by: 'approver' },
    ],
    client_review: [{ to: 'ready', by: 'approver' }, { to: 'in_progress', by: 'approver' }],
    ready: [{ to: 'scheduled', by: 'editor' }, { to: 'in_progress', by: 'approver' }],
    scheduled: [{ to: 'published', by: 'editor' }, { to: 'ready', by: 'editor' }],
    published: [{ to: 'scheduled', by: 'approver' }],
  },
  simple: {
    ...START,
    account_review: [
      { to: 'done', by: 'approver' },
      { to: 'client_review', by: 'approver' },
      { to: 'in_progress', by: 'approver' },
    ],
    client_review: [{ to: 'done', by: 'approver' }, { to: 'in_progress', by: 'approver' }],
    done: [{ to: 'in_progress', by: 'approver' }],
  },
};

export function allowedMoves(viewer: Viewer, link: ClientLink, task: WorkflowTask): Status[] {
  if (!canSeeTask(viewer, link, task)) return [];
  const approver = canApprove(viewer, link);
  const editor = approver || canEditTask(viewer, link, task);
  const worker = editor || task.assigneeIds.includes(viewer.id);
  const may: Record<Actor, boolean> = { approver, editor, worker, senior: approver || task.reviewerId === viewer.id };
  return (STEPS[task.workflow][task.status] ?? [])
    .filter((step) => may[step.by] && (!step.afterClientReview || task.clientHasReviewed))
    .filter((step) => step.withSenior === undefined || step.withSenior === (task.reviewerId !== null))
    .map((step) => step.to);
}

export const isChangeRequest = (from: Status, to: Status) =>
  to === 'in_progress' && isReview(from);

/** A design cannot change while someone is reviewing it, or after it was approved. */
export const DESIGN_OPEN_STATUSES: Status[] = ['todo', 'in_progress'];
export const MAX_DESIGN_FILES = 10;
export const MAX_DESIGN_MB = 20;

export const canChangeDesign = (viewer: Viewer, link: ClientLink, task: WorkflowTask) =>
  task.workflow === 'publishing' && DESIGN_OPEN_STATUSES.includes(task.status) && canAttachDesign(viewer, link, task);

/** The client approves the caption with the design, so it cannot change once they have it. */
export const CAPTION_OPEN_STATUSES: Status[] = ['todo', 'in_progress', 'senior_review', 'account_review'];
export const canChangeCaption = (viewer: Viewer, link: ClientLink, task: WorkflowTask) =>
  CAPTION_OPEN_STATUSES.includes(task.status) && canWriteCaption(viewer, link, task);
