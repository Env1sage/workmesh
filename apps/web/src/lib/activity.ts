import type { ActivityDto } from '@workmesh/contracts';
import { STATUS_LABELS, type Status } from '@workmesh/contracts';
import { formatDay, monthLabel } from './format';

const LABELS: Record<string, string> = {
  'session.started': 'Signed in', 'person.added': 'Added a person', 'person.changed': 'Changed a person', 'team.added': 'Added a team',
  'team.member_set': 'Set a team member', 'team.member_removed': 'Removed a team member', 'client.added': 'Added the client',
  'client.changed': 'Changed the client’s details', 'client.team_changed': 'Changed the client’s team', 'month.planned': 'Set up a month', 'task.created': 'Created a task',
  'task.changed': 'Changed a task', 'task.moved': 'Moved a task', 'task.deleted': 'Deleted a task',
  'client.exit_started': 'Started the client’s exit', 'client.exit_cancelled': 'Called off the client’s exit', 'client.exit_closed': 'Closed the client’s exit',
  'contract.added': 'Added a signed contract', 'contract.removed': 'Deleted a contract',
  'design.uploaded': 'Uploaded a design', 'pin.resolved': 'Marked a design note done', 'pin.reopened': 'Reopened a design note',
  'reference.added': 'Added reference files', 'reference.removed': 'Removed a reference file', 'source.added': 'Added a source file', 'source.removed': 'Removed a source file',
  'password.changed': 'Changed their password', 'mail.domain_added': 'Added a mail domain', 'mail.domain_removed': 'Removed a mail domain',
  'mail.box_added': 'Added a mail address', 'mail.box_changed': 'Changed a mailbox', 'mail.address_added': 'Added a mail alias',
  'mail.address_removed': 'Removed a mail alias', 'mail.password_reset': 'Reset a mail password',
  'person.access_ended': 'Access ended', 'staff.added': 'Added a staff record', 'staff.changed': 'Changed job details', 'staff.details_changed': 'Changed personal details',
  'staff.document_added': 'Added a staff document', 'staff.document_removed': 'Removed a staff document', 'staff.leaving': 'Set a last working day', 'staff.leaving_cancelled': 'Cancelled a leaving date',
  'salary.proposed': 'Proposed a salary', 'salary.approved': 'Approved a salary', 'policy.added': 'Published a policy', 'policy.retired': 'Withdrew a policy', 'policy.signed': 'Signed a policy',
  'hr.settings_changed': 'Changed HR settings', 'attendance.corrected': 'Corrected attendance', 'leave.approved': 'Approved leave', 'leave.refused': 'Refused leave',
  'payroll.adjusted': 'Changed a pay adjustment', 'payroll.finished': 'Finished payroll', 'payroll.reopened': 'Reopened payroll', 'payroll.downloaded': 'Downloaded a payroll file',
  'job.opened': 'Opened a job', 'appraisal.started': 'Started an appraisal cycle', 'appraisal.reviewed': 'Wrote an appraisal',
  'invoice.added': 'Added an invoice', 'invoice.changed': 'Corrected an invoice', 'invoice.paid': 'Marked an invoice paid',
  'invoice.payment_undone': 'Undid an invoice payment', 'invoice.cancelled': 'Cancelled an invoice', 'file.downloaded': 'Downloaded a final file',
  'design.viewed': 'Viewed a design in the portal', 'contact.added': 'Added a client login', 'contact.removed': 'Removed a client login',
};

export function activityLabel({ type, detail }: ActivityDto) {
  const to = STATUS_LABELS[detail.to as Status];
  return type === 'task.moved' && to ? `Moved to ${/^[A-Z]{2}/.test(to) ? to : to.toLowerCase()}` : (LABELS[type] ?? type);
}

export function activityAbout({ detail: d }: ActivityDto) {
  return [d.title ?? d.name ?? d.client ?? d.team, d.number, d.month && monthLabel(String(d.month)), d.day && formatDay(String(d.day), { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).map(String).join(', ');
}
