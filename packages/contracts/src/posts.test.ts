import { describe, expect, it } from 'vitest';
import { addMonths, canAttachDesign, canWriteCaption, isApprovalLate, type ClientLink, type Viewer } from './index.js';

const employee: Viewer = { id: 'me', role: 'employee' };
const link = (...responsibilities: ClientLink['responsibilities']): ClientLink => ({ responsibilities, headReach: false });
const task = (assigneeIds: string[]) => ({ creatorId: null, assigneeIds });

describe('posts', () => {
  it('approval_is_on_time_three_days_before_posting', () => expect(isApprovalLate('client_review', '2027-02-10', '2027-02-07')).toBe(false));
  it('approval_is_late_two_days_before_posting', () => expect(isApprovalLate('client_review', '2027-02-10', '2027-02-08')).toBe(true));
  it('approved_posts_are_never_late', () => expect(isApprovalLate('ready', '2027-02-10', '2027-02-10')).toBe(false));
  it('december_rolls_into_january', () => expect(addMonths('2026-12', 1)).toBe('2027-01'));
  it('caption_writer_can_write_captions', () => expect(canWriteCaption(employee, link('captions'), task([]))).toBe(true));
  it('designer_cannot_write_captions', () => expect(canWriteCaption(employee, link('design'), task(['me']))).toBe(false));
  it('assigned_designer_can_attach_the_design', () => expect(canAttachDesign(employee, link('design'), task(['me']))).toBe(true));
  it('unassigned_designer_cannot_attach_a_design', () => expect(canAttachDesign(employee, link('design'), task([]))).toBe(false));
});
