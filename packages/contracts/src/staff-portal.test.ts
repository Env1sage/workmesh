import { describe, expect, it } from 'vitest';
import { allowedMoves, canDiscuss, canSeeReports, mentionedIds, updateClientSchema, type ClientLink, type Viewer, type WorkflowTask } from './index.js';

const people = [{ id: '1', name: 'Sam' }, { id: '2', name: 'Sam Rao' }, { id: '3', name: 'Neha' }, { id: '4', name: 'Neha' }];

describe('mentions', () => {
  it('finds_a_name_after_an_at_sign', () => expect(mentionedIds('Please check @sam, thanks', people)).toEqual(['1']));
  it('prefers_the_longest_name', () => expect(mentionedIds('@Sam Rao look', people)).toEqual(['2']));
  it('ignores_part_of_a_longer_word', () => expect(mentionedIds('@Samir and a@sam.com', people)).toEqual([]));
  it('reaches_everyone_who_shares_the_name', () => expect(mentionedIds('@Neha', people)).toEqual(['3', '4']));
  it('finds_nobody_when_nobody_can_be_mentioned', () => expect(mentionedIds('@Sam', [])).toEqual([]));
});

describe('senior review', () => {
  const link = (...responsibilities: ClientLink['responsibilities']): ClientLink => ({ responsibilities, headReach: false });
  const intern: Viewer = { id: 'intern', role: 'intern' };
  const senior: Viewer = { id: 'senior', role: 'employee' };
  const task = (over: Partial<WorkflowTask> = {}): WorkflowTask => ({
    workflow: 'publishing', status: 'in_progress', creatorId: null, assigneeIds: ['intern'], clientHasReviewed: false, reviewerId: 'senior', ...over,
  });
  it('comes_before_the_account_manager', () => expect(allowedMoves(intern, link('design'), task())).toEqual(['senior_review', 'todo']));
  it('is_skipped_when_not_set', () => expect(allowedMoves(intern, link('design'), task({ reviewerId: null }))).toEqual(['account_review', 'todo']));
  it('is_decided_by_the_senior', () =>
    expect(allowedMoves(senior, link('design'), task({ status: 'senior_review' }))).toEqual(['account_review', 'in_progress']));
  it('cannot_be_passed_by_the_intern', () => expect(allowedMoves(intern, link('design'), task({ status: 'senior_review' }))).toEqual([]));
  it('cannot_be_passed_by_another_teammate', () =>
    expect(allowedMoves({ id: 'other', role: 'employee' }, link('design'), task({ status: 'senior_review' }))).toEqual([]));
  it('can_be_passed_by_the_account_manager', () =>
    expect(allowedMoves({ id: 'am', role: 'employee' }, link('servicing'), task({ status: 'senior_review' }))).toContain('account_review'));
});

describe('staff portal access', () => {
  it('keeps_interns_out_of_client_discussions', () =>
    expect(canDiscuss({ id: 'x', role: 'intern' }, { responsibilities: ['design'], headReach: false })).toBe(false));
  it('shows_reports_to_founders_and_heads_only', () =>
    expect((['founder', 'head', 'employee', 'intern', 'hr', 'client'] as const).filter(canSeeReports)).toEqual(['founder', 'head']));
  it('accepts_only_google_drive_links', () => {
    const ok = (driveUrl: string) => updateClientSchema.safeParse({ driveUrl }).success;
    expect([ok('https://drive.google.com/drive/folders/abc'), ok('https://drive.google.com.evil.test/x'), ok('http://drive.google.com/x')]).toEqual([true, false, false]);
  });
});
