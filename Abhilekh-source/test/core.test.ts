import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { readXlsx, readCsv } from '../src/core/reader';
import { applyChanges } from '../src/core/writer';
import { buildTable } from '../src/core/detect';
import { audit, stats } from '../src/core/analyze';
import { buildIndex, search } from '../src/core/search';
import { preetiToUnicode } from '../src/core/preeti';
import { parseAmount, parseDate } from '../src/core/nepali';
import { readWorkbook, saveWorkbook, undoSave } from '../src/main/files';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const c = (ref: string, v: string | number, s = 0) => typeof v === 'number' ? `<c r="${ref}" s="${s}"><v>${v}</v></c>` : `<c r="${ref}" s="${s}" t="inlineStr"><is><t>${v}</t></is></c>`;
function fixture(): Uint8Array {
  const rows = [
    ['File No', 'ID No.', 'Name', 'Cabinet No.', 'Present Status', 'Paid Amount', 'Remaining Amount to be Paid'],
    [1, 'A-1', 'राम सुवेदी (Ram Subedi)', 'Cabin-01', 'Paid', 1000, 0],
    [2, 'A-1', 'सीता पौडेल (Sita Poudel)', 'Cabin-02', 'Paid', 2500.5, 40],
  ];
  const data = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => c('ABCDEFG'[j] + (i + 1), v)).join('')}${i ? `<c r="H${i + 1}"><f>F${i + 1}*2</f><v>0</v></c>` : ''}</row>`).join('');
  const files: Record<string, string> = {
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Files &amp; Cabinets" sheetId="1" r:id="rId1"/></sheets><calcPr/></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet><dimension ref="A1:H3"/><sheetData>${data}</sheetData><autoFilter ref="A1:G3"/></worksheet>`,
    'custom/keep.bin': 'untouched',
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}
const load = (b: Uint8Array) => buildTable(readXlsx(b).sheets[0]);

