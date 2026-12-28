import 'reflect-metadata';
import { readdir } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { addDays, addMonths, type ClientDetailDto, type DashboardDto, type InvoiceDto, type MeDto, type PortalDto, type Responsibility, type Role, type TaskDetailDto, type TaskDto, type TeamDto } from '@workmesh/contracts';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Mailer } from '../src/auth/mailer.js';
import { Db } from '../src/common/db.js';
import { AlertsService } from '../src/alerts/alerts.service.js';
import { agencyToday, MonthsService } from '../src/months/months.service.js';

const ORIGIN = 'http://localhost:3200';
const mail: { to: string; token: string }[] = [];
const letters: { to: string; subject: string; text: string }[] = [];
let mailBroken = false;
let app: INestApplication;
let db: Db;
const ids: Record<string, string> = {};
const cookies: Record<string, string> = {};

const call = (who: string | null, method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: object) => {
  const req = request(app.getHttpServer())[method](`/${path}`).set('origin', ORIGIN);
  if (who) void req.set('cookie', cookies[who] ?? '');
  return body ? req.send(body) : req;
};

async function linkFor(email: string) {
  const sent = mail.length;
  await call(null, 'post', 'auth/links', { email }).expect(202);
  await vi.waitUntil(() => mail.length === sent + 1);
  return mail.at(-1)!.token;
}

async function signIn(who: string) {
  const response = await call(null, 'post', 'auth/sessions', { token: await linkFor(`${who}@agency.test`) }).expect(201);
  cookies[who] = String(response.headers['set-cookie']).split(';')[0]!;
}

async function newTask(who: string, listId: string, assignee?: string) {
  const response = await call(who, 'post', 'tasks', {
    listId, title: 'Diwali post', assigneeIds: assignee ? [ids[assignee]] : [],
  }).expect(201);
  return response.body.id as string;
}
const move = (who: string, id: string, status: string, note = '') => call(who, 'post', `tasks/${id}/moves`, { status, note });

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Mailer)
    .useValue({
      sendSignInLink: async (to: string, url: string) => void mail.push({ to, token: url.split('#')[1]! }),
      send: async (to: string, subject: string, text: string) => {
        if (mailBroken) throw new Error('mail server down');
        letters.push({ to, subject, text });
      },
    })
    .compile();
  app = module.createNestApplication();
  await app.init();
  db = app.get(Db);

  const founders = await db.team.create({ data: { name: 'Founders', isFounders: true, position: 0 } });
  const design = await db.team.create({ data: { name: 'Design', position: 1 } });
  const roles: Record<string, Role> = {
    founder: 'founder', head: 'head', manager: 'employee', designer: 'employee', outsider: 'employee', intern: 'intern', hr: 'hr',
  };
  for (const [name, role] of Object.entries(roles)) {
    ids[name] = (await db.person.create({ data: { name, role, email: `${name}@agency.test` } })).id;
  }
  await db.teamMember.createMany({
    data: [
      { teamId: founders.id, personId: ids.founder! },
      { teamId: design.id, personId: ids.head!, isHead: true },
      { teamId: design.id, personId: ids.designer! },
    ],
  });
  const team: [string, Responsibility][] = [['manager', 'servicing'], ['designer', 'design'], ['intern', 'design']];
  const client = await db.client.create({
    data: {
      name: 'Acme', code: 'ACME', position: 1,
      assignments: { create: team.map(([name, responsibility]) => ({ personId: ids[name]!, responsibility })) },
      folders: { create: { month: '2027-01', lists: { create: { name: 'Design', workflow: 'publishing', position: 0 } } } },
    },
    include: { folders: { include: { lists: true } } },
  });
  ids.client = client.id;
  ids.list = client.folders[0]!.lists[0]!.id;
  ids.design = design.id;
  ids.founders = founders.id;
  for (const name of Object.keys(roles)) await signIn(name);
});
afterAll(() => app?.close());

describe('sign in', () => {
  it('rejects_a_link_used_twice', async () => {
    const token = await linkFor('outsider@agency.test');
    await call(null, 'post', 'auth/sessions', { token }).expect(201);
    await call(null, 'post', 'auth/sessions', { token }).expect(401);
  });
  it('gives_the_same_answer_for_an_unknown_email', async () => {
    const sent = mail.length;
    await call(null, 'post', 'auth/links', { email: 'nobody@agency.test' }).expect(202);
    expect(mail.length).toBe(sent);
  });
  it('requires_a_session', () => call(null, 'get', 'clients').expect(401));
  it('blocks_changes_from_another_site', () =>
    request(app.getHttpServer()).post('/tasks').set('origin', 'https://evil.test').set('cookie', cookies.founder!).send({}).expect(403));
});

describe('client isolation', () => {
  it('hides_a_client_from_unassigned_staff', () => call('outsider', 'get', `clients/${ids.client}`).expect(404));
  it('hides_its_tasks_from_unassigned_staff', async () => {
    await newTask('manager', ids.list!);
    const { body } = await call('outsider', 'get', `tasks?listId=${ids.list}`).expect(200);
    expect(body).toEqual([]);
  });
  it('lets_a_head_see_their_teams_clients', () => call('head', 'get', `clients/${ids.client}`).expect(200));
  it('shows_an_intern_only_assigned_tasks', async () => {
    const mine = await newTask('manager', ids.list!, 'intern');
    const { body } = await call('intern', 'get', `tasks?listId=${ids.list}`).expect(200);
    expect((body as TaskDto[]).map((t) => t.id)).toEqual([mine]);
  });
  it('hides_a_teammates_task_from_an_intern', async () => {
    const other = await newTask('manager', ids.list!, 'designer');
    await call('intern', 'get', `tasks/${other}`).expect(404);
  });
  it('refuses_a_task_for_someone_outside_the_client_team', () =>
    call('manager', 'post', 'tasks', { listId: ids.list, title: 'x', assigneeIds: [ids.outsider] }).expect(409));
  it('refuses_to_remove_someone_with_open_tasks', () =>
    call('manager', 'put', `clients/${ids.client}/assignments/design`, { personIds: [ids.intern] }).expect(409));
});

