import { z } from 'zod';

const money = z.number().int().min(0).max(1_000_000_000);
const percent = z.number().min(0).max(100);

/** All amounts are paise. The rates come from Cranberry's accountant and are never assumed. */
export const payRatesSchema = z.object({
  pf: z.object({ employee: percent, employer: percent, wageLimit: money }),
  esi: z.object({ employee: percent, employer: percent, grossLimit: money }),
  professionalTax: z.array(z.object({ from: money, amount: money, february: money })).max(10),
});
export type PayRates = z.output<typeof payRatesSchema>;

export const salarySchema = z.object({
  basic: money, hra: money, allowance: money, tds: money, pf: z.boolean(), esi: z.boolean(), professionalTax: z.boolean(),
});
export type Salary = z.output<typeof salarySchema>;

export interface PayInput { salary: Salary; month: string; employedDays: number; unpaidDays: number; extras: number; rates: PayRates }
export interface Pay {
  days: number; paidDays: number; basic: number; hra: number; allowance: number; gross: number; extras: number;
  pf: number; esi: number; professionalTax: number; tds: number; deductions: number; net: number; employerPf: number; employerEsi: number;
}

export const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
export const grossOf = (s: Pick<Salary, 'basic' | 'hra' | 'allowance'>) => s.basic + s.hra + s.allowance;

const RUPEE = 100;
const toRupees = (paise: number) => Math.round(paise / RUPEE) * RUPEE;
/** Trims binary dust first, so an exact amount is never pushed up a rupee. */
const upToRupees = (paise: number) => Math.ceil(Number((paise / RUPEE).toFixed(6))) * RUPEE;

/** One month's pay. A day's pay is the month's pay divided by its calendar days. */
export function calculatePay({ salary, month, employedDays, unpaidDays, extras, rates }: PayInput): Pay {
  const days = daysIn(month);
  const paidDays = Math.max(0, employedDays - unpaidDays);
  const earned = (amount: number) => toRupees((amount * paidDays) / days);
  const [basic, hra, allowance] = [earned(salary.basic), earned(salary.hra), earned(salary.allowance)];
  const gross = basic + hra + allowance;

  const pfWage = salary.pf ? Math.min(basic, rates.pf.wageLimit) : 0;
  const esiWage = salary.esi && grossOf(salary) <= rates.esi.grossLimit ? gross : 0;
  const slab = rates.professionalTax.filter((s) => gross >= s.from).sort((a, b) => b.from - a.from)[0];
  const pf = toRupees((pfWage * rates.pf.employee) / 100);
  const esi = upToRupees((esiWage * rates.esi.employee) / 100);
  const professionalTax = salary.professionalTax && gross > 0 && slab ? (month.endsWith('-02') ? slab.february : slab.amount) : 0;
  const tds = Math.min(salary.tds, gross);
  const deductions = pf + esi + professionalTax + tds;
  return {
    days, paidDays, basic, hra, allowance, gross, extras, pf, esi, professionalTax, tds, deductions, net: gross + extras - deductions,
    employerPf: toRupees((pfWage * rates.pf.employer) / 100), employerEsi: upToRupees((esiWage * rates.esi.employer) / 100),
  };
}