test('detects header and column roles', () => {
  const t = load(fixture());
  assert.equal(t.headerRow, 1);
  assert.deepEqual(t.columns.slice(0, 7).map(x => x.role), ['fileNo', 'id', 'name', 'cabinet', 'status', 'paid', 'remaining']);
  assert.equal(t.records.length, 2);
});
test('statistics and audit', () => {
  const t = load(fixture());
  assert.equal(stats(t).paid, 3500.5);
  const codes = audit(t).map(i => i.code);
  assert.ok(codes.includes('Duplicate ID'));
  assert.ok(codes.includes('Paid but still due'));
});
test('search tolerates spelling, script and typos', () => {
  const ix = buildIndex(load(fixture()));
  for (const q of ['paudel', 'poudel', 'पौडेल', 'sita poudle', '2']) assert.equal(search(ix, q)[0]?.row, 3, q);
  assert.equal(search(ix, 'suvedi')[0]?.row, 2);
  assert.equal(search(ix, 'zzzz').length, 0);
});
test('writer changes only the target cell, guards formulas and stale values', () => {
  const src = fixture();
  const { bytes } = applyChanges(src, [{ sheet: 'Files & Cabinets', row: 2, col: 3, value: 'Cabin-09 <&>', expected: 'Cabin-01' }]);
  assert.equal(load(bytes).records[0].cells[3], 'Cabin-09 <&>');
  assert.equal(strFromU8(unzipSync(bytes)['custom/keep.bin']), 'untouched');
  assert.throws(() => applyChanges(src, [{ sheet: 'Files & Cabinets', row: 2, col: 7, value: '1' }]), /formula/);
  assert.throws(() => applyChanges(src, [{ sheet: 'Files & Cabinets', row: 2, col: 3, value: 'x', expected: 'other' }]), /changed/);
});
test('appending a record grows the ranges', () => {
  const { bytes, newRow } = applyChanges(fixture(), [], { sheet: 'Files & Cabinets', headerRow: 1, values: [{ col: 0, value: '3' }, { col: 2, value: 'New Person' }] });
  assert.equal(newRow, 4);
  assert.equal(load(bytes).records.length, 3);
  assert.match(strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']), /autoFilter ref="A1:G4"/);
});
test('text helpers', () => {
  assert.equal(preetiToUnicode("sfo{/t lgsfodf km/kmf/s"), 'कार्यरत निकायमा फरफारक');
  assert.equal(preetiToUnicode('g]kfn'), 'नेपाल');
  assert.deepEqual(parseDate('२०६०/१०/२२'), { y: 2060, m: 10, d: 22 });
  assert.deepEqual(parseDate('13/10/2057'), { y: 2057, m: 10, d: 13 });
  assert.equal(parseAmount('1,96,75,100.07'), 19675100.07);
  assert.equal(parseAmount('12 / 13'), null);
  assert.equal(readCsv(strToU8('a,b\n"x,y",2\n')).sheets[0].rows.get(2)![0].text, 'x,y');
});

/** A workbook with the awkward features that once caused trouble. */
function tricky(rows?: string): Uint8Array {
  const data = rows ?? `<row r="1">${c('A1', 'File No')}${c('B1', 'Name')}${c('C1', 'Paid Amount')}${c('D1', 'Permanent Date')}</row>` +
    `<row r="2">${c('A2', '007')}${c('B2', 'g]kfn', 1)}${c('C2', 100)}${c('D2', 45000, 2)}</row>` +
    `<row r="3">${c('A3', 'x')}${c('B3', 'Y')}${c('C3', 50)}</row>` +
    `<row r="4">${c('B4', 'Total')}<c r="C4"><f>SUM(C2:C3)</f><v>150</v></c></row>`;
  const files = {
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/styles.xml': '<styleSheet><fonts><font><name val="Arial"/></font><font><name val="Preeti"/></font></fonts><cellXfs><xf numFmtId="0"/><xf numFmtId="0" fontId="1"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${data}</sheetData><mergeCells><mergeCell ref="A3:B3"/></mergeCells></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}
const sheetXml = (b: Uint8Array) => strFromU8(unzipSync(b)['xl/worksheets/sheet1.xml']);
const set = (row: number, col: number, value: string) => applyChanges(tricky(), [{ sheet: 'S', row, col, value }]).bytes;

test('total rows are not records', () => {
  const t = load(tricky());
  assert.equal(t.records.length, 2);
  assert.equal(stats(t).paid, 150);
  assert.deepEqual(t.totals, [4]);
  assert.throws(() => applyChanges(tricky(), [], { sheet: 'S', headerRow: 1, values: [{ col: 0, value: '9' }] }), /Total row/);
});
test('cell types survive editing', () => {
  assert.match(sheetXml(set(2, 0, '012')), /r="A2"[^>]*t="inlineStr"/);
  assert.match(sheetXml(set(2, 3, '2023-05-01')), /<c r="D2" s="2"><v>45047<\/v>/);
  assert.match(sheetXml(set(2, 3, '2080-02-32')), /r="D2"[^>]*t="inlineStr"/);
});
test('unsafe targets are refused', () => {
  assert.throws(() => set(2, 1, 'Paid'), /Preeti/);
  assert.throws(() => set(3, 1, 'lost'), /merged/);
  assert.equal(load(tricky()).records[0].locks[1], 'legacy');
  assert.throws(() => applyChanges(tricky(`<row>${c('A1', 'Name')}</row><row>${c('A2', 'b')}</row>`), [{ sheet: 'S', row: 2, col: 0, value: 'c' }]), /without numbers/);
});
test('save keeps a backup, undo works in steps and never erases outside edits', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'abh-'));
  const file = path.join(dir, 'book.xlsx');
  await fs.writeFile(file, fixture());
  await fs.mkdir(path.join(dir, 'Abhilekh Backups'));
  await fs.writeFile(path.join(dir, 'Abhilekh Backups', 'book.old.xlsx'), 'keep me');
  const value = async () => load(new Uint8Array(await fs.readFile(file))).records[0].cells[3];
  const edit = (v: string, mtime: number) => saveWorkbook(file, [{ sheet: 'Files & Cabinets', row: 2, col: 3, value: v }], undefined, mtime);
  const first = await edit('B', (await readWorkbook(file)).mtime);
  await edit('C', first.mtime);
  await assert.rejects(edit('D', first.mtime - 5000), /changed by another/);
  await undoSave(file); assert.equal(await value(), 'B');
  await undoSave(file); assert.equal(await value(), 'Cabin-01');
  await edit('E', (await readWorkbook(file)).mtime);
  await fs.utimes(file, new Date(), new Date(Date.now() + 60000));
  await assert.rejects(undoSave(file), /edited after/);
  assert.ok((await fs.readdir(path.join(dir, 'Abhilekh Backups'))).includes('book.old.xlsx'));
  await fs.rm(dir, { recursive: true });
});

test('file sheet prints only real details and can require a complete entry', async () => {
  const { sheetData, missing, detail } = await import('../src/core/filesheet');
  assert.equal(detail(' NA '), ''); assert.equal(detail('—'), ''); assert.equal(detail('S- FP'), 'S- FP');
  const roles = ['fileNo', 'name', 'office', 'post', 'permanentDate', 'resignDate', 'fromDate', 'toDate'] as const;
  const table = { sheet: 's', headerRow: 1, totals: [], records: [], columns: roles.map((role, index) => ({ index, role, header: role, kind: 'text' as const, confidence: 1 })) };
  const rec = (cells: string[]) => ({ row: 2, cells, locks: [], group: '' });
  const full = sheetData(table, rec(['1', 'A', 'B', 'C', '2060-01-01', '2064-01-01', '2062-01-01', '2063-01-01']));
  assert.deepEqual(missing(full), []);
  const partial = sheetData(table, rec(['2', 'A', 'B', 'C', '2060-01-01', 'NA', '', '2063-01-01']));
  assert.deepEqual(missing(partial), ['resignDate', 'fromDate']);
  assert.equal('resignDate' in partial, false);
});
