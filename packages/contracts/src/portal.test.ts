import { describe, expect, it } from 'vitest';
import { canSetRole, portalStatus } from './index.js';

describe('client portal', () => {
  it('hides_internal_review_from_the_client', () => expect(portalStatus('account_review')).toBe('in_progress'));
  it('shows_what_waits_for_the_client', () => expect(portalStatus('client_review')).toBe('waiting'));
  it('shows_untouched_posts_as_planned', () => expect(portalStatus('todo')).toBe('planned'));
  it('never_turns_a_client_login_into_staff', () => expect(canSetRole('founder', 'client', 'employee')).toBe(false));
  it('never_creates_a_client_login_from_the_people_page', () => expect(canSetRole('founder', null, 'client')).toBe(false));
});
