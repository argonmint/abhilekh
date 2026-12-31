/**
 * Surgical XLSX writer: only the edited cells are rewritten inside the sheet XML.
 * Styles, charts, validations, other sheets and every other part stay byte-for-byte unchanged.
 */
import type { Edit } from './types';
import { attr, colIndex, colName, encode } from './xml';
import { openZip, pack, put, relsPath, text, type Parts } from './zip';
import { readXlsx, relations, sheetList } from './reader';

const P = '(?:[\\w.-]+:)?';
const ATTRS = `(?:[^<>"'/]|/(?!>)|"[^"]*"|'[^']*')*`;
const element = (name: string) => new RegExp(`<(${P})${name}(?=[\\s/>])${ATTRS}(?:/>|>[\\s\\S]*?</${P}${name}>)`, 'g');
const NUMERIC = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/; // leading zeros (IDs) stay text

function cellXml(prefix: string, ref: string, style: string | undefined, value: string): string {
  const s = style ? ` s="${style}"` : '', p = prefix;
  if (value === '') return `<${p}c r="${ref}"${s}/>`;
  if (NUMERIC.test(value)) return `<${p}c r="${ref}"${s}><${p}v>${value}</${p}v></${p}c>`;
  return `<${p}c r="${ref}"${s} t="inlineStr"><${p}is><${p}t xml:space="preserve">${encode(value)}</${p}t></${p}is></${p}c>`;
}
function setCell(rowXml: string, prefix: string, rowNo: number, col: number, value: string, styleIfNew?: string): string {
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
      return rowXml.slice(0, m.index) + cellXml(prefix, ref, attr(open, 's'), value) + rowXml.slice(m.index + m[0].length);
    }
    if (c > col) { insertAt = m.index; break; }
  }
  if (insertAt < 0) insertAt = rowXml.lastIndexOf('</');
  return rowXml.slice(0, insertAt) + cellXml(prefix, ref, styleIfNew, value) + rowXml.slice(insertAt);
}
function patchSheet(xml: string, edits: Edit[], styleRow?: number): string {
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

  const styles = new Map<number, string>();
  const model = rows.find(r => r.n === styleRow);
  if (model) for (const c of xml.slice(model.start, model.end).match(element('c')) ?? []) {
    const open = c.slice(0, c.indexOf('>') + 1), s = attr(open, 's');
    if (s) styles.set(colIndex(attr(open, 'r') ?? ''), s);
  }
  for (const n of [...byRow.keys()].sort((a, b) => b - a)) {
    const hit = rows.find(r => r.n === n);
    let rowXml = hit ? xml.slice(hit.start, hit.end) : `<${prefix}row r="${n}"></${prefix}row>`;
    rowXml = rowXml.replace(/\sspans="[^"]*"/, '');
    for (const e of byRow.get(n)!) rowXml = setCell(rowXml, prefix, n, e.col, e.value, styles.get(e.col));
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
  const path = (name: string) => { const s = sheets.find(x => x.name === name); if (!s) throw new Error(`Sheet "${name}" no longer exists.`); return s.path; };
  for (const e of edits) {
    if (e.expected === undefined) continue;
    const now = book.sheets.find(s => s.name === e.sheet)?.rows.get(e.row)?.[e.col]?.text ?? '';
    if (now !== e.expected.trim()) throw new Error(`Cell ${colName(e.col)}${e.row} changed in the file since it was opened. Reload and try again.`);
  }
  for (const name of new Set(edits.map(e => e.sheet))) put(p, path(name), patchSheet(text(p, path(name)), edits.filter(e => e.sheet === name)));
  let newRow: number | undefined;
  if (append) {
    const sheet = book.sheets.find(s => s.name === append.sheet)!, last = sheet.maxRow;
    // Borrow formatting from the last row without a highlight: colours carry meaning (paid, closed, outside).
    const plain = [...sheet.rows].filter(([r, cells]) => r > append.headerRow && !cells.some(c => c?.color)).map(([r]) => r).sort((a, b) => b - a)[0];
    newRow = Math.max(last, append.headerRow) + 1;
    const cells = append.values.filter(v => v.value !== '').map(v => ({ sheet: append.sheet, row: newRow!, col: v.col, value: v.value }));
    if (!cells.length) throw new Error('Nothing to add.');
    put(p, path(append.sheet), patchSheet(text(p, path(append.sheet)), cells, plain));
    extendRanges(p, path(append.sheet), newRow, append.headerRow);
  }
  // Ask Excel to recalculate formulas that may depend on the changed cells.
  let wb = text(p, 'xl/workbook.xml');
  if (!/fullCalcOnLoad/.test(wb)) wb = wb.replace(new RegExp(`<(${P})calcPr\\b`), '<$1calcPr fullCalcOnLoad="1"');
  put(p, 'xl/workbook.xml', wb);
  return { bytes: pack(p), newRow };
}
