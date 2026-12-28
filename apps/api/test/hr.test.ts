import { addDays, addMonths, calculatePay, daysIn, type AttendanceSheetDto, type JobDto, type MyHrDto, type PayrollDto, type StaffRecordDto, type StaffRowDto } from '@workmesh/contracts';
import { afterAll, describe, expect, it } from 'vitest';
import { AccessEndService } from '../src/hr/access-end.service.js';
import { agencyToday } from '../src/months/months.service.js';
import { startApi } from './harness.js';

const { app, db, ids, letters, signIn, call, upload } = await startApi({
  founder: 'founder', hr: 'hr', head: 'head', maker: 'employee', other: 'employee', tech: 'it_admin', intern: 'intern',
});
afterAll(() => app.close());

const TODAY = agencyToday();
const LAST_MONTH = addMonths(TODAY.slice(0, 7), -1);
const YEAR = Number(TODAY.slice(0, 4)) + 1;
const rs = (rupees: number) => rupees * 100;
const rates = {
  pf: { employee: 12, employer: 12, wageLimit: rs(15_000) }, esi: { employee: 0.75, employer: 3.25, grossLimit: rs(21_000) },
  professionalTax: [{ from: rs(10_000), amount: rs(200), february: rs(300) }],
};
const salary = { basic: rs(20_000), hra: rs(8_000), allowance: rs(2_000), tds: 0, pf: true, esi: true, professionalTax: true };
const job = (code: string, more: object = {}) => ({ employeeCode: code, type: 'full_time', designation: 'Designer', managerId: ids.head, joinedOn: '2025-06-01', ...more });
const record = async (who: string, of: string) => (await call(who, 'get', `hr/people/${ids[of]}`).expect(200)).body as StaffRecordDto;
const mine = async (who: string) => (await call(who, 'get', 'hr/me').expect(200)).body as MyHrDto;
const payroll = async () => (await call('hr', 'get', `hr/payroll/${LAST_MONTH}`).expect(200)).body as PayrollDto;

await db.team.create({ data: { name: 'Founders', isFounders: true, position: 0, members: { create: { personId: ids.founder! } } } });
ids.team = (await db.team.create({
  data: { name: 'Design', position: 1, members: { create: [{ personId: ids.head!, isHead: true }, { personId: ids.maker! }, { personId: ids.intern! }] } },
})).id;

describe('staff records', () => {
  it('are_kept_by_hr_and_start_the_joining_steps', async () => {
    await call('hr', 'put', `hr/people/${ids.maker}/employment`, job('CDS-1')).expect(204);
    await call('hr', 'put', `hr/people/${ids.other}/employment`, job('CDS-2')).expect(204);
    const { employment, checklist } = await record('hr', 'maker');
    expect(employment).toMatchObject({ employeeCode: 'CDS-1', manager: { name: 'head' } });
    expect(checklist.length).toBeGreaterThan(3);
  });
  it('are_closed_to_everyone_but_hr_and_founders', async () => {
    for (const who of ['maker', 'head', 'tech']) await call(who, 'get', `hr/people/${ids.other}`).expect(403);
    for (const who of ['maker', 'head', 'tech']) await call(who, 'get', 'hr/people').expect(403);
  });
  it('keep_bank_details_unreadable_in_the_database', async () => {
    await call('hr', 'put', `hr/people/${ids.maker}/details`, { bankName: 'HDFC', accountNumber: '50100012345678', ifsc: 'hdfc0001234', pan: 'ABCDE1234F' }).expect(204);
    const row = await db.employment.findUniqueOrThrow({ where: { personId: ids.maker } });
    expect(row.details).not.toContain('50100012345678');
    expect((await mine('maker')).record.details).toMatchObject({ accountNumber: '50100012345678', ifsc: 'HDFC0001234' });
  });
  it('need_an_end_date_for_an_internship', () => call('hr', 'put', `hr/people/${ids.intern}/employment`, job('CDS-3', { type: 'intern' })).expect(400));
  it('keep_documents_private_to_the_person_and_hr', async () => {
    const { body } = await upload('hr', `hr/people/${ids.maker}/documents`, 'aadhaar.pdf').expect(201);
    await call('maker', 'get', `hr/documents/${body.id}`).expect(200);
    for (const who of ['head', 'other', 'tech']) await call(who, 'get', `hr/documents/${body.id}`).expect(403);
  });
  it('let_the_assigned_person_finish_a_step', async () => {
    const [step] = (await mine('head')).steps;
    expect(step!.person.name).toBe('maker');
    await call('other', 'patch', `hr/checklist/${step!.id}`, { done: true }).expect(403);
    await call('head', 'patch', `hr/checklist/${step!.id}`, { done: true }).expect(204);
  });
  it('add_a_new_joiner_with_a_login_in_one_go', async () => {
    const { body } = await call('hr', 'post', 'hr/joiners', { ...job('CDS-9'), name: 'Newbie', email: 'newbie@agency.test', role: 'employee', teamId: ids.team }).expect(201);
    const rows = (await call('hr', 'get', 'hr/people').expect(200)).body as StaffRowDto[];
    expect(rows.find((r) => r.id === body.id)).toMatchObject({ name: 'Newbie', teams: ['Design'], employment: { employeeCode: 'CDS-9' } });
    await call('hr', 'post', 'hr/joiners', { ...job('CDS-10'), name: 'Boss', role: 'founder' }).expect(403);
  });
});

