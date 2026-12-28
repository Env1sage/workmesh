import { z } from 'zod';
import type { PersonRef } from './api.js';
import type { Role } from './roles.js';

export const canManageMail = (role: Role) => role === 'founder' || role === 'it_admin';

export const MAIL_FOLDERS = ['inbox', 'sent', 'archive', 'spam', 'trash'] as const;
export type MailFolder = (typeof MAIL_FOLDERS)[number];
export const MAIL_FOLDER_LABELS: Record<MailFolder, string> = { inbox: 'Inbox', sent: 'Sent', archive: 'Archive', spam: 'Spam', trash: 'Bin' };

export const MAX_MAIL_FILES = 10;
export const MAX_MAIL_MB = 25;
/** Amazon SES accepts at most 50 per email. */
export const MAX_RECIPIENTS = 50;
export const DAILY_RECIPIENTS = 500;
export const MIN_PASSWORD = 12;

const id = z.uuid();
const email = z.email().max(254).transform((v) => v.toLowerCase());
const name = z.string().trim().min(1).max(120);
const local = z.string().trim().toLowerCase().max(64)
  .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/, 'Use letters, digits, dots, dashes and underscores');

export const createDomainSchema = z.object({
  name: z.string().trim().toLowerCase().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'Enter a domain like cranberrydesign.com'),
});
export const mailAddressSchema = z.object({ local, domainId: id });
export const createMailboxSchema = mailAddressSchema.extend({
  name, ownerId: id.nullable().default(null), memberIds: z.array(id).max(50).default([]),
});
export const updateMailboxSchema = z.object({
  name: name.optional(), active: z.boolean().optional(), memberIds: z.array(id).max(50).optional(), shared: z.literal(true).optional(),
});
export const signatureSchema = z.object({ signature: z.string().max(2000) });
export const threadQuerySchema = z.object({
  folder: z.enum(MAIL_FOLDERS).default('inbox'), q: z.string().trim().max(200).default(''), page: z.coerce.number().int().min(0).max(1000).default(0),
});
export const updateThreadSchema = z.object({
  read: z.boolean().optional(), starred: z.boolean().optional(), folder: z.enum(['inbox', 'archive', 'spam', 'trash']).optional(),
});
export const sendMailSchema = z
  .object({
    from: email, to: z.array(email).default([]), cc: z.array(email).default([]), bcc: z.array(email).default([]),
    subject: z.string().trim().max(500).regex(/^[^\r\n]*$/).default(''), text: z.string().max(200_000).default(''), replyTo: id.nullable().default(null),
    /** Files from an email being forwarded. */
    fileIds: z.array(id).max(MAX_MAIL_FILES).default([]),
  })
  .refine((m) => m.to.length + m.cc.length + m.bcc.length > 0, 'Add at least one recipient.')
  .refine((m) => m.to.length + m.cc.length + m.bcc.length <= MAX_RECIPIENTS, `One email can go to ${MAX_RECIPIENTS} people at most.`);

export const passwordSignInSchema = z.object({ address: email, password: z.string().min(1).max(200) });
export const changePasswordSchema = z.object({
  current: z.string().min(1).max(200),
  next: z.string().min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters`).max(200),
});

export interface MailPerson { name: string; address: string }
export interface MailboxDto { id: string; name: string; address: string; aliases: string[]; personal: boolean; unread: number; signature: string }
export interface ThreadDto {
  id: string; subject: string; people: string; snippet: string; at: string; count: number; unread: boolean; starred: boolean;
  hasFiles: boolean; failed: boolean; client: { id: string; code: string; name: string } | null;
}
export interface ThreadPageDto { threads: ThreadDto[]; total: number }
export type MailStatus = 'received' | 'sending' | 'sent' | 'failed';
export interface MailMessageDto {
  id: string; at: string; outgoing: boolean; status: MailStatus; folder: MailFolder; from: MailPerson; to: MailPerson[]; cc: MailPerson[]; bcc: MailPerson[];
  subject: string; text: string; html: string | null; warning: string | null; files: { id: string; name: string; size: number }[];
}
export interface MailRecord { type: 'CNAME' | 'MX' | 'TXT'; host: string; value: string; purpose: string; ok: boolean | null }
export interface MailDomainDto { id: string; name: string; connected: boolean; checkedAt: string | null; records: MailRecord[] }
export interface MailboxAdminDto {
  id: string; name: string; active: boolean; addresses: string[]; owner: (PersonRef & { active: boolean }) | null; members: PersonRef[];
}
export interface MailAdminDto { sending: boolean; receiving: boolean; domains: MailDomainDto[]; mailboxes: MailboxAdminDto[] }
