import 'reflect-metadata';
import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { MailAdminDto, MailboxDto, MailFolder, MailMessageDto, MeDto, Role, ThreadPageDto } from '@workmesh/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const drop = await mkdtemp(join(tmpdir(), 'workmesh-mail-'));
process.env.MAIL_DROP_DIR = drop;
const { AppModule } = await import('../src/app.module.js');
const { Mailer } = await import('../src/auth/mailer.js');
const { Db } = await import('../src/common/db.js');
const { ReceivingService } = await import('../src/mail/receiving.service.js');

const ORIGIN = 'http://localhost:3200';
let app: INestApplication;
let db: InstanceType<typeof Db>;
let token = '';
interface Posted { envelope: { from: string; to: string[] }; subject: string; text: string; inReplyTo?: string; attachments: { filename: string }[]; messageId: string; to: { address: string }[] }
let posted: Posted[] = [];
let refuse = false;
const letters: { to: string; subject: string }[] = [];
const ids: Record<string, string> = {};
const cookies: Record<string, string> = {};
const boxes: Record<string, string> = {};

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
const call = (who: string, method: Method, path: string, body?: object) =>
  request(app.getHttpServer())[method](`/${path}`).set('origin', ORIGIN).set('cookie', cookies[who] ?? '').send(body);
const signIn = (address: string, password: string, cookie = '') =>
  request(app.getHttpServer()).post('/auth/password-sessions').set('origin', ORIGIN).set('cookie', cookie).send({ address, password });
const cookieOf = (response: request.Response) =>
  ([] as string[]).concat(response.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
const admin = async () => (await call('founder', 'get', 'mail/admin').expect(200)).body as MailAdminDto;
const send = (who: string, box: string, message: object, file?: string) => {
  const sent = request(app.getHttpServer()).post(`/mail/boxes/${boxes[box]}/messages`).set('origin', ORIGIN).set('cookie', cookies[who]!)
    .field('message', JSON.stringify({ from: `${box}@agency.example`, ...message }));
  return file ? sent.attach('files', Buffer.from('hello'), file) : sent;
};
const threads = async (who: string, box: string, folder: MailFolder = 'inbox', q = '') =>
  ((await call(who, 'get', `mail/boxes/${boxes[box]}/threads?folder=${folder}&q=${encodeURIComponent(q)}`).expect(200)).body as ThreadPageDto).threads;
const messages = async (who: string, box: string, threadId: string) =>
  (await call(who, 'get', `mail/boxes/${boxes[box]}/threads/${threadId}`).expect(200)).body as MailMessageDto[];
let counter = 0;
const receive = async (lines: string[], body = 'Hello there') => {
  const key = `${++counter}.eml`;
  await writeFile(join(drop, key), [...lines, `Message-ID: <in-${counter}@outside.example>`, 'Content-Type: text/plain; charset=utf-8', '', body].join('\r\n'));
  await app.get(ReceivingService).receiveAll();
  return `<in-${counter}@outside.example>`;
};
const from = 'From: Priya <priya@client.example>';

beforeAll(async () => {
  await mkdir(join(drop, 'aside'), { recursive: true });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Mailer)
    .useValue({
      sendSignInLink: async (_: string, url: string) => { token = url.split('#')[1]!; },
      send: async (to: string, subject: string) => void letters.push({ to, subject }),
      post: async (message: Posted) => { if (refuse) throw Object.assign(new Error('no'), { responseCode: 554 }); posted.push(message); },
    })
    .compile();
  app = module.createNestApplication();
  await app.init();
  db = app.get(Db);
  const roles: Record<string, Role> = { founder: 'founder', tech: 'it_admin', asha: 'employee', ravi: 'employee', nobody: 'employee' };
  for (const [name, role] of Object.entries(roles)) ids[name] = (await db.person.create({ data: { name, role, email: `${name}@home.example` } })).id;
  await db.team.create({ data: { name: 'Founders', isFounders: true, position: 0, members: { create: { personId: ids.founder! } } } });
  const client = await db.client.create({ data: { name: 'Acme', code: 'ACME', position: 1, assignments: { create: { personId: ids.asha!, responsibility: 'servicing' } } } });
  await db.person.create({ data: { name: 'Priya', role: 'client', email: 'priya@client.example', clientId: client.id } });
  for (const name of Object.keys(roles)) {
    token = '';
    await request(app.getHttpServer()).post('/auth/links').set('origin', ORIGIN).send({ email: `${name}@home.example` }).expect(202);
    await vi.waitUntil(() => token);
    cookies[name] = cookieOf(await request(app.getHttpServer()).post('/auth/sessions').set('origin', ORIGIN).send({ token }).expect(201));
  }
  ids.domain = (await call('founder', 'post', 'mail/admin/domains', { name: 'Agency.example' }).expect(201)).body.id;
  for (const [local, owner, members] of [['asha', 'asha', []], ['ravi', 'ravi', []], ['hr', null, ['asha', 'ravi']]] as const) {
    const { body } = await call('founder', 'post', 'mail/admin/boxes', {
      local, domainId: ids.domain, name: local, ownerId: owner && ids[owner], memberIds: members.map((m) => ids[m]),
    }).expect(201);
    boxes[local] = body.id;
    if (body.password) ids[`${local}-password`] = body.password;
  }
});
beforeEach(() => { posted = []; refuse = false; });
afterAll(() => app.close());

