import { AGENCY_NAME, type Pay } from '@workmesh/contracts';
import PDFDocument from 'pdfkit';

export interface PayslipData { name: string; employeeCode: string; designation: string; joinedOn: string; pan: string; uan: string; account: string; pay: Pay; extras: { note: string; amount: number }[] }

// The built-in PDF font has no rupee sign and only Latin letters.
const printable = (text: string) => text.replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const amount = (paise: number) => new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(paise / 100);
const longDate = (date: string, options: Intl.DateTimeFormatOptions) => new Date(date).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });

export function payslipPdf(month: string, { pay, extras, ...person }: PayslipData): Promise<Buffer> {
  const title = `Payslip for ${longDate(`${month}-01`, { month: 'long', year: 'numeric' })}`;
  const pdf = new PDFDocument({ size: 'A4', margin: 48, info: { Title: title, Author: AGENCY_NAME } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
  });
  const [left, right] = [48, 547];
  let y = 48;
  const line = (label: string, value: string, bold = false, x = left, end = right) => {
    pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#1f1a26');
    pdf.text(printable(label), x, y, { width: 220, lineBreak: false }).text(printable(value), end - 200, y, { width: 200, align: 'right', lineBreak: false });
    y += 20;
  };
  const heading = (text: string) => {
    y += 12;
    pdf.font('Helvetica-Bold').fontSize(11).fillColor('#ad1c47').text(text, left, y);
    y += 16;
    pdf.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor('#e2dfe8').stroke();
    y += 8;
  };
  pdf.font('Helvetica-Bold').fontSize(18).fillColor('#26132a').text(AGENCY_NAME, left, y);
  pdf.font('Helvetica').fontSize(12).fillColor('#625b6e').text(title, left, y + 24);
  y += 48;

  heading('Employee');
  const facts: [string, string][] = [
    ['Name', person.name], ['Employee ID', person.employeeCode], ['Designation', person.designation], ['Joined on', longDate(person.joinedOn, { day: 'numeric', month: 'short', year: 'numeric' })], ['PAN', person.pan], ['UAN', person.uan], ['Bank account', person.account],
    ['Days paid', `${pay.paidDays} of ${pay.days}`],
  ];
  for (const [label, value] of facts) if (value) line(label, value);

  heading('Earnings (INR)');
  line('Basic', amount(pay.basic));
  line('House rent allowance', amount(pay.hra));
  line('Special allowance', amount(pay.allowance));
  line('Gross pay', amount(pay.gross), true);
  if (extras.length) {
    heading('Adjustments (INR)');
    for (const { note, amount: value } of extras) line(note.slice(0, 60), amount(value));
  }
  heading('Deductions (INR)');
  line('Provident fund', amount(pay.pf));
  line('ESI', amount(pay.esi));
  line('Professional tax', amount(pay.professionalTax));
  line('Income tax (TDS)', amount(pay.tds));
  line('Total deductions', amount(pay.deductions), true);
  heading('Net pay (INR)');
  line('Paid to you', amount(pay.net), true);
  pdf.font('Helvetica').fontSize(8).fillColor('#625b6e').text('Made by WorkMesh. No signature is needed.', left, y + 24);
  pdf.end();
  return done;
}
