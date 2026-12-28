import { describe, expect, it } from 'vitest';
import { calculatePay, type PayInput, type PayRates } from './payroll.js';

const rs = (rupees: number) => rupees * 100;
const rates: PayRates = {
  pf: { employee: 12, employer: 12, wageLimit: rs(15_000) }, esi: { employee: 0.75, employer: 3.25, grossLimit: rs(21_000) },
  professionalTax: [{ from: rs(7_500), amount: rs(175), february: rs(175) }, { from: rs(10_000), amount: rs(200), february: rs(300) }],
};
const salary = { basic: rs(20_000), hra: rs(8_000), allowance: rs(2_000), tds: 0, pf: true, esi: true, professionalTax: true };
const pay = (input: Partial<PayInput> = {}) => calculatePay({ salary, month: '2027-01', employedDays: 31, unpaidDays: 0, extras: 0, rates, ...input });

describe('monthly pay', () => {
  it('pays_the_full_salary_for_a_full_month', () => expect(pay().gross).toBe(rs(30_000)));
  it('takes_a_calendar_days_pay_for_each_unpaid_day', () => expect(pay({ month: '2027-04', employedDays: 30, unpaidDays: 1.5 }).gross).toBe(rs(28_500)));
  it('pays_only_the_days_after_joining', () => expect(pay({ month: '2027-04', employedDays: 15 }).gross).toBe(rs(15_000)));
  it('works_out_pf_on_basic_up_to_the_wage_limit', () => expect(pay().pf).toBe(rs(1_800)));
  it('leaves_esi_out_above_the_gross_limit', () => expect(pay().esi).toBe(0));
  it('rounds_esi_up_to_the_next_rupee', () => expect(pay({ salary: { ...salary, basic: rs(10_000), hra: rs(3_333), allowance: 0 } }).esi).toBe(rs(100)));
  it('keeps_esi_exact_when_there_is_nothing_to_round', () => expect(pay({ salary: { ...salary, basic: rs(12_000), hra: rs(8_000), allowance: 0 } }).esi).toBe(rs(150)));
  it('uses_the_february_amount_of_professional_tax', () => expect(pay({ month: '2027-02', employedDays: 28 }).professionalTax).toBe(rs(300)));
  it('takes_no_professional_tax_below_the_first_slab', () => expect(pay({ employedDays: 5 }).professionalTax).toBe(0));
  it('adds_extras_after_deductions', () => expect(pay({ extras: rs(5_000) }).net).toBe(rs(30_000 - 1_800 - 200 + 5_000)));
  it('never_takes_more_tds_than_was_earned', () => expect(pay({ employedDays: 0, salary: { ...salary, tds: rs(1_000) } }).net).toBe(0));
});
