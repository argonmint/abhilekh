import type { Column, Rec, Role, Sheet, Table } from './types';
import { parseAmount, parseDate } from './nepali';
import { statusGroup } from './analyze';

/** Header patterns, most specific first. Add new spellings here to teach the detector. */
const RULES: [Role, RegExp][] = [
  ['email', /e-?mail|contact|इमेल|सम्पर्क ठेगाना/i],
  ['remaining', /remain|balance|due|to be paid|बाँकी|बक्यौता/i],
  ['benefit', /benefit|allowance|सुविधा पाएको/i],
  ['total', /total|जम्मा|[कक][ुू]ल /i],
  ['paid', /paid|तिरेको|भुक्तानी/i],
  ['cabinet', /cabinet|cabin|almirah|rack|shelf|दराज|क्याबिनेट/i],
  ['fileNo', /file\s*\.?\s*(no|number|#)|फाइल\s*(नं|नम्बर)/i],
  ['status', /status|state|अवस्था|स्थिति/i],
  ['remarks', /remark|note|कैफियत/i],
  ['resignDate', /resign|राजीनामा|राजिनामा/i],
  ['permanentDate', /permanent|स्थायी/i],
  ['fromDate', /from|देखि|start/i],
  ['toDate', /\bto\b|date to|सम्म|end/i],
  ['id', /\bid\b|employee|code|संकेत|सङ्केत/i],
  ['name', /name|नाम|थर/i],
  ['post', /post|position|designation|rank|पद/i],
  ['subject', /subject|department|विषय/i],
  ['office', /office|campus|college|faculty|कार्यालय|क्याम्पस/i],
];
const SINGLE: Role[] = ['fileNo','id','name','cabinet','status','paid','remaining','benefit','email','post','subject','office','total','remarks','permanentDate','resignDate','fromDate','toDate'];

/** The header is the early row with the most distinct text labels, preferably ones we recognise. */
export function findHeader(sheet: Sheet): number {
  let best = 0, bestScore = 0;
  const rows = [...sheet.rows.keys()].sort((a, b) => a - b).slice(0, 30);
  for (const r of rows) {
    const cells = sheet.rows.get(r)!.filter(c => c && c.text);
    if (cells.length < 2) continue;
    const labels = new Set(cells.filter(c => typeof c.v === 'string' && c.text.length < 90 && parseAmount(c.text) === null).map(c => c.text.toLowerCase()));
    const known = [...labels].filter(l => RULES.some(([, re]) => re.test(l))).length;
    const score = labels.size + known * 3;
    if (score > bestScore) [best, bestScore] = [r, score];
  }
  return best || rows[0] || 1;
}
export function detectColumns(sheet: Sheet, headerRow: number, overrides: Record<number, Role> = {}): Column[] {
  const header = sheet.rows.get(headerRow) ?? [];
  const sample = [...sheet.rows.keys()].filter(r => r > headerRow).sort((a, b) => a - b).slice(0, 300).map(r => sheet.rows.get(r)!);
  const used = new Set<Role>(Object.values(overrides));
  const columns: Column[] = [];
  for (let i = 0; i < sheet.maxCol; i++) {
    const values = sample.map(r => r[i]?.text ?? '').filter(Boolean);
    const title = header[i]?.text.replace(/\s+/g, ' ') ?? '';
    if (!title && !values.length) continue;
    const share = (test: (v: string) => unknown) => values.length ? values.filter(test).length / values.length : 0;
    const kind = !values.length ? 'empty' : share(parseDate) > 0.6 ? 'date' : share(v => parseAmount(v) !== null) > 0.8 ? 'number' : 'text';
    let role: Role = 'text', confidence = 0;
    if (overrides[i]) [role, confidence] = [overrides[i], 1];
    else {
      const hit = RULES.find(([r, re]) => re.test(title) && !(used.has(r) && SINGLE.includes(r)));
      if (hit) [role, confidence] = [hit[0], 0.9];
      else if (!used.has('email') && share(v => /\S+@\S+\.\S+/.test(v)) > 0.6) [role, confidence] = ['email', 0.8];
      else if (!used.has('cabinet') && share(v => /^cab/i.test(v)) > 0.6) [role, confidence] = ['cabinet', 0.8];
      used.add(role);
    }
    columns.push({ index: i, header: title || `Column ${i + 1}`, role, kind, confidence });
  }
  return columns;
}
const TOTAL = /^\s*((grand|sub)[\s-]*)?total\b|^\s*(कुल\s*)?जम्मा(\s|\/|$)|\/\s*total\s*$/i;
/** Summary rows ("Total", "जम्मा") must not be counted as records, or every sum doubles. */
export const isTotalRow = (cells: ({ text: string; formula?: boolean } | undefined)[]) =>
  cells.some(c => c && c.text.length < 30 && TOTAL.test(c.text));
export function buildTable(sheet: Sheet, overrides: Record<number, Role> = {}, headerAt?: number): Table {
  const headerRow = headerAt ?? findHeader(sheet);
  const columns = detectColumns(sheet, headerRow, overrides);
  const statusCol = columns.find(c => c.role === 'status')?.index;
  const keyCol = columns.find(c => c.role === 'name')?.index ?? columns.find(c => c.role === 'fileNo')?.index;
  const records: Rec[] = [], totals: number[] = [];
  for (const row of [...sheet.rows.keys()].filter(r => r > headerRow).sort((a, b) => a - b)) {
    const cells = sheet.rows.get(row)!;
    if (isTotalRow(cells)) { totals.push(row); continue; }
    const filled = columns.filter(c => cells[c.index]?.text).length;
    // Skip empty template rows: a number alone is not a record.
    if (!filled || (filled < 2 && columns.length > 2) || (keyCol !== undefined && !cells[keyCol]?.text && filled < 3)) continue;
    const text: string[] = [], locks: Rec['locks'] = [];
    let color: Rec['color'];
    for (let i = 0; i < sheet.maxCol; i++) {
      text[i] = cells[i]?.text ?? ''; locks[i] = cells[i]?.formula ? 'formula' : cells[i]?.legacy ? 'legacy' : undefined;
      color ??= cells[i]?.color;
    }
    records.push({ row, cells: text, locks, color, group: statusCol === undefined ? '' : statusGroup(text[statusCol], color) });
  }
  return { sheet: sheet.name, headerRow, columns, records, totals };
}
/** Picks the sheet that looks most like a register of files. */
export function mainSheet(tables: Table[]): number {
  const score = (t: Table) => t.records.length * (1 + t.columns.filter(c => c.role !== 'text').length);
  return tables.reduce((best, t, i) => (score(t) > score(tables[best]) ? i : best), 0);
}
