import type { Responsibility, Role } from './roles.js';

export interface Viewer {
  id: string;
  role: Role;
}

/** How a viewer is connected to one client. headReach: they head a team with someone on this client. */
export interface ClientLink {
  responsibilities: Responsibility[];
  headReach: boolean;
}

export interface TaskFacts {
  creatorId: string | null;
  assigneeIds: string[];
}

const PLANNING: Responsibility[] = ['strategy', 'content', 'briefing'];
const PRIVILEGED: Role[] = ['founder', 'head', 'hr', 'it_admin'];

export const canUseStaffPortal = (role: Role) => role !== 'client';
export const seesOnlyAssignedTasks = (role: Role) => role === 'intern' || role === 'freelancer';
export const canSeeDirectory = (role: Role) => role !== 'client' && role !== 'freelancer';
export const canManagePeople = (role: Role) => role === 'founder' || role === 'hr' || role === 'it_admin';
export const canManageTeams = (role: Role) => role === 'founder' || role === 'hr';
export const canSeeActivity = (role: Role) => role === 'founder' || role === 'it_admin';

/** Client logins are added on the client's page, tied to that client, and never become staff. */
export const canSetRole = (viewer: Role, from: Role | null, to: Role) =>
  from !== 'client' && to !== 'client' &&
  (viewer === 'founder' ||
    (canManagePeople(viewer) && !PRIVILEGED.includes(to) && (from === null || !PRIVILEGED.includes(from))));

export const canAddClient = (viewer: Viewer, inServicingTeam: boolean) =>
  viewer.role === 'founder' || (inServicingTeam && (viewer.role === 'head' || viewer.role === 'employee'));

export function canSeeClient(viewer: Viewer, link: ClientLink) {
  if (viewer.role === 'founder') return true;
  if (viewer.role === 'client') return false;
  return link.responsibilities.length > 0 || (viewer.role === 'head' && link.headReach);
}

export const canManageClient = (viewer: Viewer, link: ClientLink) =>
  canSeeClient(viewer, link) &&
  !seesOnlyAssignedTasks(viewer.role) &&
  (viewer.role === 'founder' || viewer.role === 'head' || link.responsibilities.includes('servicing'));

export const canApprove = (viewer: Viewer, link: ClientLink) =>
  viewer.role === 'founder' ||
  (canSeeClient(viewer, link) && !seesOnlyAssignedTasks(viewer.role) && link.responsibilities.includes('servicing'));

export const canCreateTask = (viewer: Viewer, link: ClientLink) =>
  canSeeClient(viewer, link) && !seesOnlyAssignedTasks(viewer.role);

export const canSeeTask = (viewer: Viewer, link: ClientLink, task: TaskFacts) =>
  canSeeClient(viewer, link) && (!seesOnlyAssignedTasks(viewer.role) || task.assigneeIds.includes(viewer.id));

/** Client discussions can cover any of the client's work, so people limited to their own tasks stay out. */
export const canDiscuss = canCreateTask;
export const canSeeReports = (role: Role) => role === 'founder' || role === 'head';

export const canEditTask = (viewer: Viewer, link: ClientLink, task: TaskFacts) =>
  canCreateTask(viewer, link) &&
  (canManageClient(viewer, link) ||
    link.responsibilities.some((r) => PLANNING.includes(r)) ||
    task.creatorId === viewer.id);

export const canWriteCaption = (viewer: Viewer, link: ClientLink, task: TaskFacts) =>
  canEditTask(viewer, link, task) || (canSeeTask(viewer, link, task) && link.responsibilities.includes('captions'));

export const canAttachDesign = (viewer: Viewer, link: ClientLink, task: TaskFacts) =>
  canEditTask(viewer, link, task) || (canSeeTask(viewer, link, task) && task.assigneeIds.includes(viewer.id));

/** Interns and freelancers work on files they are given. They do not take the agency's originals away. */
export const canOpenFile = (viewer: Viewer, file: { isSource: boolean; uploaderId: string }) =>
  !file.isSource || file.uploaderId === viewer.id || !seesOnlyAssignedTasks(viewer.role);
