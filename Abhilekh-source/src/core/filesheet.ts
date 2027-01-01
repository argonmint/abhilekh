/** Which details go on the half-A4 file sheet, and which records have enough of them. */
import type { Rec, Role, Table } from './types';
import { colOf } from './analyze';

export const SHEET_FIELDS = [
  ['fileNo', 'File.No'], ['id', 'ID No.'], ['name', 'Name'], ['post', 'Post'], ['subject', 'Subject'], ['office', 'Office'],
  ['permanentDate', 'स्थायी मिति'], ['resignDate', 'राजीनामा मिति'], ['fromDate', 'Study Leave Date From'], ['toDate', 'Study Leave Date To'],
] as const satisfies readonly (readonly [Role, string])[];
export type SheetField = (typeof SHEET_FIELDS)[number][0] | 'cabinet';
export type SheetData = Partial<Record<SheetField, string>>;
/** What a "complete" entry must have. */
export const REQUIRED: SheetField[] = ['name', 'office', 'post', 'permanentDate', 'resignDate', 'fromDate', 'toDate'];

/** "NA" or a lone dash means there is nothing to print. */
export const detail = (value: string | undefined) => { const s = (value ?? '').trim(); return /^(n\.?\/?a\.?|[-–—]+)$/i.test(s) ? '' : s; };

export function sheetData(table: Table, rec: Rec): SheetData {
  const out: SheetData = {};
  for (const field of [...SHEET_FIELDS.map(f => f[0]), 'cabinet' as const]) {
    const i = colOf(table, field), v = i === undefined ? '' : detail(rec.cells[i]);
    if (v) out[field] = v;
  }
  return out;
}
export const missing = (data: SheetData, required: readonly SheetField[] = REQUIRED) => required.filter(f => !data[f]);
export const fieldLabel = (f: SheetField) => SHEET_FIELDS.find(x => x[0] === f)?.[1] ?? 'Cabinet No.';
