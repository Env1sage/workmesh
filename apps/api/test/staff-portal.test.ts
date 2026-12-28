import 'reflect-metadata';
import { readdir } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { addDays, type ClientDetailDto, type DashboardDto, type DiscussionDto, type ReportDto, type Responsibility, type Role, type TaskDetailDto } from '@workmesh/contracts';
import { strFromU8, unzipSync } from 'fflate';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AlertsService } from '../src/alerts/alerts.service.js';
import { AppModule } from '../src/app.module.js';
import { Mailer } from '../src/auth/mailer.js';
import { Db } from '../src/common/db.js';
import { agencyToday } from '../src/months/months.service.js';

const ORIGIN = 'http://localhost:3200';
const MONTH = '2027-01';
let app: INestApplication;
let db: Db;
let token = '';
let letters: { to: string; subject: string; text: string }[] = [];
const ids: Record<string, string> = {};
const cookies: Record<string, string> = {};

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
const call = (who: string, method: Method, path: string, body?: object) =>
  request(app.getHttpServer())[method](`/${path}`).set('origin', ORIGIN).set('cookie', cookies[who]!).send(body);
const task = async (body: object = {}) =>
  (await call('am', 'post', 'tasks', { listId: ids.design, title: 'Post', assigneeIds: [ids.maker], ...body }).expect(201)).body.id as string;
const detail = async (id: string, who = 'am') => (await call(who, 'get', `tasks/${id}`).expect(200)).body as TaskDetailDto;
const move = (who: string, id: string, status: string, note = '') => call(who, 'post', `tasks/${id}/moves`, { status, note });
const inbox = async () => {
  letters = [];
  await app.get(AlertsService).sendPending();
  return letters;
};
const mailTo = async (who: string) => (await inbox()).filter((l) => l.to === `${who}@agency.test`);

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Mailer)
    .useValue({
      sendSignInLink: async (_: string, url: string) => { token = url.split('#')[1]!; },
      send: async (to: string, subject: string, text: string) => void letters.push({ to, subject, text }),
    })
    .compile();
  app = module.createNestApplication();
  await app.init();
  db = app.get(Db);
  const roles: Record<string, Role> = {
    founder: 'founder', lead: 'head', am: 'employee', maker: 'employee', senior: 'employee', stranger: 'employee', intern: 'intern', trainee: 'intern',
  };
  for (const [name, role] of Object.entries(roles)) ids[name] = (await db.person.create({ data: { name, role, email: `${name}@agency.test` } })).id;
  await db.team.create({ data: { name: 'Founders', isFounders: true, position: 0, members: { create: { personId: ids.founder! } } } });
  await db.team.create({
    data: { name: 'Design', position: 1, members: { create: [{ personId: ids.lead!, isHead: true }, { personId: ids.maker! }, { personId: ids.intern! }] } },
  });
  const team: [string, Responsibility][] = [['am', 'servicing'], ['maker', 'design'], ['senior', 'design'], ['intern', 'design'], ['trainee', 'design']];
  const client = await db.client.create({
    data: {
      name: 'Acme', code: 'ACME', position: 1,
      assignments: { create: team.map(([name, responsibility]) => ({ personId: ids[name]!, responsibility })) },
      deliverables: { create: { name: 'Post', kind: 'post', quantity: 8, position: 0 } },
      folders: { create: { month: MONTH, plannedAt: new Date(), lists: { create: { name: 'Design', workflow: 'publishing', position: 0 } } } },
    },
    include: { folders: { include: { lists: true } } },
  });
  ids.client = client.id;
  ids.design = client.folders[0]!.lists[0]!.id;
  const other = await db.client.create({ data: { name: 'Zenith', code: 'ZEN', position: 2 } });
  ids.other = other.id;
  for (const name of Object.keys(roles)) {
    token = '';
    await request(app.getHttpServer()).post('/auth/links').set('origin', ORIGIN).send({ email: `${name}@agency.test` }).expect(202);
    await vi.waitUntil(() => token);
    const response = await request(app.getHttpServer()).post('/auth/sessions').set('origin', ORIGIN).send({ token }).expect(201);
    cookies[name] = String(response.headers['set-cookie']).split(';')[0]!;
  }
});
afterAll(() => app.close());

