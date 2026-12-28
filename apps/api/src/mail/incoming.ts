import { mkdir, readdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { convert } from 'html-to-text';
import { simpleParser, type AddressObject } from 'mailparser';
import type { MailPerson } from '@workmesh/contracts';

/** Where received mail waits until WorkMesh has saved it. */
export interface IncomingStore {
  list(): Promise<string[]>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  /** Keeps mail that could not be delivered, out of the way. */
  setAside(key: string): Promise<void>;
}

export class FolderStore implements IncomingStore {
  constructor(private readonly dir: string) {}
  list = async () => (await readdir(this.dir)).filter((f) => f.endsWith('.eml')).sort();
  read = (key: string) => readFile(join(this.dir, key));
  remove = (key: string) => rm(join(this.dir, key), { force: true });
  async setAside(key: string) {
    await mkdir(join(this.dir, 'aside'), { recursive: true });
    await rename(join(this.dir, key), join(this.dir, 'aside', key));
  }
}

const PREFIX = 'incoming/';

export class S3Store implements IncomingStore {
  private readonly s3: S3Client;
  constructor(private readonly bucket: string, region: string) {
    this.s3 = new S3Client({ region });
  }
  async list() {
    const { Contents = [] } = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: PREFIX, MaxKeys: 100 }));
    // Amazon leaves this note when the rule is first set up. It is not an email.
    return Contents.flatMap((o) => (o.Key && !o.Key.endsWith('AMAZON_SES_SETUP_NOTIFICATION') && !o.Key.endsWith('/') ? [o.Key] : []));
  }
  async read(key: string) {
    const { Body } = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await Body!.transformToByteArray());
  }
  async remove(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
  async setAside(key: string) {
    await this.s3.send(new CopyObjectCommand({ Bucket: this.bucket, CopySource: `${this.bucket}/${key}`, Key: key.replace(PREFIX, 'aside/') }));
    await this.remove(key);
  }
}

const peopleIn = (field: AddressObject | AddressObject[] | undefined): MailPerson[] =>
  [field ?? []].flat().flatMap((f) => f.value).flatMap((v) => v.group ?? v)
    .flatMap((v) => (v.address ? [{ name: v.name, address: v.address.toLowerCase() }] : []));

export async function parseIncoming(raw: Buffer) {
  const mail = await simpleParser(raw, { skipTextToHtml: true });
  // Amazon adds its own lines at the top. A sender can write the same header further down, so only the first counts.
  const first = (name: string) => mail.headerLines.find((h) => h.key === name)?.line.replace(/\s+/g, ' ') ?? '';
  const to = peopleIn(mail.to);
  const cc = peopleIn(mail.cc);
  const hidden = /\bfor <?([^\s<>;]+@[^\s<>;]+)>?/i.exec(first('received'))?.[1]?.toLowerCase();
  return {
    messageId: mail.messageId ?? null,
    references: [...new Set([mail.references ?? [], mail.inReplyTo ?? []].flat())],
    from: peopleIn(mail.from)[0] ?? { name: '', address: 'unknown' },
    to, cc,
    recipients: [...new Set([...to, ...cc].map((p) => p.address).concat(hidden ?? []))],
    subject: mail.subject ?? '',
    text: mail.text ?? (mail.html ? convert(mail.html, { wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }] }) : ''),
    html: mail.html || null,
    files: mail.attachments.filter((a) => !a.related).map((a) => ({ name: a.filename ?? 'attachment', type: a.contentType, content: a.content })),
    isSpam: / FAIL\b/.test(first('x-ses-spam-verdict')),
    hasVirus: / FAIL\b/.test(first('x-ses-virus-verdict')),
    isProven: /^authentication-results: amazonses\.com;/i.test(first('authentication-results')) && /\bdmarc=pass\b/i.test(first('authentication-results')),
  };
}
export type Incoming = Awaited<ReturnType<typeof parseIncoming>>;
