import { h } from 'preact';
import { useMemo } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { SHEET_FIELDS, type SheetData, type SheetField } from '../../core/filesheet';

export interface SheetDesign { heading: string; paper: 'a4x2' | 'a5'; hide: SheetField[]; blanks: boolean; cabinet: boolean; qr: boolean }
export const SHEET_DEFAULT: SheetDesign = { heading: 'SLMEC', paper: 'a4x2', hide: [], blanks: false, cabinet: false, qr: false };

export function qrSvg(parts: (string | undefined)[]) {
  const q = qrcode(0, 'M');
  q.addData(unescape(encodeURIComponent(parts.filter(Boolean).join('|') || ' '))); q.make();
  return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
}
const label = (f: SheetField) => SHEET_FIELDS.find(x => x[0] === f)![1];

/** One half-A4 (210 × 148 mm) cover sheet. */
export function FileSheet({ d, data }: { d: SheetDesign; data: SheetData }) {
  const show = (f: SheetField) => !d.hide.includes(f) && (d.blanks || !!data[f]);
  const svg = useMemo(() => (d.qr ? qrSvg([data.fileNo, data.cabinet, data.id]) : ''), [d.qr, data.fileNo, data.cabinet, data.id]);
  const dates: SheetField[][] = [['permanentDate', 'resignDate'], ['fromDate', 'toDate']];
  return <div class="fs">
    <div class="fs-body">
      <div class="fs-top">
        <div class="fs-id">
          {d.heading && <div class="fs-heading">{d.heading}</div>}
          {show('id') && <div class="fs-kv"><small>{label('id')}</small><b>{data.id}</b></div>}
          {d.cabinet && data.cabinet && <div class="fs-kv"><small>Cabinet No.</small><b>{data.cabinet}</b></div>}
        </div>
        {svg && <div class="fs-qr" dangerouslySetInnerHTML={{ __html: svg }} />}
        {show('fileNo') && <div class="fs-no"><small>{label('fileNo')}</small><b>{data.fileNo}</b></div>}
      </div>
      {show('name') && <div class="fs-name"><small>{label('name')}</small><b>{data.name}</b></div>}
      {(['post', 'subject', 'office'] as const).filter(show).map(f => <div class="fs-row"><small>{label(f)}</small><b>{data[f]}</b></div>)}
      <div class="fs-dates">{dates.map(pair => pair.some(show) && <div class="fs-pair">{pair.filter(show).map(f => <div><small>{label(f)}</small><b>{data[f]}</b></div>)}</div>)}</div>
    </div>
  </div>;
}
/** Scales a sheet's type down until long values fit. */
export function fitSheets(root: HTMLElement) {
  for (const body of root.querySelectorAll<HTMLElement>('.fs-body')) {
    let size = 13;
    body.style.fontSize = `${size}pt`;
    while (size > 6 && (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1)) body.style.fontSize = `${(size -= 0.4)}pt`;
  }
}
export const perPage = (d: SheetDesign) => (d.paper === 'a4x2' ? 2 : 1);
export const sheetPageCss = (d: SheetDesign) => `@page { size: ${d.paper === 'a4x2' ? '210mm 297mm' : '210mm 148mm'}; margin: 0 }`;
export function SheetPages({ d, items }: { d: SheetDesign; items: SheetData[] }) {
  const per = perPage(d);
  return <div>{Array.from({ length: Math.ceil(items.length / per) }, (_, p) =>
    <div class={`label-page fs-page ${d.paper}`}>{items.slice(p * per, (p + 1) * per).map(data => <FileSheet d={d} data={data} />)}</div>)}</div>;
}