describe('approval flow', () => {
  it('runs_from_brief_to_published_with_client_rework', async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    await move('designer', id, 'in_progress').expect(204);
    await move('designer', id, 'account_review').expect(204);
    await move('designer', id, 'client_review').expect(403);
    await move('manager', id, 'ready').expect(403);
    await move('manager', id, 'client_review').expect(204);
    await move('manager', id, 'in_progress').expect(400);
    await move('manager', id, 'in_progress', 'Logo bigger').expect(204);
    await move('designer', id, 'account_review').expect(204);
    await move('manager', id, 'ready').expect(204);
    await move('manager', id, 'scheduled').expect(400);
    await call('manager', 'patch', `tasks/${id}`, { publishDate: '2027-01-20' }).expect(204);
    await move('manager', id, 'scheduled').expect(204);
    await move('manager', id, 'published').expect(204);
    const { body } = await call('designer', 'get', `tasks/${id}`).expect(200);
    const detail = body as TaskDetailDto;
    expect(detail.status).toBe('published');
    expect(detail.comments[0]?.body).toBe('Logo bigger');
    expect(detail.events.filter((e) => e.type === 'task.moved')).toHaveLength(8);
  });
  it('stops_a_designer_editing_the_brief', async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    await call('designer', 'patch', `tasks/${id}`, { dueDate: '2027-02-01' }).expect(403);
  });
  it('rejects_a_due_date_before_the_start', () =>
    call('manager', 'post', 'tasks', { listId: ids.list, title: 'x', startDate: '2027-01-10', dueDate: '2027-01-09' }).expect(400));
});

describe('people and teams', () => {
  it('lists_founders_first', async () => {
    const { body } = await call('designer', 'get', 'teams').expect(200);
    expect((body as TeamDto[])[0]?.name).toBe('Founders');
  });
  it('adds_a_new_founder_to_the_founders_team', async () => {
    const { body } = await call('founder', 'post', 'people', { name: 'Second', role: 'founder' }).expect(201);
    expect(await db.teamMember.count({ where: { teamId: ids.founders!, personId: body.id } })).toBe(1);
  });
  it('stops_hr_creating_a_founder', () => call('hr', 'post', 'people', { name: 'X', role: 'founder' }).expect(403));
  it('stops_hr_naming_a_team_head', () =>
    call('hr', 'put', `teams/${ids.design}/members/${ids.head}`, { isHead: true }).expect(403));
  it('keeps_at_least_one_founder_who_can_sign_in', () =>
    call('founder', 'patch', `people/${ids.founder}`, { role: 'employee' }).expect(409));
  it('ends_sessions_when_someone_is_deactivated', async () => {
    await call('founder', 'patch', `people/${ids.outsider}`, { active: false }).expect(200);
    await call('outsider', 'get', 'me').expect(401);
  });
  it('hides_the_activity_log_from_employees', () => call('designer', 'get', 'activity').expect(403));
});

describe('content calendar', () => {
  const nextMonth = addMonths(agencyToday().slice(0, 7), 1);
  const range = `publishFrom=${nextMonth}-01&publishTo=${nextMonth}-31`;
  const calendar = async (who: string, month = nextMonth) => {
    const last = addDays(`${addMonths(month, 1)}-01`, -1);
    return (await call(who, 'get', `tasks?publishFrom=${month}-01&publishTo=${last}`).expect(200)).body as TaskDto[];
  };
  const laterMonth = addMonths(nextMonth, 1);

  it('lets_the_account_manager_set_monthly_deliverables', () =>
    call('manager', 'put', `clients/${ids.client}/deliverables`, {
      deliverables: [{ name: 'Post', kind: 'post', platform: 'linkedin', quantity: 4 }, { name: 'Blog', kind: 'written', quantity: 1 }],
    }).expect(204));
  it('stops_a_designer_changing_deliverables', () =>
    call('designer', 'put', `clients/${ids.client}/deliverables`, { deliverables: [] }).expect(403));
  it('sets_up_next_month_for_every_client_by_itself', async () => {
    expect(await app.get(MonthsService).planNextMonth()).toBe(1);
    expect((await calendar('manager')).filter((t) => t.platform === 'linkedin')).toHaveLength(4);
  });
  it('never_sets_up_a_month_twice', async () => {
    const before = await db.task.count();
    expect(await app.get(MonthsService).planNextMonth()).toBe(0);
    expect(await db.task.count()).toBe(before);
  });
  it('sets_up_a_month_once_when_asked_twice_at_the_same_time', async () => {
    const results = await Promise.all([1, 2].map(() => call('manager', 'post', 'months', { month: laterMonth }).expect(201)));
    expect(results.map((r) => r.body.planned).sort()).toEqual([0, 1]);
    expect(await calendar('manager', laterMonth)).toHaveLength(5);
  });
  it('gives_every_task_its_own_number', async () => {
    const tasks = await db.task.findMany({ where: { list: { folder: { clientId: ids.client! } } } });
    expect(new Set(tasks.map((t) => t.number)).size).toBe(tasks.length);
  });
  it('plans_nothing_for_a_designer', async () => {
    const { body } = await call('designer', 'post', 'months', { month: addMonths(laterMonth, 1) }).expect(201);
    expect(body.planned).toBe(0);
  });
  it('adds_posts_to_a_month_set_up_before_the_deliverables_were_known', async () => {
    const { body } = await call('founder', 'post', 'clients', { name: 'Newco', code: 'NEW' }).expect(201);
    await app.get(MonthsService).planNextMonth();
    const deliverables = [{ name: 'Post', kind: 'post', quantity: 3 }];
    await call('founder', 'put', `clients/${body.id}/deliverables`, { deliverables }).expect(204);
    expect((await calendar('founder')).filter((t) => t.client.id === body.id)).toHaveLength(3);
  });
  it('refuses_a_month_that_is_over', () => call('manager', 'post', 'months', { month: '2020-01' }).expect(400));
  it('hides_posts_from_unassigned_staff', async () => {
    const id = (await db.person.create({ data: { name: 'loner', role: 'employee', email: 'loner@agency.test' } })).id;
    ids.loner = id;
    await signIn('loner');
    expect((await call('loner', 'get', `tasks?${range.replace('-31', '-28')}`).expect(200)).body).toEqual([]);
  });
  it('moves_the_design_deadline_with_the_post', async () => {
    const post = (await calendar('manager', laterMonth)).find((t) => t.platform === 'linkedin')!;
    const publishDate = addDays(post.publishDate!, 7);
    await call('manager', 'patch', `tasks/${post.id}`, { publishDate }).expect(204);
    const { body } = await call('manager', 'get', `tasks/${post.id}`).expect(200);
    expect(body.dueDate).toBe(addDays(publishDate, -3));
  });
  it('lets_the_designer_attach_a_design_but_not_move_the_post', async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    await call('designer', 'patch', `tasks/${id}`, { designUrl: 'https://drive.google.com/file/d/1' }).expect(204);
    await call('designer', 'patch', `tasks/${id}`, { publishDate: '2027-02-02' }).expect(403);
  });
  it('rejects_a_design_link_that_could_run_code', async () => {
    const id = await newTask('manager', ids.list!);
    await call('manager', 'patch', `tasks/${id}`, { designUrl: 'javascript:alert(1)' }).expect(400);
  });
});