describe('mail addresses', () => {
  it('are_managed_by_founders_and_it_admins_only', async () => {
    await call('tech', 'get', 'mail/admin').expect(200);
    await call('asha', 'get', 'mail/admin').expect(403);
    await call('asha', 'post', 'mail/admin/domains', { name: 'evil.example' }).expect(403);
  });
  it('list_the_dns_records_to_add', async () => {
    const [domain] = (await admin()).domains;
    expect(domain).toMatchObject({ name: 'agency.example', connected: false });
    expect(domain!.records.map((r) => r.type)).toEqual(expect.arrayContaining(['MX', 'TXT']));
  });
  it('cannot_be_used_twice', () =>
    call('founder', 'post', 'mail/admin/boxes', { local: 'HR', domainId: ids.domain, name: 'Again', memberIds: [] }).expect(409));
  it('cannot_be_one_that_someone_else_signs_in_with', async () => {
    await db.person.create({ data: { name: 'Second founder', role: 'founder', email: 'owner@agency.example' } });
    const address = { local: 'owner', domainId: ids.domain };
    await call('tech', 'post', 'mail/admin/boxes', { ...address, name: 'Mine', ownerId: ids.tech }).expect(409);
    await call('tech', 'post', `mail/admin/boxes/${boxes.hr}/addresses`, address).expect(409);
  });
  it('can_have_aliases_that_reach_the_same_mailbox', async () => {
    await call('founder', 'post', `mail/admin/boxes/${boxes.hr}/addresses`, { local: 'careers', domainId: ids.domain }).expect(201);
    await receive([from, 'To: careers@agency.example', 'Subject: Job']);
    expect((await threads('asha', 'hr', 'inbox', 'Job')).map((t) => t.subject)).toEqual(['Job']);
  });
  it('keep_the_main_address_when_aliases_are_removed', async () => {
    await call('founder', 'delete', `mail/admin/boxes/${boxes.hr}/addresses/hr@agency.example`).expect(409);
  });
});

