import { describe, expect, it } from 'vitest';
import {
  allowedMoves, canApprove, canCreateTask, canEditTask, canManageClient, canSeeClient, canSeeTask, canSetRole,
  type ClientLink, type Role, type Viewer, type WorkflowTask,
} from './index.js';

const as = (role: Role, id = 'me'): Viewer => ({ id, role });
const link = (...responsibilities: ClientLink['responsibilities']): ClientLink => ({ responsibilities, headReach: false });
const task = (over: Partial<WorkflowTask> = {}): WorkflowTask => ({
  workflow: 'publishing', status: 'todo', creatorId: 'someone', assigneeIds: ['me'], clientHasReviewed: false, reviewerId: null, ...over,
});

describe('client access', () => {
  it('founder_sees_a_client_without_being_assigned', () => expect(canSeeClient(as('founder'), link())).toBe(true));
  it('designer_cannot_see_an_unassigned_client', () => expect(canSeeClient(as('employee'), link())).toBe(false));
  it('designer_sees_an_assigned_client', () => expect(canSeeClient(as('employee'), link('design'))).toBe(true));
  it('head_sees_clients_their_team_works_on', () =>
    expect(canSeeClient(as('head'), { responsibilities: [], headReach: true })).toBe(true));
  it('client_login_never_enters_the_staff_portal', () => expect(canSeeClient(as('client'), link('design'))).toBe(false));
  it('hr_sees_no_client_work', () => expect(canSeeClient(as('hr'), link())).toBe(false));
  it('account_manager_manages_the_client', () => expect(canManageClient(as('employee'), link('servicing'))).toBe(true));
  it('designer_does_not_manage_the_client', () => expect(canManageClient(as('employee'), link('design'))).toBe(false));
});

describe('task access', () => {
  it('intern_sees_an_assigned_task', () => expect(canSeeTask(as('intern'), link('design'), task())).toBe(true));
  it('intern_cannot_see_a_teammates_task', () =>
    expect(canSeeTask(as('intern'), link('design'), task({ assigneeIds: ['other'] }))).toBe(false));
  it('intern_cannot_create_tasks', () => expect(canCreateTask(as('intern'), link('design'))).toBe(false));
  it('briefing_owner_edits_any_task', () => expect(canEditTask(as('employee'), link('briefing'), task())).toBe(true));
  it('designer_cannot_edit_someone_elses_brief', () =>
    expect(canEditTask(as('employee'), link('design'), task())).toBe(false));
  it('intern_never_approves_even_as_account_manager', () =>
    expect(canApprove(as('intern'), link('servicing'))).toBe(false));
});

describe('task flow', () => {
  const am = link('servicing');
  it('designer_submits_work_to_the_account_manager', () =>
    expect(allowedMoves(as('employee'), link('design'), task({ status: 'in_progress' }))).toContain('account_review'));
  it('designer_cannot_approve_their_own_work', () =>
    expect(allowedMoves(as('employee'), link('design'), task({ status: 'account_review' }))).toEqual([]));
  it('first_approval_must_go_to_the_client', () =>
    expect(allowedMoves(as('employee'), am, task({ status: 'account_review' }))).toEqual(['client_review', 'in_progress']));
  it('rework_after_client_feedback_can_be_marked_ready_by_the_account_manager', () =>
    expect(allowedMoves(as('employee'), am, task({ status: 'account_review', clientHasReviewed: true }))).toContain('ready'));
  it('client_changes_return_to_in_progress', () =>
    expect(allowedMoves(as('employee'), am, task({ status: 'client_review' }))).toEqual(['ready', 'in_progress']));
  it('todo_cannot_jump_to_published', () =>
    expect(allowedMoves(as('founder'), link(), task())).toEqual(['in_progress']));
  it('simple_work_finishes_after_account_manager_approval', () =>
    expect(allowedMoves(as('employee'), am, task({ workflow: 'simple', status: 'account_review' }))).toContain('done'));
});

describe('role changes', () => {
  it('founder_can_make_a_founder', () => expect(canSetRole('founder', null, 'founder')).toBe(true));
  it('hr_can_add_an_intern', () => expect(canSetRole('hr', null, 'intern')).toBe(true));
  it('hr_cannot_make_a_founder', () => expect(canSetRole('hr', null, 'founder')).toBe(false));
  it('it_admin_cannot_demote_a_founder', () => expect(canSetRole('it_admin', 'founder', 'employee')).toBe(false));
});
