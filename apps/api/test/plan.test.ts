import { describe, expect, it } from 'vitest';
import { planMonth, type PlanInput } from '../src/months/plan.js';

const base: PlanInput = {
  month: '2027-02',
  today: '2026-12-28',
  clientPosition: 0,
  team: { servicing: ['am'], strategy: ['bs'], content: ['cw'], briefing: ['br'], captions: ['cap'], design: ['d1'], boost: ['bo'] },
  deliverables: [{ name: 'Post', kind: 'post', platform: null, quantity: 10 }],
};
const plan = (over: Partial<PlanInput> = {}) => planMonth({ ...base, ...over });
const titles = (over?: Partial<PlanInput>) => plan(over).map((t) => t.title);
const find = (title: string, over?: Partial<PlanInput>) => plan(over).find((t) => t.title === title);
const posts = (over?: Partial<PlanInput>) => plan(over).filter((t) => t.publishDate);

describe('monthly plan', () => {
  it('prepares_the_calendar_in_the_month_before', () =>
    expect(find('Client calendar approval')).toMatchObject({ startDate: '2027-01-15', dueDate: '2027-01-18', assigneeIds: ['am'] }));
  it('gives_each_step_to_the_person_responsible', () => expect(find('Write creative copy for each post')?.assigneeIds).toEqual(['cw']));
  it('reports_in_the_month_after', () => expect(find('Monthly analytics report')?.dueDate).toBe('2027-03-05'));
  it('creates_every_promised_post', () => expect(posts()).toHaveLength(10));
  it('puts_posts_only_on_weekdays_of_that_month', () =>
    expect(posts().every((p) => p.publishDate!.startsWith('2027-02') && ![0, 6].includes(new Date(p.publishDate!).getUTCDay()))).toBe(true));
  it('puts_ten_posts_on_ten_different_days', () => expect(new Set(posts().map((p) => p.publishDate)).size).toBe(10));
  it('spreads_thirteen_clients_so_no_day_is_crowded', () => {
    const perDay = new Map<string, number>();
    for (let clientPosition = 1; clientPosition <= 13; clientPosition++) {
      for (const { publishDate } of posts({ clientPosition })) perDay.set(publishDate!, (perDay.get(publishDate!) ?? 0) + 1);
    }
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(9);
  });
  it('makes_each_design_due_three_days_before_posting', () =>
    expect(posts()[0]).toMatchObject({ publishDate: '2027-02-01', dueDate: '2027-01-29' }));
  it('assigns_the_only_designer', () => expect(posts()[0]?.assigneeIds).toEqual(['d1']));
  it('leaves_the_choice_open_with_two_designers', () =>
    expect(posts({ team: { ...base.team, design: ['d1', 'd2'] } })[0]?.assigneeIds).toEqual([]));
  it('asks_the_client_for_content_when_the_agency_does_not_write_it', () => {
    const team = { ...base.team, content: [], strategy: [] };
    expect(titles({ team })).toContain("Collect the month's content from the client");
    expect(titles({ team })).not.toContain('Look up trending topics');
  });
  it('skips_reporting_when_nobody_does_boosting', () =>
    expect(titles({ team: { ...base.team, boost: [] } })).not.toContain('Monthly analytics report'));
  it('leaves_out_steps_that_are_already_over', () => expect(titles({ month: '2027-01' })).not.toContain('Client calendar approval'));
  it('names_posts_by_platform', () =>
    expect(titles({ deliverables: [{ name: 'Post', kind: 'post', platform: 'linkedin', quantity: 2 }] })).toContain('LinkedIn post 2'));
  it('does_not_number_a_single_item', () =>
    expect(titles({ deliverables: [{ name: 'Newsletter', kind: 'written', platform: null, quantity: 1 }] })).toContain('Newsletter'));
  it('plans_the_rest_of_a_month_that_has_started', () =>
    expect(posts({ today: '2027-02-15' }).every((p) => p.publishDate! > '2027-02-15')).toBe(true));
});