describe('password sign-in', () => {
  it('opens_only_the_new_password_screen_until_the_password_is_changed', async () => {
    const cookie = cookieOf(await signIn('asha@agency.example', ids['asha-password']!).expect(201));
    cookies.fresh = cookie;
    expect(((await call('fresh', 'get', 'me').expect(200)).body as MeDto).mustChangePassword).toBe(true);
    await call('fresh', 'get', 'tasks?mine=1').expect(403);
    await call('fresh', 'put', 'me/password', { current: ids['asha-password'], next: 'short' }).expect(400);
    await call('fresh', 'put', 'me/password', { current: 'wrong', next: 'a long new password' }).expect(403);
    await call('fresh', 'put', 'me/password', { current: ids['asha-password'], next: 'a long new password' }).expect(204);
    await call('fresh', 'get', 'tasks?mine=1').expect(200);
  });
  it('signs_out_other_devices_when_the_password_changes', () => call('asha', 'get', 'me').expect(401));
  it('refuses_the_old_password', () => signIn('asha@agency.example', ids['asha-password']!).expect(401));
  it('accepts_an_alias_of_a_personal_mailbox_but_not_a_shared_one', async () => {
    await signIn('hr@agency.example', 'a long new password').expect(401);
    cookies.asha = cookieOf(await signIn('ASHA@agency.example', 'a long new password').expect(201));
  });
  it('stops_after_ten_wrong_guesses_even_with_the_right_password', async () => {
    for (let i = 0; i < 10; i++) await signIn('ravi@agency.example', 'guess').expect(401);
    await signIn('ravi@agency.example', ids['ravi-password']!).expect(429);
    await db.signIn.deleteMany({ where: { address: 'ravi@agency.example' } });
  });
  it('says_the_same_for_an_unknown_address', async () => {
    const [known, unknown] = [await signIn('ravi@agency.example', 'guess'), await signIn('nobody@agency.example', 'guess')];
    expect(unknown.body).toEqual(known.body);
  });
  it('never_stores_the_password_itself', async () => {
    expect(JSON.stringify(await db.credential.findMany())).not.toContain('a long new password');
  });
  it('lets_an_it_admin_reset_an_employee_but_not_a_founder', async () => {
    const box = (await call('founder', 'post', 'mail/admin/boxes', { local: 'boss', domainId: ids.domain, name: 'Boss', ownerId: ids.founder }).expect(201)).body.id;
    boxes.boss = box;
    await call('tech', 'post', `mail/admin/boxes/${box}/password`).expect(403);
    const { body } = await call('tech', 'post', `mail/admin/boxes/${boxes.ravi}/password`).expect(201);
    await signIn('ravi@agency.example', body.password).expect(201);
  });
  it('is_refused_once_the_person_is_inactive', async () => {
    await call('founder', 'patch', `people/${ids.ravi}`, { active: false }).expect(200);
    await signIn('ravi@agency.example', ids['ravi-password']!).expect(401);
    await call('founder', 'patch', `people/${ids.ravi}`, { active: true }).expect(200);
    token = '';
    await request(app.getHttpServer()).post('/auth/links').set('origin', ORIGIN).send({ email: 'ravi@home.example' }).expect(202);
    await vi.waitUntil(() => token);
    cookies.ravi = cookieOf(await request(app.getHttpServer()).post('/auth/sessions').set('origin', ORIGIN).send({ token }).expect(201));
  });
});

describe('sign-in history', () => {
  it('records_failed_attempts_and_new_devices', async () => {
    const history = (await call('tech', 'get', 'sign-ins').expect(200)).body as { ok: boolean; method: string; newDevice: boolean }[];
    expect(history).toEqual(expect.arrayContaining([expect.objectContaining({ ok: false, method: 'password' }), expect.objectContaining({ ok: true, newDevice: true })]));
  });
  it('is_hidden_from_employees', () => call('asha', 'get', 'sign-ins').expect(403));
  it('emails_the_person_when_a_new_device_signs_in', async () => {
    letters.length = 0;
    await signIn('asha@agency.example', 'a long new password').expect(201);
    await vi.waitUntil(() => letters.length);
    expect(letters[0]).toMatchObject({ to: 'asha@home.example', subject: 'New sign-in to WorkMesh' });
  });
  it('knows_a_device_it_has_seen', async () => {
    const first = cookieOf(await signIn('asha@agency.example', 'a long new password').expect(201));
    letters.length = 0;
    await signIn('asha@agency.example', 'a long new password', first).expect(201);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(letters).toEqual([]);
  });
});

describe('mailboxes', () => {
  it('show_a_person_their_own_and_shared_ones', async () => {
    const list = (await call('asha', 'get', 'mail/boxes').expect(200)).body as MailboxDto[];
    expect(list.map((b) => [b.address, b.personal])).toEqual([['asha@agency.example', true], ['hr@agency.example', false]]);
  });
  it('cannot_be_read_by_anyone_else_not_even_a_founder', async () => {
    for (const who of ['ravi', 'founder', 'tech']) await call(who, 'get', `mail/boxes/${boxes.asha}/threads`).expect(404);
  });
  it('of_someone_still_here_cannot_be_turned_into_a_shared_one', () =>
    call('founder', 'patch', `mail/admin/boxes/${boxes.asha}`, { shared: true, memberIds: [ids.founder] }).expect(409));
});