describe('access end', () => {
  const run = () => app.get(AccessEndService).endAccess(TODAY);
  it('comes_the_day_after_an_internship_ends', async () => {
    await call('hr', 'put', `hr/people/${ids.intern}/employment`, job('CDS-3', { type: 'intern', endsOn: TODAY })).expect(204);
    await run();
    await call('intern', 'get', 'me').expect(200);
    await call('hr', 'put', `hr/people/${ids.intern}/employment`, job('CDS-3', { type: 'intern', endsOn: addDays(TODAY, -1) })).expect(204);
    await run();
    await call('intern', 'get', 'me').expect(401);
  });
  it('follows_the_last_working_day_and_starts_the_leaving_steps', async () => {
    await call('hr', 'post', `hr/people/${ids.other}/leaving`, { lastDay: addDays(TODAY, -1) }).expect(204);
    expect((await record('hr', 'other')).checklist.some((c) => c.kind === 'leaving')).toBe(true);
    await run();
    await call('other', 'get', 'me').expect(401);
  });
});

describe('policies', () => {
  it('are_signed_with_the_persons_own_name', async () => {
    const { body } = await call('hr', 'post', 'hr/policies', { title: 'Data handling', body: 'Keep client files private.' }).expect(201);
    await call('maker', 'post', `hr/policies/${body.id}/signature`, { name: 'someone else' }).expect(400);
    await call('maker', 'post', `hr/policies/${body.id}/signature`, { name: 'Maker' }).expect(201);
    expect((await mine('maker')).policies).toMatchObject([{ title: 'Data handling', signedAt: expect.any(String), signedBy: [] }]);
  });
  it('show_hr_who_still_has_to_sign', async () => {
    const [policy] = (await call('hr', 'get', 'hr/policies').expect(200)).body;
    expect(policy).toMatchObject({ signedBy: [{ person: { name: 'maker' } }], waitingFor: [{ name: 'Newbie' }] });
  });
});

describe('leave', () => {
  const ask = (who: string, body: object) => call(who, 'post', 'hr/leaves', { type: 'Casual', from: `${YEAR}-03-01`, to: `${YEAR}-03-01`, ...body });
  // Finds a Monday, so that the counted days are known.
  const monday = Array.from({ length: 7 }, (_, i) => `${YEAR}-03-0${i + 1}`).find((d) => new Date(d).getUTCDay() === 1)!;
  it('needs_leave_types_from_hr_first', () => ask('maker', {}).expect(409));
  it('counts_only_working_days', async () => {
    await call('hr', 'put', 'hr/settings', { daysOff: [0, 6], leaveTypes: [{ name: 'Casual', days: 6 }], rates: null }).expect(204);
    await call('hr', 'post', 'hr/holidays', { day: addDays(monday, 1), name: 'Holi' }).expect(201);
    await ask('maker', { from: monday, to: addDays(monday, 6) }).expect(201);
    expect((await mine('maker')).leaves).toMatchObject([{ days: 4, status: 'pending' }]);
  });
  it('tells_the_department_head_by_email', () => expect(letters.some((l) => l.to === 'head@agency.test' && l.subject.includes('maker'))).toBe(true));
  it('cannot_go_over_the_balance', () => ask('maker', { from: addDays(monday, 7), to: addDays(monday, 11) }).expect(409));
  it('cannot_overlap', () => ask('maker', { from: monday, to: monday }).expect(409));
  it('is_decided_by_the_head_or_hr_but_never_by_the_person', async () => {
    const [leave] = (await mine('maker')).leaves;
    await call('maker', 'post', `hr/leaves/${leave!.id}/decision`, { approve: true }).expect(403);
    await call('tech', 'post', `hr/leaves/${leave!.id}/decision`, { approve: true }).expect(403);
    await call('head', 'post', `hr/leaves/${leave!.id}/decision`, { approve: true }).expect(204);
    expect((await mine('maker')).balances).toEqual([{ type: 'Casual', total: 6, used: 0, waiting: 0 }]);
    await call('head', 'post', `hr/leaves/${leave!.id}/decision`, { approve: false }).expect(409);
  });
});

