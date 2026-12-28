import { z } from 'zod';

export const REPORTS = ['clients', 'people', 'overdue', 'approvals', 'workload', 'deliverables'] as const;
export type ReportName = (typeof REPORTS)[number];
export const REPORT_LABELS: Record<ReportName, string> = {
  clients: 'Tasks by client', people: 'Tasks by person', overdue: 'Overdue work',
  approvals: 'Approval delays', workload: 'Team workload', deliverables: 'Monthly deliverables',
};
/** These two show today's position. The others cover one month's work. */
export const CURRENT_REPORTS: ReportName[] = ['overdue', 'workload'];

export const reportNameSchema = z.enum(REPORTS);
export const reportQuerySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
export const reportFileSchema = reportQuerySchema.extend({ format: z.enum(['csv', 'xlsx']) });

export type Cell = string | number | null;
export interface ReportColumn { label: string; kind: 'text' | 'number' | 'date' }
export interface ReportDto { columns: ReportColumn[]; rows: { cells: Cell[]; taskId?: string }[] }