describe('sending', () => {
  it('goes_out_from_the_persons_address', async () => {
    await send('asha', 'asha', { to: ['priya@client.example'], subject: 'Plan', text: 'See attached' }, 'plan.pdf').expect(201);
    expect(posted).toMatchObject([{ envelope: { from: 'asha@agency.example', to: ['priya@client.example'] }, subject: 'Plan', attachments: [{ filename: 'plan.pdf' }] }]);
    expect(await threads('asha', 'asha', 'sent')).toMatchObject([{ subject: 'Plan', hasFiles: true, client: { name: 'Acme' } }]);
  });
  it('cannot_use_someone_elses_address', () => send('asha', 'asha', { from: 'ravi@agency.example', to: ['x@y.example'] }).expect(403));
  it('is_refused_from_a_mailbox_the_person_cannot_open', () => send('asha', 'ravi', { to: ['x@y.example'] }).expect(404));
  it('delivers_mail_between_colleagues_directly', async () => {
    await send('asha', 'asha', { to: ['ravi@agency.example'], subject: 'Lunch', text: 'At one?' }, 'menu.pdf').expect(201);
    expect(posted).toEqual([]);
    const [thread] = await threads('ravi', 'ravi', 'inbox', 'Lunch');
    const [message] = await messages('ravi', 'ravi', thread!.id);
    await call('ravi', 'get', `mail/files/${message!.files[0]!.id}`).expect(200).expect('content-type', 'application/octet-stream');
    await call('founder', 'get', `mail/files/${message!.files[0]!.id}`).expect(404);
  });
  it('forwards_only_files_the_sender_can_open', async () => {
    const [thread] = await threads('asha', 'asha', 'sent', 'Lunch');
    const [message] = await messages('asha', 'asha', thread!.id);
    const fileIds = [message!.files[0]!.id];
    await send('asha', 'asha', { to: ['fwd@y.example'], subject: 'Fwd', fileIds }).expect(201);
    await send('founder', 'boss', { to: ['fwd@y.example'], subject: 'Fwd', fileIds }).expect(201);
    expect(posted.map((p) => p.attachments.length)).toEqual([1, 0]);
  });
  it('hides_bcc_from_the_other_recipients', async () => {
    await send('asha', 'asha', { to: ['ravi@agency.example'], bcc: ['hidden@y.example'], subject: 'Secret', text: '.' }).expect(201);
    expect(posted[0]!.envelope.to).toEqual(['hidden@y.example']);
    const [thread] = await threads('ravi', 'ravi', 'inbox', 'Secret');
    expect((await messages('ravi', 'ravi', thread!.id))[0]!.bcc).toEqual([]);
  });
  it('can_be_tried_again_after_the_mail_server_refuses', async () => {
    refuse = true;
    const { body } = await send('asha', 'asha', { to: ['late@y.example'], subject: 'Retry', text: '.' }).expect(201);
    expect(body.status).toBe('failed');
    refuse = false;
    expect((await call('asha', 'post', `mail/messages/${body.id}/retry`).expect(201)).body.status).toBe('sent');
    await call('asha', 'post', `mail/messages/${body.id}/retry`).expect(409);
  });
  it('stops_at_the_daily_limit', async () => {
    const many = Array.from({ length: 50 }, (_, i) => `p${i}@y.example`);
    await db.mailMessage.updateMany({ where: { mailboxId: boxes.hr }, data: { outgoing: false } });
    for (let i = 0; i < 10; i++) await send('asha', 'hr', { to: many, subject: `Bulk ${i}` }).expect(201);
    await send('asha', 'hr', { to: ['one@y.example'], subject: 'Too many' }).expect(429);
  });
});