describe('attendance', () => {
  it('lets_people_mark_only_today_for_themselves', async () => {
    await call('maker', 'put', 'hr/attendance', { personId: ids.maker, day: addDays(TODAY, -1), status: 'present' }).expect(403);
    const { status } = await call('maker', 'put', 'hr/attendance', { personId: ids.maker, day: TODAY, status: 'wfh' });
    expect(status).toBe([0, 6].includes(new Date(TODAY).getUTCDay()) ? 409 : 204);
  });
  it('is_corrected_by_the_head_for_their_own_team_only', async () => {
    const day = Array.from({ length: 7 }, (_, i) => `${LAST_MONTH}-0${i + 1}`).find((d) => new Date(d).getUTCDay() === 3)!;
    await call('head', 'put', 'hr/attendance', { personId: ids.maker, day, status: 'absent' }).expect(204);
    await call('head', 'put', 'hr/attendance', { personId: ids.other, day, status: 'absent' }).expect(403);
    const sheet = (await call('head', 'get', `hr/attendance?month=${LAST_MONTH}`).expect(200)).body as AttendanceSheetDto;
    expect(sheet.rows.find((r) => r.person.name === 'maker')).toMatchObject({ unpaidDays: 1 });
    expect(sheet.rows.some((r) => r.person.name === 'other')).toBe(false);
  });
});

describe('payroll', () => {
  const propose = (who: string, body: object = {}) => call(who, 'post', `hr/people/${ids.maker}/salaries`, { ...salary, from: '2025-06', ...body });
  it('waits_for_the_rates_from_cranberry', async () => {
    expect((await payroll()).problems.join()).toContain('rates');
    await call('hr', 'put', 'hr/settings', { daysOff: [0, 6], leaveTypes: [{ name: 'Casual', days: 6 }], rates }).expect(204);
  });
  it('uses_a_salary_only_after_a_founder_approves_it', async () => {
    const { body } = await propose('hr').expect(201);
    expect((await payroll()).rows).toEqual([]);
    await call('hr', 'post', `hr/salaries/${body.id}/approval`).expect(403);
    await call('founder', 'post', `hr/salaries/${body.id}/approval`).expect(204);
    expect((await payroll()).rows.map((r) => r.person.name)).toEqual(['maker']);
  });
  it('takes_absence_out_and_adds_adjustments', async () => {
    await call('hr', 'post', `hr/payroll/${LAST_MONTH}/adjustments`, { personId: ids.maker, amount: rs(500), note: 'Bonus' }).expect(201);
    const days = daysIn(LAST_MONTH);
    const [row] = (await payroll()).rows;
    expect(row!.pay).toEqual(calculatePay({ salary, month: LAST_MONTH, employedDays: days, unpaidDays: 1, extras: rs(500), rates }));
  });
  it('is_hidden_from_heads_and_it_admins', async () => {
    for (const who of ['head', 'tech', 'maker']) await call(who, 'get', `hr/payroll/${LAST_MONTH}`).expect(403);
  });
  it('keeps_a_copy_of_each_payslip_once_final', async () => {
    const before = (await payroll()).rows[0]!.pay.net;
    await call('hr', 'post', `hr/payroll/${LAST_MONTH}/final`).expect(201);
    await call('founder', 'post', `hr/people/${ids.maker}/salaries`, { ...salary, basic: rs(90_000), from: '2025-07' }).expect(201);
    expect((await payroll()).rows[0]!.pay.net).toBe(before);
    expect((await mine('maker')).record.payslips).toMatchObject([{ month: LAST_MONTH, net: before }]);
  });
  it('locks_that_months_attendance', () =>
    call('head', 'put', 'hr/attendance', { personId: ids.maker, day: `${LAST_MONTH}-15`, status: 'present' }).expect(409));
  it('gives_each_person_only_their_own_payslip', async () => {
    const [slip] = (await mine('maker')).record.payslips;
    const { body } = await call('maker', 'get', `hr/payslips/${slip!.id}/file`).expect(200).expect('content-type', 'application/pdf');
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    await call('head', 'get', `hr/payslips/${slip!.id}/file`).expect(403);
  });
  it('makes_a_bank_sheet_with_account_numbers', async () => {
    const { text } = await call('hr', 'get', `hr/payroll/${LAST_MONTH}/file?kind=bank&format=csv`).expect(200);
    expect(text).toContain('50100012345678');
  });
  it('can_be_reopened_only_by_a_founder', async () => {
    await call('hr', 'delete', `hr/payroll/${LAST_MONTH}/final`).expect(403);
    await call('founder', 'delete', `hr/payroll/${LAST_MONTH}/final`).expect(204);
  });
});

