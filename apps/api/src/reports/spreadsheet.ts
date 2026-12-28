import type { Cell, ReportColumn, ReportDto } from '@workmesh/contracts';
import type { Response } from 'express';
import { strToU8, zipSync } from 'fflate';

/** A leading =, +, - or @ makes a spreadsheet run the cell as a formula. */
const csvCell = (value: Cell) => {
  if (typeof value !== 'string') return value ?? '';
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
};

export const toCsv = ({ columns, rows }: ReportDto) =>
  `\uFEFF${[columns.map((c) => c.label), ...rows.map((r) => r.cells)].map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`;

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPES = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const [BOLD, DATE] = [1, 2];
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

const escapeXml = (text: string) =>
  text.replace(/[\p{Cc}\uFFFE\uFFFF]/gu, ' ').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const textCell = (text: string, style = 0) => `<c t="inlineStr" s="${style}"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;

function xlsxCell(value: Cell, { kind }: ReportColumn) {
  if (value === null) return '<c/>';
  if (typeof value === 'number') return `<c><v>${value}</v></c>`;
  return kind === 'date' ? `<c s="${DATE}"><v>${(Date.parse(value) - EXCEL_EPOCH) / 86_400_000}</v></c>` : textCell(value);
}

export function toXlsx({ columns, rows }: ReportDto, title: string) {
  const width = (i: number) => Math.min(60, Math.max(12, columns[i]!.label.length + 2, ...rows.map((r) => String(r.cells[i] ?? '').length + 2)));
  const files = {
    '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPES}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPES}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPES}.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${escapeXml(title)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${width(i)}" customWidth="1"/>`).join('')}</cols><sheetData><row>${columns.map((c) => textCell(c.label, BOLD)).join('')}</row>${rows.map((r) => `<row>${r.cells.map((cell, i) => xlsxCell(cell, columns[i]!)).join('')}</row>`).join('')}</sheetData></worksheet>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(XML + xml)]))));
}

const CONTENT_TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

export function sendSheet(response: Response, report: ReportDto, title: string, month: string, format: 'csv' | 'xlsx') {
  response.attachment(`${title} ${month}.${format}`);
  response.set({ 'content-type': CONTENT_TYPES[format], 'cache-control': 'private, no-store' });
  response.send(format === 'csv' ? toCsv(report) : toXlsx(report, title));
}