describe('drive folder', () => {
  const driveUrl = 'https://drive.google.com/drive/folders/abc';
  const seen = async (who: string) => ((await call(who, 'get', `clients/${ids.client}`).expect(200)).body as ClientDetailDto).driveUrl;
  it('is_linked_by_the_account_manager', async () => {
    await call('am', 'patch', `clients/${ids.client}`, { driveUrl }).expect(204);
    expect(await seen('maker')).toBe(driveUrl);
  });
  it('is_hidden_from_interns', async () => expect(await seen('intern')).toBeNull());
  it('cannot_be_changed_by_a_designer', () => call('maker', 'patch', `clients/${ids.client}`, { driveUrl: null }).expect(403));
  it('must_be_on_google_drive', () => call('am', 'patch', `clients/${ids.client}`, { driveUrl: 'https://evil.test/x' }).expect(400));
});

describe('reference files', () => {
  const attach = (who: string, id: string, name = 'brief.pdf', content = '<script>1</script>') =>
    request(app.getHttpServer()).post(`/tasks/${id}/references`).set('origin', ORIGIN).set('cookie', cookies[who]!).attach('files', Buffer.from(content), name);
  const stored = () => readdir(process.env.UPLOAD_DIR!);

  it('are_listed_with_their_name_and_size', async () => {
    const id = await task();
    await attach('maker', id, 'दिवाली brief.pdf').expect(201);
    expect((await detail(id)).references).toMatchObject([{ name: 'दिवाली brief.pdf', size: 18, by: { name: 'maker' } }]);
  });
  it('always_download_instead_of_opening_in_the_browser', async () => {
    const id = await task();
    await attach('am', id, 'page.html').expect(201);
    const [file] = (await detail(id)).references;
    const response = await call('maker', 'get', `references/${file!.id}`).expect(200).expect('content-type', 'application/octet-stream');
    expect([response.headers['content-disposition'], response.headers['x-content-type-options']]).toEqual([expect.stringMatching(/^attachment; filename="?page\.html/), 'nosniff']);
  });
  it('are_hidden_from_people_who_cannot_see_the_task', async () => {
    const id = await task();
    await attach('am', id).expect(201);
    const [file] = (await detail(id)).references;
    for (const who of ['stranger', 'intern']) await call(who, 'get', `references/${file!.id}`).expect(404);
  });
  it('keep_nothing_from_someone_who_may_not_add_them', async () => {
    const id = await task();
    const before = await stored();
    await attach('senior', id).expect(403);
    expect(await stored()).toEqual(before);
  });
  it('can_be_removed_by_whoever_added_them', async () => {
    const id = await task();
    await attach('maker', id).expect(201);
    const [file] = (await detail(id)).references;
    await call('senior', 'delete', `references/${file!.id}`).expect(403);
    await call('maker', 'delete', `references/${file!.id}`).expect(204);
    expect([(await detail(id)).references, (await stored()).includes(file!.id)]).toEqual([[], false]);
  });
});

describe('mentions', () => {
  const comment = (who: string, id: string, body: string) => call(who, 'post', `tasks/${id}/comments`, { body }).expect(201);
  it('email_the_person_with_a_link_to_the_task', async () => {
    const id = await task();
    await inbox();
    await comment('maker', id, 'Is this right @senior?');
    const sent = await inbox();
    expect(sent.map((l) => l.to)).toEqual(['senior@agency.test']);
    expect(sent[0]!.text).toContain(`/?task=${id}`);
  });
  it('never_reach_someone_who_cannot_see_the_task', async () => {
    const id = await task();
    await inbox();
    await comment('maker', id, '@stranger @intern look');
    expect(await inbox()).toEqual([]);
  });
  it('offer_only_people_who_can_see_the_task', async () => {
    const id = await task({ assigneeIds: [ids.intern] });
    expect((await detail(id)).mentionable.map((p) => p.name)).toEqual(['am', 'founder', 'intern', 'lead', 'maker', 'senior']);
  });
  it('work_in_the_note_that_asks_for_changes', async () => {
    const id = await task();
    await move('maker', id, 'in_progress').expect(204);
    await move('maker', id, 'account_review').expect(204);
    await inbox();
    await move('am', id, 'in_progress', '@senior please help').expect(204);
    expect((await inbox()).map((l) => l.to).sort()).toEqual(['maker@agency.test', 'senior@agency.test']);
  });
});

describe('client discussion', () => {
  const path = () => `clients/${ids.client}/messages`;
  const read = async (who: string) => (await call(who, 'get', path()).expect(200)).body as DiscussionDto;
  it('is_shared_by_the_client_team', async () => {
    await call('am', 'post', path(), { body: 'Client prefers blue' }).expect(201);
    expect((await read('maker')).messages).toMatchObject([{ body: 'Client prefers blue', author: { name: 'am' } }]);
  });
  it('is_hidden_from_other_staff_and_interns', async () => {
    await call('stranger', 'get', path()).expect(404);
    await call('intern', 'get', path()).expect(403);
    await call('intern', 'post', path(), { body: 'Hi' }).expect(403);
  });
  it('emails_only_the_people_mentioned', async () => {
    await inbox();
    await call('am', 'post', path(), { body: '@maker see this, @intern too' }).expect(201);
    const sent = await inbox();
    expect(sent.map((l) => l.to)).toEqual(['maker@agency.test']);
    expect(sent[0]!.text).toContain(`/c/${ids.client}`);
  });
  it('sends_nothing_to_someone_removed_since', async () => {
    await call('am', 'post', path(), { body: '@senior see this' }).expect(201);
    await db.assignment.deleteMany({ where: { personId: ids.senior } });
    const sent = await inbox();
    await db.assignment.create({ data: { personId: ids.senior!, clientId: ids.client!, responsibility: 'design' } });
    expect(sent).toEqual([]);
  });
});

describe('senior review', () => {
  const internTask = (body: object = {}) => task({ assigneeIds: [ids.intern], reviewerId: ids.senior, ...body });
  const submitted = async () => {
    const id = await internTask();
    await move('intern', id, 'in_progress').expect(204);
    await inbox();
    await move('intern', id, 'senior_review').expect(204);
    return id;
  };
  it('stops_an_intern_going_straight_to_the_account_manager', async () => {
    const id = await internTask();
    await move('intern', id, 'in_progress').expect(204);
    await move('intern', id, 'account_review').expect(403);
  });
  it('tells_the_senior_first_and_the_account_manager_after', async () => {
    const id = await submitted();
    expect((await inbox()).map((l) => l.to)).toEqual(['senior@agency.test']);
    await move('senior', id, 'account_review').expect(204);
    expect((await inbox()).map((l) => l.to)).toEqual(['am@agency.test']);
  });
  it('lets_the_senior_send_it_back_with_a_reason', async () => {
    const id = await submitted();
    await move('senior', id, 'in_progress').expect(400);
    await move('senior', id, 'in_progress', 'Fix the logo').expect(204);
    expect((await mailTo('intern'))[0]!.subject).toContain('Changes requested');
  });
  it('shows_on_the_seniors_dashboard', async () => {
    const id = await submitted();
    const { reviews } = (await call('senior', 'get', 'dashboard').expect(200)).body as DashboardDto;
    expect(reviews.tasks.map((t) => t.id)).toContain(id);
  });
  it('needs_a_senior_from_the_client_team_who_is_not_doing_the_work', async () => {
    const make = (reviewer: string, assignee = 'intern') =>
      call('am', 'post', 'tasks', { listId: ids.design, title: 'X', assigneeIds: [ids[assignee]], reviewerId: ids[reviewer] });
    for (const reviewer of ['stranger', 'trainee']) await make(reviewer).expect(409);
    await make('senior', 'senior').expect(409);
    const id = await internTask();
    await call('am', 'patch', `tasks/${id}`, { assigneeIds: [ids.senior] }).expect(409);
  });
  it('cannot_be_switched_off_while_waiting', async () => {
    const id = await submitted();
    await call('am', 'patch', `tasks/${id}`, { reviewerId: null }).expect(409);
  });
  it('tells_a_new_senior_about_work_already_waiting', async () => {
    const id = await submitted();
    await inbox();
    await call('am', 'patch', `tasks/${id}`, { reviewerId: ids.maker }).expect(204);
    expect((await inbox()).map((l) => l.to)).toEqual(['maker@agency.test']);
  });
});

describe('reports', () => {
  const report = async (who: string, name: string) => (await call(who, 'get', `reports/${name}?month=${MONTH}`).expect(200)).body as ReportDto;
  const row = ({ rows, columns }: ReportDto, first: string) => {
    const found = rows.find((r) => r.cells[0] === first);
    return found && Object.fromEntries(columns.map((c, i) => [c.label, found.cells[i]]));
  };
  beforeAll(async () => {
    await db.task.deleteMany();
    const day = agencyToday();
    const done = await task({ title: 'Done post' });
    await db.task.update({ where: { id: done }, data: { status: 'published' } });
    await task({ title: '=Late, "post"', dueDate: addDays(day, -3) });
    await task({ title: 'Free post', assigneeIds: [] });
    const reviewed = await task({ title: 'Reviewed post' });
    await move('maker', reviewed, 'in_progress').expect(204);
    await move('maker', reviewed, 'account_review').expect(204);
    for (const [to, days] of [['in_progress', 3], ['account_review', 2]] as const) {
      await db.activity.updateMany({
        where: { taskId: reviewed, detail: { path: ['to'], equals: to } }, data: { at: new Date(Date.now() - days * 86_400_000) },
      });
    }
    ids.reviewed = reviewed;
  });

  it('are_only_for_founders_and_heads', async () => {
    for (const who of ['am', 'maker', 'intern']) await call(who, 'get', `reports/clients?month=${MONTH}`).expect(403);
  });
  it('count_each_clients_work_for_the_month', async () =>
    expect(row(await report('founder', 'clients'), 'Acme')).toEqual({ Client: 'Acme', Tasks: 4, Finished: 1, Open: 3, 'Waiting for approval': 1, Overdue: 1 }));
  it('count_each_persons_work_and_what_nobody_has', async () => {
    const people = await report('founder', 'people');
    expect([row(people, 'maker')!.Tasks, row(people, 'Nobody assigned')!.Tasks]).toEqual([3, 1]);
  });
  it('show_a_head_only_their_own_people_and_clients', async () => {
    expect((await report('lead', 'people')).rows.map((r) => r.cells[0])).toEqual(['intern', 'lead', 'maker', 'Nobody assigned']);
    expect((await report('lead', 'clients')).rows.map((r) => r.cells[0])).toEqual(['Acme']);
  });
  it('list_overdue_work_with_days_late', async () =>
    expect(row(await report('founder', 'overdue'), '=Late, "post"')).toMatchObject({ Client: 'Acme', 'Assigned to': 'maker', 'Days late': 3 }));
  it('measure_how_long_an_approval_has_waited', async () =>
    expect(row(await report('founder', 'approvals'), 'Reviewed post')).toMatchObject({ Approval: 'AM approval', Answered: null, 'Days waited': 2 }));
  it('stop_the_clock_when_the_approval_is_answered', async () => {
    await move('am', ids.reviewed!, 'client_review').expect(204);
    const { rows } = await report('founder', 'approvals');
    expect(rows.map((r) => r.cells.slice(2)).filter(([stage]) => stage === 'AM approval')).toEqual([['AM approval', expect.any(String), agencyToday(), 2]]);
  });
  it('compare_deliverables_with_what_was_agreed', async () =>
    expect(row(await report('founder', 'deliverables'), 'Acme')).toEqual({
      Client: 'Acme', Work: 'Design', 'Agreed per month': 8, 'In the calendar': 4, Approved: 1, Published: 1,
    }));
  it('show_workload_as_it_is_now', async () => expect(row(await report('founder', 'workload'), 'maker')).toMatchObject({ 'Open tasks': 2, Overdue: 1 }));
  it('download_as_csv_without_running_formulas', async () => {
    const { text, headers } = await call('founder', 'get', `reports/overdue/file?format=csv&month=${MONTH}`).expect(200);
    expect(headers['content-disposition']).toMatch(/attachment; filename=".*\.csv"/);
    expect(text).toContain(`"'=Late, ""post"""`);
  });
  it('download_as_excel', async () => {
    const { body } = await call('founder', 'get', `reports/overdue/file?format=xlsx&month=${MONTH}`).responseType('blob').expect(200);
    const sheet = strFromU8(unzipSync(new Uint8Array(body as Buffer))['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('=Late, &quot;post&quot;');
  });
  it('refuse_downloads_to_other_staff', () => call('maker', 'get', `reports/clients/file?format=csv&month=${MONTH}`).expect(403));
  it('refuse_an_unknown_report', () => call('founder', 'get', `reports/salaries?month=${MONTH}`).expect(400));
});