describe('hiring', () => {
  const jobs = async (who = 'hr') => (await call(who, 'get', 'hr/jobs').expect(200)).body as JobDto[];
  it('moves_a_candidate_from_cv_to_staff_record', async () => {
    const { body: opening } = await call('hr', 'post', 'hr/jobs', { title: 'Designer', role: 'employee', teamId: ids.team }).expect(201);
    const { body: person } = await call('hr', 'post', `hr/jobs/${opening.id}/candidates`, { name: 'Meera', email: 'meera@agency.test' }).expect(201);
    await upload('hr', `hr/candidates/${person.id}/cv`, 'cv.pdf').expect(201);
    await call('head', 'post', `hr/candidates/${person.id}/feedback`, { rating: 4, body: 'Strong portfolio' }).expect(201);
    await call('hr', 'patch', `hr/candidates/${person.id}`, { stage: 'offer' }).expect(204);
    const { body: hired } = await call('hr', 'post', `hr/candidates/${person.id}/hire`, job('CDS-20')).expect(201);
    ids.meera = hired.id;
    expect((await jobs())[0]!.candidates).toMatchObject([{ stage: 'hired', cv: { name: 'cv.pdf' }, feedback: [{ rating: 4, by: { name: 'head' } }] }]);
    expect(await record('hr', 'meera')).toMatchObject({ person: { name: 'Meera', role: 'employee' }, employment: { employeeCode: 'CDS-20' } });
  });
  it('shows_a_head_only_their_teams_openings', async () => {
    await call('hr', 'post', 'hr/jobs', { title: 'Developer', role: 'employee' }).expect(201);
    expect((await jobs('head')).map((j) => j.title)).toEqual(['Designer']);
    await call('maker', 'get', 'hr/jobs').expect(403);
  });
});

describe('appraisals', () => {
  it('go_from_self_review_to_the_heads_review', async () => {
    await signIn('maker');
    await call('hr', 'post', 'hr/appraisals', { name: 'H1', dueOn: addDays(TODAY, 30) }).expect(201);
    const [own] = (await mine('maker')).appraisals;
    await call('head', 'put', `hr/appraisals/${own!.id}/review`, { review: 'Great', rating: 5 }).expect(409);
    await call('head', 'put', `hr/appraisals/${own!.id}/self`, { goals: 'x', selfReview: 'x' }).expect(403);
    await call('maker', 'put', `hr/appraisals/${own!.id}/self`, { goals: 'Learn motion', selfReview: 'Shipped 40 posts' }).expect(204);
    await call('maker', 'put', `hr/appraisals/${own!.id}/review`, { review: 'Me', rating: 5 }).expect(403);
    await call('head', 'put', `hr/appraisals/${own!.id}/review`, { review: 'Great', rating: 5 }).expect(204);
    expect((await mine('maker')).appraisals[0]).toMatchObject({ rating: 5, review: 'Great' });
  });
});