describe('receiving', () => {
  it('threads_a_reply_with_the_email_it_answers', async () => {
    await send('asha', 'asha', { to: ['priya@client.example'], subject: 'Question', text: 'Ready?' }).expect(201);
    await receive([from, 'To: asha@agency.example', 'Subject: Re: Question', `In-Reply-To: ${posted[0]!.messageId}`], 'Yes');
    const [thread] = await threads('asha', 'asha', 'inbox', 'Question');
    expect(thread).toMatchObject({ count: 2, unread: true, client: { code: 'ACME' } });
    const [, reply] = await messages('asha', 'asha', thread!.id);
    posted = [];
    await send('asha', 'asha', { to: ['priya@client.example'], subject: 'Re: Question', text: 'Good', replyTo: reply!.id }).expect(201);
    expect(posted[0]!.inReplyTo).toMatch(/^<in-\d+@outside\.example>$/);
  });
  it('clears_mail_from_the_store_once_saved', async () => {
    await receive([from, 'To: asha@agency.example', 'Subject: Stored']);
    expect((await readdir(drop)).filter((f) => f.endsWith('.eml'))).toEqual([]);
  });
  it('does_not_save_the_same_email_twice', async () => {
    const lines = [from, 'To: asha@agency.example', 'Subject: Twice', 'Message-ID: <same@outside.example>', '', 'x'].join('\r\n');
    for (const key of ['a.eml', 'b.eml']) await writeFile(join(drop, key), lines);
    await app.get(ReceivingService).receiveAll();
    expect(await threads('asha', 'asha', 'inbox', 'Twice')).toMatchObject([{ count: 1 }]);
  });
  it('finds_a_hidden_recipient_from_the_delivery_line', async () => {
    await receive(['Received: from x by inbound-smtp.example with SMTP id 1 for ravi@agency.example; Mon, 28 Dec 2026 10:00:00 +0000', from, 'To: list@outside.example', 'Subject: Bcc']);
    expect(await threads('ravi', 'ravi', 'inbox', 'Bcc')).toHaveLength(1);
  });
  it('puts_mail_flagged_as_spam_in_the_spam_folder', async () => {
    await receive(['X-SES-Spam-Verdict: FAIL', from, 'To: asha@agency.example', 'Subject: Win', 'X-SES-Spam-Verdict: PASS']);
    expect(await threads('asha', 'asha', 'spam', 'Win')).toHaveLength(1);
  });
  it('removes_attachments_when_a_virus_is_found', async () => {
    await writeFile(join(drop, 'virus.eml'), [
      'X-SES-Virus-Verdict: FAIL', from, 'To: asha@agency.example', 'Subject: Invoice attached', 'Message-ID: <virus@outside.example>',
      'Content-Type: multipart/mixed; boundary=x', '', '--x', 'Content-Type: application/zip; name=a.zip', 'Content-Disposition: attachment; filename=a.zip', '', 'bad', '--x--',
    ].join('\r\n'));
    await app.get(ReceivingService).receiveAll();
    const [thread] = await threads('asha', 'asha', 'spam', 'Invoice attached');
    expect(await messages('asha', 'asha', thread!.id)).toMatchObject([{ files: [], warning: expect.stringContaining('virus') }]);
  });
  it('treats_outsiders_using_our_own_domain_as_spam', async () => {
    await receive(['From: Boss <boss@agency.example>', 'To: asha@agency.example', 'Subject: Urgent payment']);
    expect(await threads('asha', 'asha', 'inbox', 'Urgent payment')).toEqual([]);
    expect(await threads('asha', 'asha', 'spam', 'Urgent payment')).toHaveLength(1);
  });
  it('makes_readable_text_from_mail_that_only_has_html', async () => {
    const body = '<p>Hi team</p><script>x()</script><p>Use the new logo</p>';
    await writeFile(join(drop, 'html.eml'), [
      from, 'To: asha@agency.example', 'Subject: Html only', 'Message-ID: <html@outside.example>', 'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary=x', '', '--x', 'Content-Type: text/html', '', body, '--x--',
    ].join('\r\n'));
    await app.get(ReceivingService).receiveAll();
    const [thread] = await threads('asha', 'asha', 'inbox', 'new logo');
    expect((await messages('asha', 'asha', thread!.id))[0]!.text).toBe('Hi team\n\nUse the new logo');
  });
  it('sets_mail_for_unknown_addresses_aside', async () => {
    await receive([from, 'To: missing@agency.example', 'Subject: Lost']);
    expect((await readdir(join(drop, 'aside'))).length).toBeGreaterThan(0);
  });
});

describe('threads', () => {
  it('can_be_read_starred_binned_and_restored', async () => {
    await receive([from, 'To: asha@agency.example', 'Subject: Move me']);
    const [thread] = await threads('asha', 'asha', 'inbox', 'Move me');
    const patch = (body: object) => call('asha', 'patch', `mail/boxes/${boxes.asha}/threads/${thread!.id}`, body).expect(204);
    await patch({ read: true, starred: true, folder: 'trash' });
    expect(await threads('asha', 'asha', 'trash', 'Move me')).toMatchObject([{ unread: false, starred: true }]);
    await patch({ folder: 'inbox' });
    expect(await threads('asha', 'asha', 'inbox', 'Move me')).toHaveLength(1);
  });
  it('are_deleted_for_good_only_from_the_bin', async () => {
    const [thread] = await threads('asha', 'asha', 'inbox', 'Move me');
    await call('asha', 'delete', `mail/boxes/${boxes.asha}/threads/${thread!.id}`).expect(409);
    await call('asha', 'patch', `mail/boxes/${boxes.asha}/threads/${thread!.id}`, { folder: 'trash' }).expect(204);
    await call('asha', 'delete', `mail/boxes/${boxes.asha}/threads/${thread!.id}`).expect(204);
    expect(await threads('asha', 'asha', 'trash', 'Move me')).toEqual([]);
  });
});
