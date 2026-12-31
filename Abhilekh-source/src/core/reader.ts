import type { Cell, ColorTag, Sheet, Value, Workbook } from './types';
import { attr, colIndex, decode, tokens } from './xml';
import { openZip, relsPath, resolve, text, type Parts } from './zip';
import { isLegacyFont, preetiToUnicode } from './preeti';

interface Style { isDate: boolean; color?: ColorTag; legacy: boolean }

export function relations(p: Parts, part: string): Map<string, { target: string; type: string }> {
  const map = new Map<string, { target: string; type: string }>();
  for (const t of tokens(text(p, relsPath(part))))
    if (t.name === 'Relationship') map.set(attr(t.tag, 'Id')!, { target: resolve(part, attr(t.tag, 'Target')!), type: attr(t.tag, 'Type') ?? '' });
  return map;
}
export function sheetList(p: Parts): { name: string; path: string; hidden: boolean }[] {
  const wb = 'xl/workbook.xml', rels = relations(p, wb), out: { name: string; path: string; hidden: boolean }[] = [];
  for (const t of tokens(text(p, wb))) {
    if (t.name !== 'sheet' || t.close) continue;
    const id = attr(t.tag, 'r:id') ?? /\s\w+:id="([^"]*)"/.exec(t.tag)?.[1];
    const rel = id ? rels.get(id) : undefined;
    if (rel && p[rel.target]) out.push({ name: attr(t.tag, 'name') ?? 'Sheet', path: rel.target, hidden: (attr(t.tag, 'state') ?? '').includes('idden') });
  }
  return out;
}
function sharedStrings(p: Parts): { s: string; legacy: boolean }[] {
  const out: { s: string; legacy: boolean }[] = [];
  let cur = '', legacy = false, phonetic = false, runLegacy = false;
  for (const t of tokens(text(p, 'xl/sharedStrings.xml'))) {
    if (t.name === 'si') { if (t.close) out.push({ s: cur, legacy }); else { cur = ''; legacy = false; runLegacy = false; if (t.selfClose) out.push({ s: '', legacy: false }); } }
    else if (t.name === 'rPh') phonetic = !t.close;
    else if (t.name === 'r' && !t.close) runLegacy = false;
    else if (t.name === 'rFont') runLegacy = isLegacyFont(attr(t.tag, 'val') ?? '');
    else if (t.name === 't' && !t.close && !phonetic && !t.selfClose) { const s = decode(t.text); if (runLegacy) { cur += preetiToUnicode(s); legacy = true; } else cur += s; }
  }
  return out;
}
/** Office default theme, replaced by theme1.xml when present. Order: lt1, dk1, lt2, dk2, accent1-6. */
function themeColors(p: Parts): string[] {
  const xml = text(p, Object.keys(p).find(k => /^xl\/theme\/.*\.xml$/.test(k)) ?? '');
  const found: Record<string, string> = {};
  let slot = '';
  for (const t of tokens(xml)) {
    if (/^(dk[12]|lt[12]|accent\d)$/.test(t.name)) slot = t.close ? '' : t.name;
    else if (slot && (t.name === 'srgbClr' || t.name === 'sysClr')) found[slot] = attr(t.tag, 'lastClr') ?? attr(t.tag, 'val') ?? '';
  }
  const def = ['FFFFFF','000000','E7E6E6','44546A','4472C4','ED7D31','A5A5A5','FFC000','5B9BD5','70AD47'];
  return ['lt1','dk1','lt2','dk2','accent1','accent2','accent3','accent4','accent5','accent6'].map((k, i) => found[k] || def[i]);
}
export function classify(hex: string): ColorTag | undefined {
  const n = parseInt(hex.slice(-6), 16);
  if (Number.isNaN(n)) return;
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255, max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (d < 25) return max > 240 || max < 40 ? undefined : 'grey';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return h < 15 || h >= 335 ? 'red' : h < 40 ? 'orange' : h < 70 ? 'yellow' : h < 170 ? 'green' : h < 260 ? 'blue' : 'purple';
}
function styles(p: Parts): Style[] {
  const custom = new Map<number, string>(), fonts: boolean[] = [], fills: (ColorTag | undefined)[] = [], out: Style[] = [], theme = themeColors(p);
  let section = '';
  for (const t of tokens(text(p, 'xl/styles.xml'))) {
    if (['fonts', 'fills', 'cellXfs', 'cellStyleXfs', 'dxfs', 'numFmts'].includes(t.name)) { section = t.close || t.selfClose ? '' : t.name; continue; }
    if (t.close) continue;
    if (section === 'numFmts' && t.name === 'numFmt') custom.set(Number(attr(t.tag, 'numFmtId')), attr(t.tag, 'formatCode') ?? '');
    else if (section === 'fonts') { if (t.name === 'font') fonts.push(false); else if (t.name === 'name') fonts[fonts.length - 1] = isLegacyFont(attr(t.tag, 'val') ?? ''); }
    else if (section === 'fills') {
      if (t.name === 'fill') fills.push(undefined);
      else if (t.name === 'fgColor') {
        const th = attr(t.tag, 'theme');
        fills[fills.length - 1] = classify(attr(t.tag, 'rgb') ?? (th !== undefined ? theme[Number(th)] ?? '' : ''));
      }
    } else if (section === 'cellXfs' && t.name === 'xf') {
      const id = Number(attr(t.tag, 'numFmtId') ?? 0);
      const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      out.push({ isDate: (id >= 14 && id <= 22) || /[yd]/i.test(code), color: fills[Number(attr(t.tag, 'fillId') ?? 0)], legacy: fonts[Number(attr(t.tag, 'fontId') ?? 0)] ?? false });
    }
  }
  return out;
}
export const dateToSerial = (iso: string, date1904 = false): number | null => {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  // Rejects impossible dates (Bikram Sambat day 32 stays as text).
  if (new Date(t).toISOString().slice(0, 10) !== iso) return null;
  return t / 86400000 + 25569 - (date1904 ? 1462 : 0);
};
export function serialToDate(n: number, date1904 = false): string {
  const d = new Date(Math.round((n + (date1904 ? 1462 : 0) - 25569) * 86400) * 1000);
  return Number.isNaN(d.getTime()) ? String(n) : d.toISOString().slice(0, 10);
}
function readSheet(xml: string, sheet: Sheet, sst: { s: string; legacy: boolean }[], xfs: Style[], d1904: boolean) {
  let rowNo = 0, col = -1, type = '', style = 0, v = '', inline = '', formula = false, inCell = false;
  const finish = () => {
    inCell = false;
    const st = xfs[style];
    let value: Value = null, shown = '', legacy = false, isDate = false;
    if (type === 's' && v !== '') { const s = sst[Number(v)]; value = s?.s ?? ''; legacy = !!s?.legacy; }
    else if (type === 'inlineStr') value = inline;
    else if (type === 'str' || type === 'e' || type === 'd') value = decode(v);
    else if (type === 'b') value = v === '1';
    else if (v !== '') value = Number(v);
    if (typeof value === 'string' && st?.legacy && !legacy) { value = preetiToUnicode(value); legacy = true; }
    if (typeof value === 'number' && st?.isDate && value > 1) { shown = serialToDate(value, d1904); isDate = true; }
    else if (typeof value === 'number') shown = String(Math.round(value * 1e6) / 1e6);
    else shown = value === null ? '' : String(value);
    if (shown === '' && !st?.color && !formula) return;
    let row = sheet.rows.get(rowNo);
    if (!row) sheet.rows.set(rowNo, (row = []));
    const cell: Cell = { v: value, text: shown.trim(), style };
    if (formula) cell.formula = true;
    if (st?.color) cell.color = st.color;
    if (legacy) cell.legacy = true;
    if (isDate) cell.isDate = true;
    row[col] = cell;
    if (shown !== '') { sheet.maxRow = Math.max(sheet.maxRow, rowNo); sheet.maxCol = Math.max(sheet.maxCol, col + 1); }
  };
  for (const t of tokens(xml)) {
    if (t.name === 'row') { if (!t.close) { rowNo = Number(attr(t.tag, 'r') ?? rowNo + 1); col = -1; } }
    else if (t.name === 'c') {
      if (t.close) { if (inCell) finish(); continue; }
      const r = attr(t.tag, 'r');
      col = r ? colIndex(r) : col + 1;
      type = attr(t.tag, 't') ?? ''; style = Number(attr(t.tag, 's') ?? 0); v = ''; inline = ''; formula = false; inCell = true;
      if (t.selfClose) finish();
    } else if (inCell && !t.close) {
      if (t.name === 'v') v = t.text;
      else if (t.name === 'f') formula = true;
      else if (t.name === 't') inline += decode(t.text);
    }
  }
}
export function readXlsx(bytes: Uint8Array): Workbook {
  const p = openZip(bytes), sst = sharedStrings(p), xfs = styles(p);
  const d1904 = /date1904\s*=\s*"(1|true)"/.test(text(p, 'xl/workbook.xml'));
  const sheets = sheetList(p).map(info => {
    const sheet: Sheet = { ...info, rows: new Map(), maxRow: 0, maxCol: 0 };
    try { readSheet(text(p, info.path), sheet, sst, xfs, d1904); } catch (e) { console.warn('Skipped damaged sheet', info.name, e); }
    return sheet;
  });
  if (!sheets.length) throw new Error('No readable sheets were found in this file.');
  return { sheets };
}
export function readCsv(bytes: Uint8Array, name = 'Data'): Workbook {
  const s = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
  const first = s.slice(0, s.indexOf('\n') >>> 0);
  const sep = first.split('\t').length > first.split(',').length ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
  const sheet: Sheet = { name, path: '', hidden: false, rows: new Map(), maxRow: 0, maxCol: 0 };
  let row: Cell[] = [], cur = '', quoted = false, r = 1;
  const push = () => { row.push({ v: cur, text: cur.trim(), style: 0 }); cur = ''; };
  const end = () => { push(); if (row.some(c => c.text)) { sheet.rows.set(r, row); sheet.maxRow = r; sheet.maxCol = Math.max(sheet.maxCol, row.length); } row = []; r++; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += c; }
    else if (c === '"' && cur === '') quoted = true;
    else if (c === sep) push();
    else if (c === '\n') end();
    else if (c !== '\r') cur += c;
  }
  if (cur || row.length) end();
  return { sheets: [sheet] };
}
export const readFile = (bytes: Uint8Array, filename: string): Workbook => /\.(csv|tsv|txt)$/i.test(filename) ? readCsv(bytes) : readXlsx(bytes);
