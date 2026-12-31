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
