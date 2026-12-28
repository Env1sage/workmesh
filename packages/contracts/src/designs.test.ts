import { describe, expect, it } from 'vitest';
import { canChangeDesign, type ClientLink, type Status, type Viewer, type WorkflowTask } from './index.js';

const link: ClientLink = { responsibilities: ['design'], headReach: false };
const designer: Viewer = { id: 'me', role: 'employee' };
const post = (status: Status, over: Partial<WorkflowTask> = {}): WorkflowTask => ({
  creatorId: null, assigneeIds: ['me'], workflow: 'publishing', status, clientHasReviewed: false, reviewerId: null, ...over,
});

describe('changing a design', () => {
  it('is_open_to_the_assigned_designer_while_working', () => expect(canChangeDesign(designer, link, post('in_progress'))).toBe(true));
  it('is_closed_while_the_account_manager_reviews', () => expect(canChangeDesign(designer, link, post('account_review'))).toBe(false));
  it('is_closed_after_approval_even_for_a_founder', () =>
    expect(canChangeDesign({ id: 'f', role: 'founder' }, link, post('ready'))).toBe(false));
  it('is_closed_to_a_designer_without_the_task', () =>
    expect(canChangeDesign(designer, link, post('in_progress', { assigneeIds: [] }))).toBe(false));
  it('is_only_for_posts', () => expect(canChangeDesign(designer, link, post('todo', { workflow: 'simple' }))).toBe(false));
});
