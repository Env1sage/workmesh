import { addMonths, type ClientDetailDto, type ClientHistoryDto, type InvoiceReminderDto, type PortalDto, type TaskDetailDto } from '@workmesh/contracts';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { agencyToday, MonthsService } from '../src/months/months.service.js';
import { startApi } from './harness.js';

const MONTH = '2027-01';
const { app, db, ids, letters, signIn, call, upload } = await startApi({
  founder: 'founder', am: 'employee', maker: 'employee', intern: 'intern', head: 'head',
});

const client = async (who = 'am') => (await call(who, 'get', `clients/${ids.client}`).expect(200)).body as ClientDetailDto;
const portal = async () => (await call('contact', 'get', 'portal').expect(200)).body as PortalDto;
const invoice = async (number: string, month = MONTH) =>
  (await call('am', 'post', 'invoices', { clientId: ids.client, month, number, amount: 50_000_00, issuedOn: '2026-12-01', dueOn: '2026-12-15' }).expect(201)).body.id as string;
const pay = (id: string) => call('founder', 'put', `invoices/${id}/payment`, { paidOn: '2026-12-20' }).expect(204);

beforeAll(async () => {
  await db.team.create({ data: { name: 'Design', position: 1, members: { create: [{ personId: ids.head!, isHead: true }, { personId: ids.maker! }] } } });
  const row = await db.client.create({
    data: {
      name: 'Acme', code: 'ACME', position: 1,
      assignments: { create: [['am', 'servicing'], ['maker', 'design'], ['intern', 'design']].map(([p, responsibility]) => ({ personId: ids[p!]!, responsibility: responsibility as 'design' })) },
      folders: { create: { month: MONTH, plannedAt: new Date(), lists: { create: { name: 'Design', workflow: 'publishing', position: 0 } } } },
    },
    include: { folders: { include: { lists: true } } },
  });
  ids.client = row.id;
  ids.list = row.folders[0]!.lists[0]!.id;
  ids.contact = (await call('am', 'post', `clients/${ids.client}/contacts`, { name: 'contact', email: 'contact@agency.test' }).expect(201)).body.id;
  await signIn('contact');
  ids.task = (await call('am', 'post', 'tasks', { listId: ids.list, title: 'Diwali post', assigneeIds: [ids.maker, ids.intern] }).expect(201)).body.id;
  const image = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#a00' } }).png().toBuffer();
  await upload('maker', `tasks/${ids.task}/designs`, 'a.png', image).expect(201);
});
afterAll(() => app.close());

describe('contracts and payment terms', () => {
  it('are_kept_by_the_account_manager', async () => {
    await upload('am', `clients/${ids.client}/contracts`, 'Signed contract.pdf').expect(201);
    await call('am', 'patch', `clients/${ids.client}`, { billingDay: 5, creditDays: 10 }).expect(204);
    expect(await client()).toMatchObject({ billingDay: 5, creditDays: 10, contracts: [{ name: 'Signed contract.pdf', by: { name: 'am' } }] });
  });
  it('are_hidden_from_a_designer', async () => {
    const [contract] = (await client()).contracts;
    expect(await client('maker')).toMatchObject({ billingDay: null, creditDays: null, contracts: [] });
    await call('maker', 'get', `contracts/${contract!.id}`).expect(403);
    await upload('maker', `clients/${ids.client}/contracts`, 'x.pdf').expect(403);
  });
  it('can_only_be_deleted_by_a_founder', async () => {
    const [contract] = (await client()).contracts;
    await call('am', 'delete', `contracts/${contract!.id}`).expect(403);
    await call('founder', 'delete', `contracts/${contract!.id}`).expect(204);
  });
  it('show_which_invoices_are_still_to_be_raised', async () => {
    await call('am', 'patch', `clients/${ids.client}`, { billingDay: 1, creditDays: 10 }).expect(204);
    const month = agencyToday().slice(0, 7);
    const due = async () => (await call('am', 'get', 'invoices/to-raise').expect(200)).body as InvoiceReminderDto[];
    expect(await due()).toEqual([{ client: { id: ids.client, name: 'Acme' }, month, issuedOn: `${month}-01`, dueOn: `${month}-11` }]);
    await pay(await invoice('REM-1', month));
    expect(await due()).toEqual([]);
  });
});

describe('invoice emails', () => {
  it('tell_the_client_about_a_new_invoice', async () => {
    letters.length = 0;
    await pay(await invoice('INV-1'));
    await vi.waitUntil(() => letters.length);
    expect(letters[0]).toMatchObject({ to: 'contact@agency.test', subject: expect.stringContaining('INV-1'), text: expect.stringContaining('₹50,000.00') });
  });
});

