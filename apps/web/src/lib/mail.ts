import type { MailAdminDto, MailboxDto, MailFolder, MailMessageDto, MailPerson, ThreadPageDto } from '@workmesh/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './api';

const CHECK_EVERY_MS = 20_000;

export const mailQueries = {
  boxes: queryOptions({ queryKey: ['mail', 'boxes'], queryFn: () => api<MailboxDto[]>('mail/boxes'), refetchInterval: CHECK_EVERY_MS }),
  contacts: queryOptions({ queryKey: ['mail', 'contacts'], queryFn: () => api<MailPerson[]>('mail/contacts'), staleTime: 300_000 }),
  threads: (boxId: string, folder: MailFolder, q: string, page: number) =>
    queryOptions({
      queryKey: ['mail', 'threads', boxId, folder, q, page], refetchInterval: CHECK_EVERY_MS,
      queryFn: () => api<ThreadPageDto>(`mail/boxes/${boxId}/threads?${new URLSearchParams({ folder, q, page: String(page) })}`),
    }),
  thread: (boxId: string, id: string) =>
    queryOptions({ queryKey: ['mail', 'thread', boxId, id], queryFn: () => api<MailMessageDto[]>(`mail/boxes/${boxId}/threads/${id}`), refetchInterval: CHECK_EVERY_MS }),
  admin: queryOptions({ queryKey: ['mail', 'admin'], queryFn: () => api<MailAdminDto>('mail/admin') }),
};

export const who = (p: MailPerson) => p.name || p.address;

export interface Draft { from: string; to: string; cc: string; bcc: string; subject: string; text: string; replyTo: string | null; files: MailMessageDto['files'] }

const prefixed = (prefix: 'Re' | 'Fwd', subject: string) => (new RegExp(`^${prefix}:`, 'i').test(subject) ? subject : `${prefix}: ${subject}`);

export function draftFrom(kind: 'new' | 'reply' | 'all' | 'forward', box: MailboxDto, message?: MailMessageDto): Draft {
  const signature = box.signature ? `\n\n${box.signature}` : '';
  const mine = [box.address, ...box.aliases];
  const from = mine.find((address) => (message?.outgoing ? message.from.address === address : [...(message?.to ?? []), ...(message?.cc ?? [])].some((p) => p.address === address))) ?? box.address;
  const empty = { from, to: '', cc: '', bcc: '', subject: '', text: signature, replyTo: null, files: [] };
  if (!message) return empty;
  const when = new Date(message.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const quoted = `\n\nOn ${when}, ${who(message.from)} wrote:\n${message.text.replace(/^/gm, '> ')}`;
  if (kind === 'forward') return { ...empty, subject: prefixed('Fwd', message.subject), text: `${signature}${quoted}`, files: message.files };
  const to = message.outgoing ? message.to : [message.from];
  const others = [...(message.outgoing ? [] : message.to), ...message.cc].filter((p) => !mine.includes(p.address) && !to.some((t) => t.address === p.address));
  return {
    ...empty, to: to.map((p) => p.address).join(', '), cc: kind === 'all' ? others.map((p) => p.address).join(', ') : '',
    subject: prefixed('Re', message.subject), text: `${signature}${quoted}`, replyTo: message.id,
  };
}