describe('design approvals', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const upload = (who: string, id: string, files: Buffer[] = [PNG]) => {
    const req = request(app.getHttpServer()).post(`/tasks/${id}/designs`).set('origin', ORIGIN).set('cookie', cookies[who] ?? '');
    for (const file of files) void req.attach('files', file, 'design.png');
    return req;
  };
  const detail = async (id: string) => (await call('manager', 'get', `tasks/${id}`).expect(200)).body as TaskDetailDto;
  const pin = (who: string, id: string, fileId: string, x = 0.5) =>
    call(who, 'post', `tasks/${id}/comments`, { body: 'Logo bigger', pin: { fileId, x, y: 0.25 } });
  const stored = () => readdir(process.env.UPLOAD_DIR!);
  const inReview = async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    await upload('designer', id).expect(201);
    await move('designer', id, 'in_progress').expect(204);
    await move('designer', id, 'account_review').expect(204);
    return { id, fileId: (await detail(id)).designs[0]!.files[0]!.id };
  };

  it('keeps_every_version_with_the_newest_first', async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    await upload('designer', id).expect(201);
    await upload('designer', id, [PNG, PNG]).expect(201);
    const { designs } = await detail(id);
    expect(designs.map((d) => [d.version, d.files.length, d.by.name])).toEqual([[2, 2, 'designer'], [1, 1, 'designer']]);
  });
  it('gives_two_uploads_at_the_same_time_different_versions', async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    await Promise.all([upload('designer', id).expect(201), upload('manager', id).expect(201)]);
    expect((await detail(id)).designs.map((d) => d.version)).toEqual([2, 1]);
  });
  it('serves_the_image_to_the_client_team', async () => {
    const { fileId } = await inReview();
    const response = await call('manager', 'get', `designs/${fileId}`).expect(200).expect('content-type', 'image/png');
    expect(response.body).toEqual(PNG);
  });
  it('hides_the_image_from_everyone_else', async () => {
    const { fileId } = await inReview();
    await call('loner', 'get', `designs/${fileId}`).expect(404);
    await call('intern', 'get', `designs/${fileId}`).expect(404);
    await call(null, 'get', `designs/${fileId}`).expect(401);
  });
  it('rejects_a_file_that_only_claims_to_be_an_image', async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    const before = await stored();
    await upload('designer', id, [PNG, Buffer.from('<svg onload="alert(1)"/>')]).expect(400);
    expect((await stored()).sort()).toEqual(before.sort());
  });
  it('rejects_an_empty_upload', async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    await upload('designer', id, []).expect(400);
  });
  it('keeps_nothing_from_someone_who_may_not_upload', async () => {
    const id = await newTask('manager', ids.list!, 'designer');
    const before = await stored();
    await upload('loner', id).expect(404);
    await upload('intern', id).expect(404);
    expect((await stored()).sort()).toEqual(before.sort());
  });
  it('locks_the_design_during_review', async () => {
    const { id } = await inReview();
    await upload('designer', id).expect(403);
    await call('designer', 'patch', `tasks/${id}`, { designUrl: 'https://drive.google.com/file/d/2' }).expect(403);
  });
  it('pins_a_comment_to_a_spot_on_the_design', async () => {
    const { id, fileId } = await inReview();
    await pin('manager', id, fileId).expect(201);
    expect((await detail(id)).comments[0]).toMatchObject({ body: 'Logo bigger', pin: { fileId, x: 0.5, y: 0.25, resolved: false } });
  });
  it('refuses_a_pin_outside_the_design', async () => {
    const { id, fileId } = await inReview();
    await pin('manager', id, fileId, 1.2).expect(400);
  });
  it('refuses_a_pin_on_another_tasks_design', async () => {
    const [mine, other] = [await inReview(), await inReview()];
    await pin('manager', mine.id, other.fileId).expect(400);
  });
  it('lets_the_designer_mark_a_pin_done', async () => {
    const { id, fileId } = await inReview();
    const { body } = await pin('manager', id, fileId).expect(201);
    await call('designer', 'patch', `tasks/${id}/comments/${body.id}`, { resolved: true }).expect(204);
    expect((await detail(id)).comments[0]?.pin?.resolved).toBe(true);
  });
  it('accepts_open_pins_as_the_reason_for_changes', async () => {
    const { id, fileId } = await inReview();
    await move('manager', id, 'in_progress').expect(400);
    await pin('manager', id, fileId).expect(201);
    await move('manager', id, 'in_progress').expect(204);
  });
  it('records_who_approved_which_version', async () => {
    const { id } = await inReview();
    await move('manager', id, 'client_review').expect(204);
    const event = (await detail(id)).events.at(-1)!;
    expect([event.actor?.name, event.detail]).toEqual(['manager', expect.objectContaining({ to: 'client_review', version: 1 })]);
  });
  it('refuses_a_decision_on_a_version_that_was_replaced', async () => {
    const { id, fileId } = await inReview();
    await pin('manager', id, fileId).expect(201);
    await move('manager', id, 'in_progress').expect(204);
    await upload('designer', id).expect(201);
    await move('designer', id, 'account_review').expect(204);
    await call('manager', 'post', `tasks/${id}/moves`, { status: 'client_review', version: 1 }).expect(409);
    await call('manager', 'post', `tasks/${id}/moves`, { status: 'client_review', version: 2 }).expect(204);
  });
});

