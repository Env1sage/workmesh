import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  addDays, AGENCY_NAME, canSeeInvoices, canSettleInvoices, createInvoiceSchema, formatMoney, invoiceState, updateInvoiceSchema,
  type ClientInvoiceDto, type InvoiceDto, type InvoiceReminderDto, type Viewer,
} from '@workmesh/contracts';
import type { z } from 'zod';
import { Mailer } from '../auth/mailer.js';
import { AccessService } from '../clients/access.service.js';
import { Db, record, type Tx } from '../common/db.js';
import { env } from '../common/env.js';
import { demand } from '../common/http.js';
import type { Invoice, Prisma } from '../generated/prisma/client.js';
import { agencyToday } from '../months/months.service.js';

const OPEN = { paidOn: null, cancelledAt: null };
const day = (date: Date) => date.toISOString().slice(0, 10);
const dates = ({ issuedOn, dueOn }: { issuedOn: string; dueOn: string }) => ({ issuedOn: new Date(issuedOn), dueOn: new Date(dueOn) });

export const toClientInvoice = ({ id, month, number, amount, issuedOn, dueOn, paidOn }: Invoice): ClientInvoiceDto => ({
  id, month, number, amount, issuedOn: day(issuedOn), dueOn: day(dueOn), paidOn: paidOn && day(paidOn),
});

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(private readonly db: Db, private readonly access: AccessService, private readonly mailer: Mailer) {}

  async list(viewer: Viewer): Promise<InvoiceDto[]> {
    const rows = await this.db.invoice.findMany({
      where: { clientId: { in: await this.clientIds(viewer) } },
      orderBy: [{ dueOn: 'desc' }, { number: 'desc' }],
      include: { client: { select: { id: true, name: true } } },
    });
    return rows.map((row) => ({ ...toClientInvoice(row), client: row.client, cancelled: row.cancelledAt !== null }));
  }

  /** Null for people who do not manage any client. */
  async unpaid(viewer: Viewer) {
    const clientIds = await this.clientIds(viewer);
    if (!clientIds.length) return null;
    const rows = await this.db.invoice.findMany({ where: { ...OPEN, clientId: { in: clientIds } } });
    const today = agencyToday();
    return {
      unpaid: rows.length,
      overdue: rows.filter((r) => invoiceState({ dueOn: day(r.dueOn), paidOn: null, cancelled: false }, today) === 'overdue').length,
      amount: rows.reduce((sum, r) => sum + r.amount, 0),
    };
  }

  async create(viewer: Viewer, input: z.output<typeof createInvoiceSchema>) {
    demand(canSeeInvoices(viewer, await this.access.link(viewer, input.clientId)));
    const row = await this.db.$transaction(async (tx) => {
      await this.assertNumberFree(tx, input.number);
      const client = await tx.client.findUniqueOrThrow({ where: { id: input.clientId } });
      if (client.exitClosedOn) throw new ConflictException('This client has left, so no new invoices can be added.');
      const row = await tx.invoice.create({ data: { ...input, ...dates(input) }, include: { client: true } });
      await this.log(tx, 'invoice.added', viewer, row);
      return row;
    });
    void this.tellClient(row);
    return { id: row.id };
  }

  /** Clients whose invoice day has come this month but who have no invoice for it yet. */
  async toRaise(viewer: Viewer): Promise<InvoiceReminderDto[]> {
    const today = agencyToday();
    const month = today.slice(0, 7);
    const clients = await this.db.client.findMany({
      where: { id: { in: await this.clientIds(viewer) }, billingDay: { lte: Number(today.slice(8)) }, exitStartedOn: null, invoices: { none: { month, cancelledAt: null } } },
      orderBy: { position: 'asc' },
    });
    return clients.map(({ id, name, billingDay, creditDays }) => {
      const issuedOn = `${month}-${String(billingDay).padStart(2, '0')}`;
      return { client: { id, name }, month, issuedOn, dueOn: addDays(issuedOn, creditDays ?? 0) };
    });
  }

  private async tellClient({ clientId, number, month, amount, dueOn }: Invoice) {
    try {
      const contacts = await this.db.person.findMany({ where: { clientId, role: 'client', active: true, email: { not: null } } });
      const name = (day: Date, options: Intl.DateTimeFormatOptions) => day.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
      const text = `Invoice ${number} for ${name(new Date(`${month}-01`), { month: 'long', year: 'numeric' })} is ${formatMoney(amount)}, due on ${name(dueOn, { day: 'numeric', month: 'long', year: 'numeric' })}.\n\nSee it in your portal:\n${env.WEB_ORIGIN}/portal`;
      for (const { email } of contacts) await this.mailer.send(email!, `Invoice ${number} from ${AGENCY_NAME}`, text);
    } catch (error) {
      this.logger.error(`Invoice email failed: ${error instanceof Error ? error.name : 'unknown'}`);
    }
  }

  async update(viewer: Viewer, id: string, input: z.output<typeof updateInvoiceSchema>) {
    await this.find(viewer, id);
    await this.db.$transaction(async (tx) => {
      await this.assertNumberFree(tx, input.number, id);
      await this.change(tx, viewer, 'invoice.changed', { id, ...OPEN }, { ...input, ...dates(input) });
    });
  }

  async pay(viewer: Viewer, id: string, paidOn: string) {
    await this.settle(viewer, id);
    if (paidOn > agencyToday()) throw new BadRequestException('The payment date cannot be in the future.');
    await this.db.$transaction((tx) => this.change(tx, viewer, 'invoice.paid', { id, ...OPEN }, { paidOn: new Date(paidOn) }));
  }

  async undoPayment(viewer: Viewer, id: string) {
    await this.settle(viewer, id);
    await this.db.$transaction((tx) => this.change(tx, viewer, 'invoice.payment_undone', { id, paidOn: { not: null } }, { paidOn: null }));
  }

  async cancel(viewer: Viewer, id: string) {
    await this.settle(viewer, id);
    await this.db.$transaction((tx) => this.change(tx, viewer, 'invoice.cancelled', { id, ...OPEN }, { cancelledAt: new Date() }));
  }

  private async clientIds(viewer: Viewer) {
    return [...(await this.access.links(viewer))].filter(([, link]) => canSeeInvoices(viewer, link)).map(([id]) => id);
  }

  private async find(viewer: Viewer, id: string) {
    const row = await this.db.invoice.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Invoice not found.');
    demand(canSeeInvoices(viewer, await this.access.link(viewer, row.clientId)));
  }

  private async settle(viewer: Viewer, id: string) {
    await this.find(viewer, id);
    demand(canSettleInvoices(viewer.role), 'Only a founder can do this, because it can unlock final files.');
  }

  private async change(tx: Tx, viewer: Viewer, type: string, where: Prisma.InvoiceWhereInput, data: Prisma.InvoiceUpdateManyMutationInput) {
    const [row] = await tx.invoice.updateManyAndReturn({ where, data, include: { client: true } });
    if (!row) throw new ConflictException('This invoice was already paid, cancelled or changed. Reload and try again.');
    await this.log(tx, type, viewer, row);
  }

  private log(tx: Tx, type: string, viewer: Viewer, { number, month, clientId, client }: Invoice & { client: { name: string } }) {
    return record(tx, type, viewer.id, { client: client.name, number, month }, null, clientId);
  }

  private async assertNumberFree(tx: Tx, number: string, id?: string) {
    const taken = await tx.invoice.findUnique({ where: { number } });
    if (taken && taken.id !== id) throw new ConflictException('An invoice with this number exists.');
  }
}
