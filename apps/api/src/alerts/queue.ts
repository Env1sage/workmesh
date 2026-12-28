import { seesOnlyAssignedTasks, type Status } from '@workmesh/contracts';
import type { Tx } from '../common/db.js';
import type { AlertKind } from '../generated/prisma/enums.js';

export function moveAlert(from: Status, to: Status): AlertKind | null {
  if (to === 'senior_review') return 'senior_review';
  if (to === 'account_review') return 'review';
  if (to === 'in_progress') return from === 'todo' ? null : 'changes';
  if (from === 'account_review' || from === 'client_review') return 'approved';
  return null;
}

/** Alerts are saved with the change that caused them, then emailed together by AlertsService. */
export const queueAlerts = (tx: Tx, kind: AlertKind, actorId: string | null, to: { personId: string; taskId?: string; clientId?: string }[]) =>
  tx.alert.createMany({ data: to.filter((t) => t.personId !== actorId).map((t) => ({ ...t, kind })) });

export async function contactIds(tx: Tx, clientId: string) {
  return (await tx.person.findMany({ where: { active: true, role: 'client', clientId }, select: { id: true } })).map((p) => p.id);
}

/** The client's account managers, or the founders when it has none. */
export async function approverIds(tx: Tx, clientId: string) {
  const managers = await tx.person.findMany({
    where: { active: true, assignments: { some: { clientId, responsibility: 'servicing' } } },
  });
  const able = managers.filter((m) => !seesOnlyAssignedTasks(m.role) && m.role !== 'client');
  const people = able.length ? able : await tx.person.findMany({ where: { active: true, role: 'founder' } });
  return people.map((p) => p.id);
}