describe('dashboards and alerts', () => {
  const today = agencyToday();
  const monday = '2027-03-01';
  const people = ['beta_manager', 'beta_designer', 'beta_other'];
  let list = '';
  const task = async (body: object = {}) =>
    (await call('beta_manager', 'post', 'tasks', { listId: list, title: 'Beta post', assigneeIds: [ids.beta_designer], ...body }).expect(201)).body.id as string;
  const board = async (who: string) => (await call(who, 'get', 'dashboard').expect(200)).body as DashboardDto;
  const inbox = async (who: string) => {
    letters.length = 0;
    await app.get(AlertsService).sendPending();
    return letters.filter((l) => l.to === `${who}@agency.test`);
  };
  const digest = async (who: string, day: string) => {
    letters.length = 0;
    await app.get(AlertsService).sendDigests(day);
    return letters.filter((l) => l.to === `${who}@agency.test`);
  };
  const submit = async (id: string) => {
    await move('beta_designer', id, 'in_progress').expect(204);
    await move('beta_designer', id, 'account_review').expect(204);
  };
  const has = (section: { tasks: TaskDto[] }, id: string) => section.tasks.some((t) => t.id === id);

  beforeAll(async () => {
    for (const name of people) {
      ids[name] = (await db.person.create({ data: { name, role: 'employee', email: `${name}@agency.test` } })).id;
      await signIn(name);
    }
    const responsibility: Responsibility[] = ['servicing', 'design', 'design'];
    const client = await db.client.create({
      data: {
        name: 'Beta', code: 'BETA', position: 9,
        assignments: { create: people.map((name, i) => ({ personId: ids[name]!, responsibility: responsibility[i]! })) },
        folders: { create: { month: '2027-01', lists: { create: { name: 'Design', workflow: 'publishing', position: 0 } } } },
      },
      include: { folders: { include: { lists: true } } },
    });
    list = client.folders[0]!.lists[0]!.id;
    await app.get(AlertsService).sendPending();
  });

  it('shows_late_work_to_the_founder', async () => {
    const id = await task({ dueDate: addDays(today, -2) });
    const { scope, late } = await board('founder');
    expect([scope, has(late, id)]).toEqual(['agency', true]);
  });
  it('shows_a_designer_only_their_own_work', async () => {
    const mine = await task({ dueDate: today });
    const other = await task({ dueDate: today, assigneeIds: [ids.beta_other] });
    const { scope, today: section } = await board('beta_designer');
    expect([scope, has(section, mine), has(section, other)]).toEqual(['mine', true, false]);
  });
  it('shows_reviews_to_the_account_manager_but_not_the_designer', async () => {
    const id = await task();
    await submit(id);
    expect([has((await board('beta_manager')).reviews, id), has((await board('beta_designer')).reviews, id)]).toEqual([true, false]);
  });
  it('shows_a_head_only_their_teams_work', async () => {
    const teamTask = await newTask('manager', ids.list!, 'designer');
    await call('manager', 'patch', `tasks/${teamTask}`, { dueDate: today }).expect(204);
    const betaTask = await task({ dueDate: today });
    const { scope, today: section } = await board('head');
    expect([scope, has(section, teamTask), has(section, betaTask)]).toEqual(['team', true, false]);
  });
  it('counts_workload_only_for_founders_and_heads', async () => {
    const row = (await board('founder')).workload.find((w) => w.person.id === ids.beta_designer);
    expect(row?.open).toBe(await db.task.count({ where: { deletedAt: null, status: { notIn: ['published', 'done'] }, assignees: { some: { personId: ids.beta_designer! } } } }));
    expect((await board('beta_manager')).workload).toEqual([]);
  });
  it('lists_soon_due_work_without_an_owner', async () => {
    const id = await task({ dueDate: addDays(today, 2), assigneeIds: [] });
    expect([has((await board('beta_manager')).unassigned, id), has((await board('beta_designer')).unassigned, id)]).toEqual([true, false]);
  });
  it('marks_work_sent_back_until_it_is_submitted_again', async () => {
    const id = await task();
    await submit(id);
    await move('beta_manager', id, 'in_progress', 'Logo bigger').expect(204);
    expect(has((await board('beta_designer')).changes, id)).toBe(true);
    await move('beta_designer', id, 'account_review').expect(204);
    expect(has((await board('beta_designer')).changes, id)).toBe(false);
  });

  it('bundles_new_tasks_into_one_email', async () => {
    await inbox('nobody');
    const [first] = [await task({ title: 'First post' }), await task({ title: 'Second post' })];
    const sent = await inbox('beta_designer');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toMatch(/First post[\s\S]*Second post/);
    expect(sent[0]!.text).toContain(`${ORIGIN}/?task=${first}`);
  });
  it('never_sends_the_same_alert_twice', async () => {
    await task();
    await inbox('beta_designer');
    expect(await inbox('beta_designer')).toEqual([]);
  });
  it('does_not_email_people_about_their_own_actions', async () => {
    await task({ assigneeIds: [ids.beta_manager] });
    expect(await inbox('beta_manager')).toEqual([]);
  });
  it('emails_only_newly_added_people', async () => {
    const id = await task();
    await inbox('nobody');
    letters.length = 0;
    await call('beta_manager', 'patch', `tasks/${id}`, { assigneeIds: [ids.beta_designer, ids.beta_other] }).expect(204);
    await app.get(AlertsService).sendPending();
    expect(letters.map((l) => l.to)).toEqual(['beta_other@agency.test']);
  });
  it('tells_the_account_manager_a_design_is_waiting', async () => {
    const id = await task({ title: 'Needs a look' });
    await inbox('nobody');
    await submit(id);
    expect((await inbox('beta_manager'))[0]?.text).toContain('Needs a look');
  });
  it('tells_the_designer_about_changes_and_approval', async () => {
    const id = await task();
    await submit(id);
    await inbox('nobody');
    await move('beta_manager', id, 'in_progress', 'Logo bigger').expect(204);
    expect((await inbox('beta_designer'))[0]?.subject).toMatch(/changes/i);
    await move('beta_designer', id, 'account_review').expect(204);
    await inbox('nobody');
    await move('beta_manager', id, 'client_review').expect(204);
    expect((await inbox('beta_designer'))[0]?.subject).toMatch(/approved/i);
  });
  it('sends_nothing_about_a_client_someone_was_removed_from', async () => {
    const id = await task({ assigneeIds: [ids.beta_other] });
    await db.assignment.deleteMany({ where: { personId: ids.beta_other! } });
    expect(await inbox('beta_other')).toEqual([]);
    await db.task.delete({ where: { id } });
  });
  it('tries_again_when_the_mail_server_was_down', async () => {
    await inbox('nobody');
    await task({ title: 'Try again' });
    mailBroken = true;
    await app.get(AlertsService).sendPending();
    mailBroken = false;
    expect((await inbox('beta_designer'))[0]?.text).toContain('Try again');
  });
  it('sends_one_morning_summary_a_day', async () => {
    await task({ title: 'Very late post', dueDate: addDays(monday, -3) });
    const [summary] = await digest('beta_designer', monday);
    expect(summary?.text).toMatch(/Overdue[\s\S]*Very late post/);
    expect(await digest('beta_designer', monday)).toEqual([]);
  });
  it('sends_no_summary_at_the_weekend', async () => {
    await digest('beta_designer', addDays(monday, 5));
    expect(letters).toEqual([]);
  });
  it('sends_no_summary_to_someone_with_nothing_due', async () => expect(await digest('loner', addDays(monday, 1))).toEqual([]));
  it('sends_reviews_to_founders_only_when_a_client_has_no_account_manager', async () => {
    const id = await task({ title: 'Waiting on approval' });
    await submit(id);
    expect((await digest('founder', addDays(monday, 2)))[0]?.text ?? '').not.toContain('Waiting on approval');
    await db.assignment.deleteMany({ where: { personId: ids.beta_manager! } });
    expect((await digest('founder', addDays(monday, 3)))[0]?.text).toContain('Waiting on approval');
  });
});

