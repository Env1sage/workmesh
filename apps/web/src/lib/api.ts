import type { AppraisalDto, AttendanceSheetDto, HrSettings, JobDto, LeaveDto, MyHrDto, PayrollDto, PolicyDto, StaffRecordDto, StaffRowDto, InvoiceReminderDto, ClientHistoryDto, HistoryKind, ActivityDto, ClientDetailDto, ClientDto, DashboardDto, DiscussionDto, InvoiceDto, MeDto, PersonDto, PortalDto, ReportDto, ReportName, SignInDto, TaskDetailDto, TaskDto, TeamDto } from '@workmesh/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

/** Where to go after signing in, so a link in an email still opens its task. */
export const RETURN_TO = 'workmesh:return-to';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T = void>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`/api/v1/${path}`, {
    method,
    ...(body instanceof FormData ? { body } : body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(response.status, 'WorkMesh is not responding. Try again in a moment.');
  }
  if (!response.ok) {
    throw new ApiError(response.status, (data as { message?: string } | null)?.message ?? 'Something went wrong.');
  }
  return data as T;
}

/** Goes to the page the person first asked for. */
export function afterSignIn() {
  const target = new URL(localStorage.getItem(RETURN_TO) ?? '/', location.origin);
  localStorage.removeItem(RETURN_TO);
  location.replace(target.origin === location.origin ? target.href : '/');
}

const get = <T,>(...key: string[]) => queryOptions({ queryKey: key, queryFn: () => api<T>(key.join('/')) });

export const queries = {
  me: queryOptions({ ...get<MeDto>('me'), refetchInterval: 60_000 }),
  toRaise: get<InvoiceReminderDto[]>('invoices/to-raise'),
  myHr: get<MyHrDto>('hr', 'me'),
  staff: get<StaffRowDto[]>('hr', 'people'),
  staffRecord: (id: string) => get<StaffRecordDto>('hr', 'people', id),
  attendance: (month: string) => queryOptions({ queryKey: ['hr', 'attendance', month], queryFn: () => api<AttendanceSheetDto>(`hr/attendance?month=${month}`) }),
  leaves: get<LeaveDto[]>('hr', 'leaves'),
  payroll: (month: string) => get<PayrollDto>('hr', 'payroll', month),
  jobs: get<JobDto[]>('hr', 'jobs'),
  appraisals: get<AppraisalDto[]>('hr', 'appraisals'),
  policies: get<PolicyDto[]>('hr', 'policies'),
  hrSettings: get<HrSettings & { holidays: { day: string; name: string }[] }>('hr', 'settings'),
  signIns: get<SignInDto[]>('sign-ins'),
  invoices: get<InvoiceDto[]>('invoices'),
  portal: get<PortalDto>('portal'),
  dashboard: get<DashboardDto>('dashboard'),
  people: get<PersonDto[]>('people'),
  teams: get<TeamDto[]>('teams'),
  clients: get<ClientDto[]>('clients'),
  client: (id: string) => get<ClientDetailDto>('clients', id),
  discussion: (clientId: string) => queryOptions({ ...get<DiscussionDto>('clients', clientId, 'messages'), refetchInterval: 15_000 }),
  report: (name: ReportName, month: string) =>
    queryOptions({ queryKey: ['reports', name, month], queryFn: () => api<ReportDto>(`reports/${name}?month=${month}`) }),
  activity: get<ActivityDto[]>('activity'),
  task: (id: string) => get<TaskDetailDto>('tasks', id),
  tasks: (filter: { listId: string } | { mine: '1' } | { publishFrom: string; publishTo: string }) =>
    queryOptions({
      queryKey: ['tasks', 'search', filter],
      queryFn: () => api<TaskDto[]>(`tasks?${new URLSearchParams(filter)}`),
    }),
};

export interface Change {
  path: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
}

export function useChange<T = unknown>() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }: Change) => api<T>(path, method, body),
    onSettled: () => client.invalidateQueries(),
  });
}
