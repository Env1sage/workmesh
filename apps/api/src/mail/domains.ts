import { Resolver } from 'node:dns/promises';
import { CreateEmailIdentityCommand, GetEmailIdentityCommand, PutEmailIdentityMailFromAttributesCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import type { MailRecord } from '@workmesh/contracts';
import { env } from '../common/env.js';

const region = env.AWS_REGION ?? 'ap-south-1';
const ses = env.AWS_REGION ? new SESv2Client({ region }) : null;
export const sesConnected = ses !== null;

/** Registers the domain with Amazon and returns the DKIM names it wants to see in DNS. */
export async function registerDomain(name: string): Promise<string[]> {
  if (!ses) return [];
  const existing = await ses.send(new GetEmailIdentityCommand({ EmailIdentity: name })).catch((error: Error) => {
    if (error.name === 'NotFoundException') return null;
    throw error;
  });
  const identity = existing ?? (await ses.send(new CreateEmailIdentityCommand({ EmailIdentity: name })));
  await ses.send(new PutEmailIdentityMailFromAttributesCommand({ EmailIdentity: name, MailFromDomain: `bounce.${name}`, BehaviorOnMxFailure: 'USE_DEFAULT_VALUE' }));
  return identity.DkimAttributes?.Tokens ?? [];
}

export function recordsFor(name: string, dkimTokens: string[]): Omit<MailRecord, 'ok'>[] {
  return [
    ...dkimTokens.map((t) => ({ type: 'CNAME' as const, host: `${t}._domainkey.${name}`, value: `${t}.dkim.amazonses.com`, purpose: 'Signs our mail so others trust it (DKIM)' })),
    { type: 'MX', host: `bounce.${name}`, value: `10 feedback-smtp.${region}.amazonses.com`, purpose: 'Brings back undelivered mail' },
    { type: 'TXT', host: `bounce.${name}`, value: 'v=spf1 include:amazonses.com ~all', purpose: 'Says Amazon may send for us (SPF)' },
    { type: 'TXT', host: `_dmarc.${name}`, value: 'v=DMARC1; p=quarantine; adkim=r; aspf=r', purpose: 'Tells others to distrust fakes (DMARC)' },
    { type: 'MX', host: name, value: `10 inbound-smtp.${region}.amazonaws.com`, purpose: 'Brings mail to WorkMesh. Change this last.' },
  ];
}

const same = (a: string, b: string) => a.replace(/\.$/, '').toLowerCase() === b.replace(/\.$/, '').toLowerCase();

/** Looks each record up in public DNS. */
export async function findRecords(records: Omit<MailRecord, 'ok'>[]) {
  const dns = new Resolver({ timeout: 4000, tries: 2 });
  const lookUp = async ({ type, host, value }: Omit<MailRecord, 'ok'>) => {
    if (type === 'CNAME') return (await dns.resolveCname(host)).some((v) => same(v, value));
    if (type === 'MX') return (await dns.resolveMx(host)).some((v) => same(v.exchange, value.split(' ')[1]!));
    const texts = (await dns.resolveTxt(host)).map((parts) => parts.join(''));
    return texts.some((t) => (value.startsWith('v=DMARC1') ? /^v=DMARC1\s*;/i.test(t) : /^v=spf1 /i.test(t) && t.includes('include:amazonses.com')));
  };
  return Promise.all(records.map((r) => lookUp(r).catch(() => false)));
}