describe('client portal', () => {
  let list = '';
  let image: Buffer;
  const portal = async (who = 'contact') => (await call(who, 'get', 'portal').expect(200)).body as PortalDto;
  const post = async (id: string, who = 'contact') => (await portal(who)).posts.find((p) => p.id === id);
  const make = async (body: object = {}) =>
    (await call('gamma_manager', 'post', 'tasks', {
      listId: list, title: 'Gamma post', caption: 'Hello', assigneeIds: [ids.gamma_designer], publishDate: addDays(agencyToday(), 10), ...body,
    }).expect(201)).body.id as string;
  const uploadTo = (id: string) =>
    request(app.getHttpServer()).post(`/tasks/${id}/designs`).set('origin', ORIGIN).set('cookie', cookies.gamma_designer!).attach('files', image, 'a.png').expect(201);
  const toManager = async (id: string) => {
    await uploadTo(id);
    await move('gamma_designer', id, 'in_progress');
    await move('gamma_designer', id, 'account_review').expect(204);
  };
  const toClient = async (body?: object) => {
    const id = await make(body);
    await toManager(id);
    await move('gamma_manager', id, 'client_review').expect(204);
    return id;
  };
  const decide = (id: string, body: object, who = 'contact') => call(who, 'post', `portal/posts/${id}/decision`, { version: 1, ...body });
  const mailTo = async (who: string) => {
    letters.length = 0;
    await app.get(AlertsService).sendPending();
    return letters.filter((l) => l.to === `${who}@agency.test`);
  };
  const events = async (id: string) => ((await call('gamma_manager', 'get', `tasks/${id}`).expect(200)).body as TaskDetailDto).events;

  beforeAll(async () => {
    image = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: '#336699' } }).png().toBuffer();
    for (const name of ['gamma_manager', 'gamma_designer']) {
      ids[name] = (await db.person.create({ data: { name, role: 'employee', email: `${name}@agency.test` } })).id;
      await signIn(name);
    }
    for (const [name, code] of [['Gamma', 'GAMMA'], ['Delta', 'DELTA']] as const) {
      const client = await db.client.create({
        data: {
          name, code, position: 20,
          assignments: { create: [{ personId: ids.gamma_manager!, responsibility: 'servicing' }, { personId: ids.gamma_designer!, responsibility: 'design' }] },
          folders: { create: { month: '2027-01', lists: { create: { name: 'Design', workflow: 'publishing', position: 0 } } } },
        },
        include: { folders: { include: { lists: true } } },
      });
      ids[name] = client.id;
      if (name === 'Gamma') list = client.folders[0]!.lists[0]!.id;
    }
    for (const [name, client] of [['contact', 'Gamma'], ['rival', 'Delta']] as const) {
      const { body } = await call('gamma_manager', 'post', `clients/${ids[client]}/contacts`, { name, email: `${name}@agency.test` }).expect(201);
      ids[name] = body.id;
      await signIn(name);
    }
  });

  it('refuses_a_client_on_every_staff_route', async () => {
    const open = ['/auth/links', '/auth/sessions', '/auth/password-sessions', '/me/password', '/auth/sessions/current', '/me', '/portal', '/portal/posts/:id/decision', '/portal/designs/:id', '/portal/files/:id', '/portal/sources/:id', '/health'];
    const layers = app.getHttpAdapter().getInstance().router.stack as { route?: { path: string; methods: Record<string, boolean> } }[];
    const routes = layers.flatMap(({ route }) => (route ? Object.keys(route.methods).map((method) => ({ method, path: route.path })) : []));
    const staffOnly = routes.filter((r) => !open.includes(r.path));
    expect(staffOnly.length).toBeGreaterThan(25);
    const allowed = [];
    for (const { method, path } of staffOnly) {
      const url = path.slice(1).replace(/:\w+/g, ids.Gamma!);
      const { status } = await call('contact', method as 'get', url, method === 'get' ? undefined : {});
      if (status !== 403) allowed.push(`${method} ${path} ${status}`);
    }
    expect(allowed).toEqual([]);
  });
  it('keeps_staff_out_of_the_portal', () => call('gamma_manager', 'get', 'portal').expect(403));
  it('stops_a_designer_adding_a_client_login', () =>
    call('gamma_designer', 'post', `clients/${ids.Gamma}/contacts`, { name: 'X', email: 'x@agency.test' }).expect(403));
  it('refuses_a_client_login_with_a_staff_email', () =>
    call('gamma_manager', 'post', `clients/${ids.Gamma}/contacts`, { name: 'X', email: 'designer@agency.test' }).expect(409));
  it('shows_a_client_only_their_own_posts', async () => {
    const id = await make();
    expect([!!(await post(id)), !!(await post(id, 'rival'))]).toEqual([true, false]);
  });
  it('hides_internal_tasks_from_the_client', async () => {
    const internal = await db.taskList.create({ data: { folderId: (await db.taskList.findUniqueOrThrow({ where: { id: list } })).folderId, name: 'Calendar', workflow: 'simple', position: 5 } });
    const id = await make({ listId: internal.id, publishDate: null });
    expect(await post(id)).toBeUndefined();
  });
  it('hides_the_design_and_caption_until_they_are_sent', async () => {
    const id = await make();
    await toManager(id);
    expect(await post(id)).toMatchObject({ status: 'in_progress', caption: '', design: null });
    await move('gamma_manager', id, 'client_review').expect(204);
    expect(await post(id)).toMatchObject({ status: 'waiting', caption: 'Hello', design: { version: 1 } });
  });
  it('never_shows_internal_comments_to_the_client', async () => {
    const id = await toClient();
    await call('gamma_manager', 'post', `tasks/${id}/comments`, { body: 'SECRET internal remark' }).expect(201);
    expect(JSON.stringify(await portal())).not.toContain('SECRET');
  });
  it('gives_the_client_a_smaller_watermarked_picture', async () => {
    const id = await toClient();
    const fileId = (await post(id))!.design!.files[0]!.id;
    const { body } = await call('contact', 'get', `portal/designs/${fileId}`).expect(200).expect('content-type', 'image/webp');
    const [{ width }, { channels }] = [await sharp(body).metadata(), await sharp(body).stats()];
    expect(width).toBe(1200);
    expect(channels[0]!.stdev).toBeGreaterThan(5);
  });
  it('never_gives_the_client_the_original', async () => {
    const id = await toClient();
    await call('contact', 'get', `designs/${(await post(id))!.design!.files[0]!.id}`).expect(403);
  });
  it('hides_a_preview_from_other_clients_and_before_it_is_sent', async () => {
    const id = await toClient();
    await call('rival', 'get', `portal/designs/${(await post(id))!.design!.files[0]!.id}`).expect(404);
    const draft = await make();
    await toManager(draft);
    const file = await db.designFile.findFirstOrThrow({ where: { taskId: draft } });
    await call('contact', 'get', `portal/designs/${file.id}`).expect(404);
  });
  it('locks_the_caption_once_the_client_has_it', async () => {
    const id = await toClient();
    const edit = () => call('gamma_manager', 'patch', `tasks/${id}`, { caption: 'Changed' });
    await edit().expect(403);
    await decide(id, { approve: true }).expect(204);
    await edit().expect(403);
    await move('gamma_manager', id, 'in_progress').expect(204);
    await edit().expect(204);
  });
  it('gives_an_intern_only_a_watermarked_copy_of_a_final_design', async () => {
    ids.gamma_intern = (await db.person.create({ data: { name: 'gamma_intern', role: 'intern', email: 'gamma_intern@agency.test' } })).id;
    await db.assignment.create({ data: { clientId: ids.Gamma!, personId: ids.gamma_intern, responsibility: 'design' } });
    await signIn('gamma_intern');
    const id = await toClient({ assigneeIds: [ids.gamma_designer, ids.gamma_intern] });
    const { id: fileId } = await db.designFile.findFirstOrThrow({ where: { taskId: id } });
    await call('gamma_intern', 'get', `designs/${fileId}`).expect(200).expect('content-type', 'image/png');
    await decide(id, { approve: true }).expect(204);
    await call('gamma_intern', 'get', `designs/${fileId}`).expect(200).expect('content-type', 'image/webp');
    await call('gamma_designer', 'get', `designs/${fileId}`).expect(200).expect('content-type', 'image/png');
  });
  it('records_a_view_once_per_visit', async () => {
    const id = await toClient();
    const url = `portal/designs/${(await post(id))!.design!.files[0]!.id}`;
    await Promise.all([1, 2, 3].map(() => call('contact', 'get', url).expect(200)));
    const views = (await events(id)).filter((e) => e.type === 'design.viewed');
    expect(views.map((v) => [v.actor?.name, v.detail.version])).toEqual([['contact', 1]]);
  });
  it('does_not_count_a_cover_picture_as_a_view', async () => {
    const id = await toClient();
    await call('contact', 'get', `portal/designs/${(await post(id))!.design!.files[0]!.id}?cover`).expect(200);
    expect((await events(id)).filter((e) => e.type === 'design.viewed')).toEqual([]);
  });
  it('records_the_clients_approval', async () => {
    const id = await toClient();
    await decide(id, { approve: true }).expect(204);
    expect((await post(id))?.status).toBe('approved');
    const event = (await events(id)).at(-1)!;
    expect([event.actor?.name, event.detail]).toEqual(['contact', expect.objectContaining({ to: 'ready', version: 1, byClient: true })]);
  });
  it('needs_a_reason_for_changes', async () => {
    const id = await toClient();
    await decide(id, { approve: false }).expect(400);
    await decide(id, { approve: false, note: 'Use our new logo' }).expect(204);
    expect((await post(id))?.feedback.map((f) => f.body)).toEqual(['Use our new logo']);
  });
  it('refuses_a_decision_twice_or_too_early', async () => {
    const early = await make();
    await decide(early, { approve: true }).expect(409);
    const id = await toClient();
    await decide(id, { approve: true }).expect(204);
    await decide(id, { approve: false, note: 'Wait' }).expect(409);
  });
  it('refuses_a_decision_on_another_clients_post', async () => {
    const id = await toClient();
    await decide(id, { approve: true }, 'rival').expect(404);
  });
  it('shows_the_client_the_version_the_manager_approved_after_changes', async () => {
    const id = await toClient();
    await decide(id, { approve: false, note: 'Bigger' }).expect(204);
    await uploadTo(id);
    expect((await post(id))?.design?.version).toBe(1);
    await move('gamma_designer', id, 'account_review').expect(204);
    await move('gamma_manager', id, 'ready').expect(204);
    expect((await post(id))?.design?.version).toBe(2);
  });
  it('emails_the_client_a_portal_link_when_a_design_is_ready', async () => {
    await mailTo('nobody');
    const id = await toClient({ title: 'Launch post' });
    const [letter] = await mailTo('contact');
    expect(letter?.text).toContain('Launch post');
    expect(letter?.text).toContain(`${ORIGIN}/portal?post=${id}`);
    expect(await mailTo('rival')).toEqual([]);
  });
  it('tells_the_account_manager_and_designer_what_the_client_decided', async () => {
    const id = await toClient();
    await mailTo('nobody');
    await decide(id, { approve: false, note: 'Bigger' }).expect(204);
    const sent = await mailTo('gamma_manager');
    expect([sent.length, letters.some((l) => l.to === 'gamma_designer@agency.test')]).toEqual([1, true]);
  });
  it('shows_client_logins_only_to_people_who_manage_the_client', async () => {
    const seen = async (who: string) => ((await call(who, 'get', `clients/${ids.Gamma}`).expect(200)).body as ClientDetailDto).contacts.length;
    expect([await seen('gamma_manager'), await seen('gamma_designer')]).toEqual([1, 0]);
  });
  it('signs_a_removed_client_out_and_keeps_them_out', async () => {
    await call('gamma_manager', 'delete', `clients/${ids.Delta}/contacts/${ids.rival}`).expect(204);
    await call('rival', 'get', 'portal').expect(401);
    const sent = mail.length;
    await call(null, 'post', 'auth/links', { email: 'rival@agency.test' }).expect(202);
    expect(mail.length).toBe(sent);
  });
  it('cannot_remove_staff_through_client_logins', () =>
    call('gamma_manager', 'delete', `clients/${ids.Gamma}/contacts/${ids.founder}`).expect(404));

  describe('invoices and file lock', () => {
    let count = 0;
    let months = 0;
    const invoice = async (month: string, over: object = {}, who = 'gamma_manager') =>
      (await call(who, 'post', 'invoices', {
        clientId: ids.Gamma, month, number: `G-${++count}`, amount: 5_000_000, issuedOn: '2026-12-01', dueOn: '2026-12-15', ...over,
      }).expect(201)).body.id as string;
    const pay = (id: string, who = 'founder', paidOn = agencyToday()) => call(who, 'put', `invoices/${id}/payment`, { paidOn });
    const newMonth = async () => {
      const month = addMonths('2028-01', ++months);
      const folder = await db.folder.create({
        data: { clientId: ids.Gamma!, month, lists: { create: { name: 'Design', workflow: 'publishing', position: 0 } } },
        include: { lists: true },
      });
      return { month, listId: folder.lists[0]!.id };
    };
    const approved = async () => {
      const { month, listId } = await newMonth();
      const id = await toClient({ listId });
      await decide(id, { approve: true }).expect(204);
      const file = await db.designFile.findFirstOrThrow({ where: { taskId: id } });
      return { month, id, url: `portal/files/${file.id}` };
    };
    const finals = async (month: string) => (await portal()).finals.find((f) => f.month === month);
    const invoicesOf = async (who: string) => (await call(who, 'get', 'invoices').expect(200)).body as InvoiceDto[];

    beforeAll(async () => {
      await call('gamma_manager', 'post', `clients/${ids.Delta}/contacts`, { name: 'rival', email: 'rival@agency.test' }).expect(201);
      await signIn('rival');
    });

    it('locks_final_files_until_there_is_an_invoice', async () => {
      const { month, url } = await approved();
      expect((await finals(month))?.unlocked).toBe(false);
      await call('contact', 'get', url).expect(403);
    });
    it('keeps_final_files_locked_while_the_invoice_is_unpaid', async () => {
      const { month, url } = await approved();
      await invoice(month);
      await call('contact', 'get', url).expect(403);
    });
    it('gives_the_original_file_once_the_invoice_is_paid', async () => {
      const { month, id, url } = await approved();
      await pay(await invoice(month)).expect(204);
      const { body, headers } = await call('contact', 'get', url).expect(200).expect('content-type', 'image/png');
      expect(Buffer.compare(body, image)).toBe(0);
      expect(headers['content-disposition']).toContain('attachment; filename="Gamma post 1.png"');
      expect((await finals(month))?.unlocked).toBe(true);
      expect((await events(id)).at(-1)?.type).toBe('file.downloaded');
    });
    it('does_not_unlock_another_month', async () => {
      const [one, two] = [await approved(), await approved()];
      await pay(await invoice(one.month)).expect(204);
      await call('contact', 'get', two.url).expect(403);
    });
    it('locks_again_when_a_payment_is_undone', async () => {
      const { month, url } = await approved();
      const id = await invoice(month);
      await pay(id).expect(204);
      await call('founder', 'delete', `invoices/${id}/payment`).expect(204);
      await call('contact', 'get', url).expect(403);
    });
    it('never_gives_out_a_design_the_client_has_not_approved', async () => {
      const { month, listId } = await newMonth();
      const id = await toClient({ listId });
      await pay(await invoice(month)).expect(204);
      const file = await db.designFile.findFirstOrThrow({ where: { taskId: id } });
      await call('contact', 'get', `portal/files/${file.id}`).expect(404);
    });
    it('gives_only_the_approved_version', async () => {
      const { month, listId } = await newMonth();
      const id = await toClient({ listId });
      await decide(id, { approve: false, note: 'Bigger' }).expect(204);
      await uploadTo(id);
      await move('gamma_designer', id, 'account_review').expect(204);
      await move('gamma_manager', id, 'ready').expect(204);
      await pay(await invoice(month)).expect(204);
      const [first, second] = await db.designFile.findMany({ where: { taskId: id }, orderBy: { version: 'asc' } });
      await call('contact', 'get', `portal/files/${first!.id}`).expect(404);
      await call('contact', 'get', `portal/files/${second!.id}`).expect(200);
    });
    it('hides_final_files_from_another_client', async () => {
      const { month, url } = await approved();
      await pay(await invoice(month)).expect(204);
      await call('rival', 'get', url).expect(404);
    });
    it('lets_only_a_founder_settle_or_cancel', async () => {
      const id = await invoice((await newMonth()).month);
      await pay(id, 'gamma_manager').expect(403);
      await call('gamma_manager', 'delete', `invoices/${id}/payment`).expect(403);
      await call('gamma_manager', 'post', `invoices/${id}/cancellation`).expect(403);
    });
    it('refuses_a_payment_date_in_the_future', async () => {
      await pay(await invoice((await newMonth()).month), 'founder', addDays(agencyToday(), 1)).expect(400);
    });
    it('refuses_changes_to_a_paid_invoice', async () => {
      const id = await invoice((await newMonth()).month);
      await pay(id).expect(204);
      const body = { number: 'G-X', amount: 1, issuedOn: '2026-12-01', dueOn: '2026-12-15' };
      await call('gamma_manager', 'patch', `invoices/${id}`, body).expect(409);
      await call('founder', 'post', `invoices/${id}/cancellation`).expect(409);
      await pay(id).expect(409);
    });
    it('corrects_an_unpaid_invoice', async () => {
      const id = await invoice((await newMonth()).month);
      await call('gamma_manager', 'patch', `invoices/${id}`, { number: `G-${++count}`, amount: 700, issuedOn: '2026-12-01', dueOn: '2026-12-20' }).expect(204);
      expect((await invoicesOf('gamma_manager')).find((i) => i.id === id)).toMatchObject({ amount: 700, dueOn: '2026-12-20' });
    });
    it('refuses_a_repeated_invoice_number', async () => {
      const { month } = await newMonth();
      await invoice(month, { number: 'SAME-1' });
      await call('gamma_manager', 'post', 'invoices', { clientId: ids.Gamma, month, number: 'SAME-1', amount: 1, issuedOn: '2026-12-01', dueOn: '2026-12-15' }).expect(409);
    });
    it('hides_invoices_from_people_who_do_not_manage_the_client', async () => {
      const { month } = await newMonth();
      const id = await invoice(month);
      expect(await invoicesOf('gamma_designer')).toEqual([]);
      await call('gamma_designer', 'patch', `invoices/${id}`, { number: 'X', amount: 1, issuedOn: '2026-12-01', dueOn: '2026-12-15' }).expect(403);
      await call('gamma_designer', 'post', 'invoices', { clientId: ids.Gamma, month, number: 'Y', amount: 1, issuedOn: '2026-12-01', dueOn: '2026-12-15' }).expect(403);
      await call('manager', 'patch', `invoices/${id}`, { number: 'X', amount: 1, issuedOn: '2026-12-01', dueOn: '2026-12-15' }).expect(404);
    });
    it('shows_a_client_only_their_own_invoices', async () => {
      const id = await invoice((await newMonth()).month);
      const has = async (who: string) => (await portal(who)).invoices.some((i) => i.id === id);
      expect([await has('contact'), await has('rival')]).toEqual([true, false]);
    });
    it('hides_a_cancelled_invoice_from_the_client', async () => {
      const id = await invoice((await newMonth()).month);
      await call('founder', 'post', `invoices/${id}/cancellation`).expect(204);
      expect((await portal()).invoices.some((i) => i.id === id)).toBe(false);
    });
    it('counts_unpaid_invoices_on_the_dashboard', async () => {
      const unpaid = async (who: string) => ((await call(who, 'get', 'dashboard').expect(200)).body as DashboardDto).invoices;
      const before = (await unpaid('founder'))!;
      const id = await invoice((await newMonth()).month);
      expect(await unpaid('founder')).toEqual({ unpaid: before.unpaid + 1, overdue: before.overdue + 1, amount: before.amount + 5_000_000 });
      await pay(id).expect(204);
      expect(await unpaid('founder')).toEqual(before);
      expect(await unpaid('gamma_designer')).toBeNull();
    });
    it('keeps_amounts_out_of_the_activity_log', async () => {
      const { detail } = await db.activity.findFirstOrThrow({ where: { type: 'invoice.added' } });
      expect(Object.keys(detail as object).sort()).toEqual(['client', 'month', 'number']);
    });
    it('shows_the_invoices_page_only_to_people_who_use_it', async () => {
      const sees = async (who: string) => ((await call(who, 'get', 'me').expect(200)).body as MeDto).can.seeInvoices;
      expect([await sees('founder'), await sees('gamma_manager'), await sees('gamma_designer')]).toEqual([true, true, false]);
    });
  });
});
