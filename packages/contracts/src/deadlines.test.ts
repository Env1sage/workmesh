import { describe, expect, it } from 'vitest';
import { deadline, isLate, type Status } from './index.js';

const post = (status: Status, dueDate: string | null = '2027-01-17', publishDate: string | null = '2027-01-20') => ({ status, dueDate, publishDate });

describe('deadlines', () => {
  it('uses_the_due_date_while_the_design_is_being_made', () => expect(deadline(post('in_progress'))).toBe('2027-01-17'));
  it('uses_the_posting_date_once_approved', () => expect(deadline(post('ready'))).toBe('2027-01-20'));
  it('has_no_deadline_once_published', () => expect(deadline(post('published'))).toBeNull());
  it('does_not_call_an_approved_post_late_before_it_goes_out', () => expect(isLate(post('scheduled'), '2027-01-19')).toBe(false));
  it('calls_an_unposted_post_late_after_its_date', () => expect(isLate(post('scheduled'), '2027-01-21')).toBe(true));
  it('is_not_late_on_the_due_date_itself', () => expect(isLate(post('todo'), '2027-01-17')).toBe(false));
  it('is_never_late_without_a_date', () => expect(isLate(post('todo', null, null), '2027-01-17')).toBe(false));
});