describe('source files', () => {
  const task = async (who = 'maker') => (await call(who, 'get', `tasks/${ids.task}`).expect(200)).body as TaskDetailDto;
  it('are_added_by_the_designer_apart_from_reference_files', async () => {
    await upload('maker', `tasks/${ids.task}/sources`, 'Diwali.psd').expect(201);
    expect(await task()).toMatchObject({ sources: [{ name: 'Diwali.psd', canOpen: true }], references: [] });
  });
  it('cannot_be_downloaded_by_an_intern', async () => {
    const [source] = (await task('intern')).sources;
    expect(source!.canOpen).toBe(false);
    await call('intern', 'get', `references/${source!.id}`).expect(403);
  });
  it('stay_out_of_the_portal_until_the_post_is_approved', async () => {
    const [source] = (await task()).sources;
    await call('contact', 'get', `portal/sources/${source!.id}`).expect(404);
  });
  it('unlock_for_the_client_with_the_paid_month', async () => {
    await call('maker', 'post', `tasks/${ids.task}/moves`, { status: 'in_progress' }).expect(204);
    await call('maker', 'post', `tasks/${ids.task}/moves`, { status: 'account_review' }).expect(204);
    await call('am', 'post', `tasks/${ids.task}/moves`, { status: 'client_review' }).expect(204);
    await call('contact', 'post', `portal/posts/${ids.task}/decision`, { approve: true, version: 1 }).expect(204);
    const [final] = (await portal()).finals;
    expect(final).toMatchObject({ unlocked: true, posts: [{ sources: [{ name: 'Diwali.psd' }] }] });
    await call('contact', 'get', `portal/sources/${final!.posts[0]!.sources[0]!.id}`).expect(200).expect('content-type', 'application/octet-stream');
  });
  it('lock_again_while_an_invoice_for_the_month_is_unpaid', async () => {
    const [source] = (await task()).sources;
    ids.unpaid = await invoice('INV-2');
    await call('contact', 'get', `portal/sources/${source!.id}`).expect(403);
  });
});

describe('history', () => {
  const history = async (who: string, kind = '') => ((await call(who, 'get', `clients/${ids.client}/history?kind=${kind}`).expect(200)).body as ClientHistoryDto).events.map((e) => e.type);
  it('joins_tasks_approvals_and_payments', async () => {
    expect(await history('am')).toEqual(expect.arrayContaining(['task.created', 'task.moved', 'invoice.paid', 'contract.added', 'file.downloaded']));
  });
  it('can_be_narrowed_to_payments', async () => {
    expect(new Set((await history('am', 'payments')).map((t) => t.split('.')[0]))).toEqual(new Set(['invoice']));
  });
  it('hides_payments_from_a_department_head', async () => {
    expect((await history('head')).filter((t) => t.startsWith('invoice') || t.startsWith('contract'))).toEqual([]);
  });
  it('is_closed_to_designers', () => call('maker', 'get', `clients/${ids.client}/history`).expect(403));
});

describe('client exit', () => {
  const start = () => call('am', 'post', `clients/${ids.client}/exit`, { note: 'Moving in-house' });
  const close = (who: string, checks = { loginsHandedOver: true, accessRemoved: true }) => call(who, 'post', `clients/${ids.client}/exit/closing`, checks);
  it('shows_the_client_only_what_is_due_while_money_is_pending', async () => {
    await start().expect(201);
    expect(await portal()).toMatchObject({ onlyDues: true, posts: [], finals: [], invoices: [{ number: 'INV-2' }] });
  });
  it('locks_every_month_and_approval_until_it_is_paid', async () => {
    const [file] = await db.designFile.findMany();
    await call('contact', 'get', `portal/files/${file!.id}`).expect(403);
    await call('contact', 'get', `portal/designs/${file!.id}`).expect(403);
    await call('contact', 'post', `portal/posts/${ids.task}/decision`, { approve: true, version: 1 }).expect(403);
  });
  it('stops_new_months_being_planned', async () => {
    await app.get(MonthsService).planNextMonth('2027-03-10');
    expect(await db.folder.count({ where: { clientId: ids.client, month: '2027-04' } })).toBe(0);
  });
  it('cannot_be_closed_with_an_unpaid_invoice', () => close('founder').expect(409));
  it('opens_the_portal_again_once_paid', async () => {
    await pay(ids.unpaid!);
    expect(await portal()).toMatchObject({ onlyDues: false, finals: [{ unlocked: true }] });
  });
  it('is_closed_only_by_a_founder_after_logins_are_handed_over', async () => {
    await close('am').expect(403);
    await close('founder', { loginsHandedOver: false, accessRemoved: true }).expect(400);
  });
  it('can_be_called_off_before_closing', async () => {
    await call('am', 'delete', `clients/${ids.client}/exit`).expect(204);
    expect((await client()).exit).toBeNull();
    await start().expect(201);
  });
  it('ends_staff_access_and_open_tasks_when_closed', async () => {
    const open = (await call('am', 'post', 'tasks', { listId: ids.list, title: 'Never made' }).expect(201)).body.id;
    await close('founder').expect(204);
    await call('am', 'get', `clients/${ids.client}`).expect(404);
    await call('founder', 'get', `tasks/${open}`).expect(404);
    expect((await client('founder')).exit).toMatchObject({ note: 'Moving in-house', closedOn: agencyToday() });
  });
  it('releases_final_files_of_months_that_were_never_invoiced', async () => {
    await db.folder.updateMany({ where: { clientId: ids.client }, data: { month: addMonths(MONTH, 5) } });
    expect((await portal()).finals).toMatchObject([{ month: addMonths(MONTH, 5), unlocked: true }]);
  });
  it('takes_no_new_invoices_after_closing', () =>
    call('founder', 'post', 'invoices', { clientId: ids.client, month: MONTH, number: 'LATE', amount: 1, issuedOn: '2026-12-01', dueOn: '2026-12-15' }).expect(409));
});
