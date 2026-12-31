/**
 * Surgical XLSX writer: only the edited cells are rewritten inside the sheet XML.
 * Styles, charts, validations, other sheets and every other part stay byte-for-byte unchanged.
 */
import type { Cell, Edit } from './types';
import { attr, colIndex, colName, encode } from './xml';
import { openZip, pack, put, relsPath, text, type Parts } from './zip';
import { dateToSerial, readXlsx, relations, sheetList } from './reader';
import { isTotalRow } from './detect';

const P = '(?:[\\w.-]+:)?';
const ATTRS = `(?:[^<>"'/]|/(?!>)|"[^"]*"|'[^']*')*`;
const element = (name: string) => new RegExp(`<(${P})${name}(?=[\\s/>])${ATTRS}(?:/>|>[\\s\\S]*?</${P}${name}>)`, 'g');
const NUMERIC = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/; // leading zeros (IDs) stay text

/** Keeps a column's existing type: text stays text ("007"), numbers and dates stay numbers. */
type Kind = 'auto' | 'text' | 'date' | 'date1904';
const kindOf = (c: Cell | undefined, d1904: boolean): Kind => c?.isDate ? (d1904 ? 'date1904' : 'date') : typeof c?.v === 'string' && c.v !== '' ? 'text' : 'auto';
function cellXml(prefix: string, ref: string, style: string | undefined, value: string, kind: Kind): string {
  const s = style ? ` s="${style}"` : '', p = prefix;
  if (value === '') return `<${p}c r="${ref}"${s}/>`;
  if (kind === 'date' || kind === 'date1904') { const n = dateToSerial(value, kind === 'date1904'); if (n !== null) value = String(n); }
  if (kind !== 'text' && NUMERIC.test(value)) return `<${p}c r="${ref}"${s}><${p}v>${value}</${p}v></${p}c>`;
  return `<${p}c r="${ref}"${s} t="inlineStr"><${p}is><${p}t xml:space="preserve">${encode(value)}</${p}t></${p}is></${p}c>`;
}
function setCell(rowXml: string, prefix: string, rowNo: number, col: number, value: string, kind: Kind, styleIfNew?: string): string {
  const ref = colName(col) + rowNo;
  if (rowXml.endsWith('/>')) rowXml = `${rowXml.slice(0, -2)}></${prefix}row>`;
  const re = element('c');
  let m: RegExpExecArray | null, insertAt = -1;
  while ((m = re.exec(rowXml))) {
    const open = m[0].slice(0, m[0].indexOf('>') + 1);
    const r = attr(open, 'r');
    if (!r) throw new Error('This sheet stores cells without addresses; open and re-save it in Excel first.');
    const c = colIndex(r);
    if (c === col) {
      if (new RegExp(`<${P}f[\\s>/]`).test(m[0])) throw new Error(`${ref} contains a formula. It is protected from editing.`);
      return rowXml.slice(0, m.index) + cellXml(prefix, ref, attr(open, 's'), value, kind) + rowXml.slice(m.index + m[0].length);
    }
    if (c > col) { insertAt = m.index; break; }
  }
  if (insertAt < 0) insertAt = rowXml.lastIndexOf('</');
  return rowXml.slice(0, insertAt) + cellXml(prefix, ref, styleIfNew, value, kind) + rowXml.slice(insertAt);
}
/** Cells that would silently swallow or break data: hidden parts of merged areas and array formulas. */
function assertWritable(xml: string, edits: Edit[]) {
  const areas: { ref: string; keepFirst: boolean }[] = [];
  for (const m of xml.matchAll(new RegExp(`<${P}mergeCell\\b[^>]*?\\sref="([^"]+)"`, 'g'))) areas.push({ ref: m[1], keepFirst: true });
  for (const m of xml.matchAll(new RegExp(`<${P}f\\b[^>]*?\\st="(?:array|dataTable)"[^>]*>`, 'g'))) { const ref = attr(m[0], 'ref'); if (ref) areas.push({ ref, keepFirst: false }); }
  for (const { ref, keepFirst } of areas) {
    const [a, b = a] = ref.split(':'), r1 = Number(/\d+/.exec(a)), r2 = Number(/\d+/.exec(b)), c1 = colIndex(a), c2 = colIndex(b);
    for (const e of edits) {
      if (e.row < r1 || e.row > r2 || e.col < c1 || e.col > c2 || (keepFirst && e.row === r1 && e.col === c1)) continue;
      throw new Error(`${colName(e.col)}${e.row} is part of ${keepFirst ? 'a merged area' : 'an array formula'} (${ref}). Edit it in Excel.`);
    }
  }
}
function patchSheet(xml: string, edits: Edit[], kinds: (e: Edit) => Kind, styleRow?: number, skipStyle = new Set<number>()): string {
  assertWritable(xml, edits);
  const data = new RegExp(`<(${P})sheetData(?:\\s*/>|[\\s>])`).exec(xml);
  if (!data) throw new Error('Sheet data not found.');
  const prefix = data[1];
  if (data[0].endsWith('/>')) xml = xml.replace(data[0], `<${prefix}sheetData></${prefix}sheetData>`);
  const byRow = new Map<number, Edit[]>();
  for (const e of edits) byRow.set(e.row, [...(byRow.get(e.row) ?? []), e]);

  // One pass to index existing rows, then splice from the bottom up so offsets stay valid.
  const rows: { n: number; start: number; end: number }[] = [];
  const re = element('row');
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) rows.push({ n: Number(attr(m[0].slice(0, m[0].indexOf('>') + 1), 'r')), start: m.index, end: m.index + m[0].length });
  if (rows.some(r => !r.n)) throw new Error('This sheet stores rows without numbers; open and re-save it in Excel first.');

  const styles = new Map<number, string>();
  const model = rows.find(r => r.n === styleRow);
  if (model) for (const c of xml.slice(model.start, model.end).match(element('c')) ?? []) {
    const open = c.slice(0, c.indexOf('>') + 1), s = attr(open, 's');
    const at = colIndex(attr(open, 'r') ?? '');
    if (s && !skipStyle.has(at)) styles.set(at, s);
  }
  for (const n of [...byRow.keys()].sort((a, b) => b - a)) {
    const hit = rows.find(r => r.n === n);
    let rowXml = hit ? xml.slice(hit.start, hit.end) : `<${prefix}row r="${n}"></${prefix}row>`;
    rowXml = rowXml.replace(/\sspans="[^"]*"/, '');
    for (const e of byRow.get(n)!) rowXml = setCell(rowXml, prefix, n, e.col, e.value, kinds(e), styles.get(e.col));
    const after = rows.find(r => r.n > n);
    const at = hit ? hit.start : after ? after.start : xml.search(new RegExp(`</${P}sheetData>`));
    xml = xml.slice(0, at) + rowXml + xml.slice(hit ? hit.end : at);
  }
  return xml;
}
/** Grows dimension, auto-filter and Excel tables so an appended row is part of them. */
function extendRanges(p: Parts, sheetPath: string, newRow: number, headerRow: number) {
  const grow = (ref: string) => ref.replace(/:([A-Z]+)(\d+)$/, (m, c, r) => (Number(r) < newRow ? `:${c}${newRow}` : m));
  const startsAt = (ref: string) => Number(/\d+/.exec(ref)?.[0]);
  let xml = text(p, sheetPath);
  xml = xml.replace(new RegExp(`(<${P}(dimension|autoFilter)\\b[^>]*?\\sref=")([^"]+)(")`, 'g'), (m, a, kind, ref, z) =>
    kind === 'dimension' || startsAt(ref) === headerRow ? a + grow(ref) + z : m);
  put(p, sheetPath, xml);
  if (!p[relsPath(sheetPath)]) return;
  for (const rel of relations(p, sheetPath).values()) {
    if (!rel.type.endsWith('/table')) continue;
    const t = text(p, rel.target), open = /<(?:[\w.-]+:)?table\b[^>]*>/.exec(t)?.[0] ?? '';
    if (startsAt(attr(open, 'ref') ?? '') !== headerRow || Number(attr(open, 'totalsRowCount') ?? 0) > 0) continue;
    put(p, rel.target, t.replace(/(<(?:[\w.-]+:)?(?:table|autoFilter)\b[^>]*?\sref=")([^"]+)(")/g, (_m, a, ref, z) => a + grow(ref) + z));
  }
}
export interface Append { sheet: string; headerRow: number; values: { col: number; value: string }[] }

export function applyChanges(bytes: Uint8Array, edits: Edit[], append?: Append): { bytes: Uint8Array; newRow?: number } {
  const p = openZip(bytes), sheets = sheetList(p), book = readXlsx(bytes);
  const d1904 = /date1904\s*=\s*"(1|true)"/.test(text(p, 'xl/workbook.xml'));
  const cellAt = (sheet: string, row: number, col: number) => book.sheets.find(s => s.name === sheet)?.rows.get(row)?.[col];
  const path = (name: string) => { const s = sheets.find(x => x.name === name); if (!s) throw new Error(`Sheet "${name}" no longer exists.`); return s.path; };
  for (const e of edits) {
    if (cellAt(e.sheet, e.row, e.col)?.legacy) throw new Error(`${colName(e.col)}${e.row} uses a legacy Nepali font (Preeti). Edit it in Excel.`);
    if (e.expected === undefined) continue;
    const now = cellAt(e.sheet, e.row, e.col)?.text ?? '';
    if (now !== e.expected.trim()) throw new Error(`Cell ${colName(e.col)}${e.row} changed in the file since it was opened. Reload and try again.`);
  }
  for (const name of new Set(edits.map(e => e.sheet))) put(p, path(name), patchSheet(text(p, path(name)), edits.filter(e => e.sheet === name), e => kindOf(cellAt(e.sheet, e.row, e.col), d1904)));
  let newRow: number | undefined;
  if (append) {
    const sheet = book.sheets.find(s => s.name === append.sheet)!, last = sheet.maxRow;
    // Borrow formatting from the last row without a highlight: colours carry meaning (paid, closed, outside).
    const plain = [...sheet.rows].filter(([r, cells]) => r > append.headerRow && !cells.some(c => c?.color)).map(([r]) => r).sort((a, b) => b - a)[0];
    if (last > append.headerRow && isTotalRow(sheet.rows.get(last) ?? [])) throw new Error('This sheet ends with a Total row. Insert the new record above it in Excel.');
    newRow = Math.max(last, append.headerRow) + 1;
    const cells = append.values.filter(v => v.value !== '').map(v => ({ sheet: append.sheet, row: newRow!, col: v.col, value: v.value }));
    if (!cells.length) throw new Error('Nothing to add.');
    const model = plain === undefined ? [] : sheet.rows.get(plain)!;
    const legacy = new Set(model.flatMap((c, i) => (c?.legacy ? [i] : [])));
    put(p, path(append.sheet), patchSheet(text(p, path(append.sheet)), cells, e => kindOf(model[e.col], d1904), plain, legacy));
    extendRanges(p, path(append.sheet), newRow, append.headerRow);
  }
  // Ask Excel to recalculate formulas that may depend on the changed cells.
  let wb = text(p, 'xl/workbook.xml');
  if (!/fullCalcOnLoad/.test(wb)) wb = wb.replace(new RegExp(`<(${P})calcPr\\b`), '<$1calcPr fullCalcOnLoad="1"');
  put(p, 'xl/workbook.xml', wb);
  return { bytes: pack(p), newRow };
}
