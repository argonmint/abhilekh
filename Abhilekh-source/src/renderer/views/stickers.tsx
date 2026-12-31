import { h } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import type { Rec } from '../../core/types';
import { colOf, get } from '../../core/analyze';
import { asciiDigits } from '../../core/nepali';
import { printDocument, useDebounced } from '../ui';
import { Icon } from '../icons';
import type { Actions, Model } from '../ctx';
import { api } from '../api';
import { t } from '../i18n';

interface Line { field: string; on: boolean; size: number; bold: boolean; prefix: string }
interface Layout { pageW: number; pageH: number; cols: number; rows: number; w: number; h: number; left: number; top: number; gapX: number; gapY: number }
export interface Design { layoutName: string; layout: Layout; lines: Line[]; border: boolean; qr: boolean; heading: string; align: 'center' | 'left' }
type Data = Record<string, string>;

const a4 = (cols: number, rows: number, w: number, hh: number, gapX = 0, gapY = 0): Layout => ({ pageW: 210, pageH: 297, cols, rows, w, h: hh, gapX, gapY, left: +((210 - cols * w - (cols - 1) * gapX) / 2).toFixed(2), top: +((297 - rows * hh - (rows - 1) * gapY) / 2).toFixed(2) });
const roll = (w: number, hh: number): Layout => ({ pageW: w, pageH: hh, cols: 1, rows: 1, w, h: hh, left: 0, top: 0, gapX: 0, gapY: 0 });
const LAYOUTS: Record<string, Layout> = {
  'A4 · 24 labels (3×8)': a4(3, 8, 63.5, 33.9, 2.5), 'A4 · 14 labels (2×7)': a4(2, 7, 99.1, 38.1, 2.5), 'A4 · 40 labels (4×10)': a4(4, 10, 48.5, 25.4, 2),
  'A4 · 8 large (2×4)': a4(2, 4, 99.1, 67.7, 2.5), 'Label printer 50×25 mm': roll(50, 25), 'Label printer 100×50 mm': roll(100, 50),
};
const line = (field: string, size: number, bold = false, prefix = '', on = true): Line => ({ field, on, size, bold, prefix });
const PRESETS: Record<string, Line[]> = {
  'File number only': [line('fileNo', 34, true)],
  'File number + Cabinet': [line('fileNo', 26, true, 'FILE '), line('cabinet', 15, true)],
  'File + Cabinet + Name': [line('fileNo', 22, true, 'FILE '), line('cabinet', 12, true), line('name', 9)],
  'Full details': [line('fileNo', 18, true, 'FILE '), line('cabinet', 11, true), line('name', 9, true), line('id', 8, false, 'ID '), line('office', 8)],
};
const DEFAULT: Design = { layoutName: 'A4 · 24 labels (3×8)', layout: LAYOUTS['A4 · 24 labels (3×8)'], lines: PRESETS['File number + Cabinet'], border: true, qr: false, heading: '', align: 'center' };

function Sticker({ d, data }: { d: Design; data: Data }) {
  const svg = useMemo(() => { if (!d.qr) return ''; const q = qrcode(0, 'M'); q.addData(unescape(encodeURIComponent([data.fileNo, data.cabinet, data.id].filter(Boolean).join('|') || ' '))); q.make(); return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true }); }, [d.qr, data.fileNo, data.cabinet, data.id]);
  const size = Math.min(d.layout.h - 4, d.layout.w * 0.32);
  return <div class={`sticker ${d.border ? 'bordered' : ''}`} style={{ width: `${d.layout.w}mm`, height: `${d.layout.h}mm` }}>
    <div class="st-text" style={{ textAlign: d.align }}>
      {d.heading && <div class="st-line" style={{ fontSize: '7pt' }}>{d.heading}</div>}
      {d.lines.filter(l => l.on && data[l.field]).map(l => <div class="st-line" style={{ fontSize: `${l.size}pt`, fontWeight: l.bold ? 700 : 400 }}>{l.prefix}{data[l.field]}</div>)}
    </div>
    {svg && <div class="st-qr" style={{ width: `${size}mm`, height: `${size}mm` }} dangerouslySetInnerHTML={{ __html: svg }} />}
  </div>;
}
/** Shrinks text until every label fits, so long names are never cut off. */
function fit(root: HTMLElement) {
  for (const box of root.querySelectorAll<HTMLElement>('.st-text')) {
    const lines = [...box.querySelectorAll<HTMLElement>('.st-line')];
    for (let i = 0; i < 25 && (box.scrollHeight > box.clientHeight + 1 || lines.some(l => l.scrollWidth > l.clientWidth + 1)); i++)
      for (const l of lines) l.style.fontSize = `${parseFloat(l.style.fontSize) * 0.93}pt`;
  }
}
function Pages({ d, items, skip }: { d: Design; items: Data[]; skip: number }) {
  const per = d.layout.cols * d.layout.rows, cells: (Data | null)[] = [...Array(skip % per).fill(null), ...items], L = d.layout;
  return <div>{Array.from({ length: Math.ceil(cells.length / per) }, (_, p) =>
    <div class="label-page" style={{ width: `${L.pageW}mm`, height: `${L.pageH - 0.3}mm`, paddingLeft: `${L.left}mm`, paddingTop: `${L.top}mm` }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${L.cols}, ${L.w}mm)`, gridAutoRows: `${L.h}mm`, columnGap: `${L.gapX}mm`, rowGap: `${L.gapY}mm` }}>
        {cells.slice(p * per, (p + 1) * per).map(c => (c ? <Sticker d={d} data={c} /> : <div />))}
      </div></div>)}</div>;
}
/** "1-24, 30, 41" → set of numbers. */
export function parseRanges(s: string): Set<string> {
  const out = new Set<string>();
  for (const part of asciiDigits(s).split(/[,;\s]+/)) {
    const m = /^(\d+)-(\d+)$/.exec(part);
    if (m) for (let i = +m[1]; i <= Math.min(+m[2], +m[1] + 5000); i++) out.add(String(i));
    else if (part) out.add(part);
  }
  return out;
}
export function StickerStudio({ m, a, rows }: { m: Model; a: Actions; rows: number[] }) {
  const T = m.main;
  const [design, setDesign] = useState<Design>(DEFAULT);
  const [source, setSource] = useState(rows.length ? 'selected' : 'range'), [range, setRange] = useState('1-24'), [cab, setCab] = useState(m.stats.byCabinet[0]?.[0] ?? '');
  const [skip, setSkip] = useState(0), [copies, setCopies] = useState(1);
  const nextNo = useMemo(() => String(T.records.reduce((n, r) => Math.max(n, Number(asciiDigits(get(T, r, 'fileNo'))) || 0), 0) + 1), [T]);
  const [fresh, setFresh] = useState<Data>({ fileNo: nextNo, cabinet: cab, name: '', id: '', office: '' });
  useEffect(() => { api.store().then(s => s.settings.design && setDesign({ ...DEFAULT, ...s.settings.design })); }, []);
  // After a file is added, move on to the next number so it cannot be added twice.
  useEffect(() => setFresh(f => (T.records.some(r => get(T, r, 'fileNo') === f.fileNo) ? { ...f, fileNo: nextNo, name: '', id: '', office: '' } : f)), [nextNo]);
  const wrap = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(600);
  useLayoutEffect(() => { const o = new ResizeObserver(e => setRoom(e[0].contentRect.width)); o.observe(wrap.current!); return () => o.disconnect(); }, []);
  const change = (patch: Partial<Design>) => setDesign(d => ({ ...d, ...patch }));
  // Saved once typing pauses, not on every keystroke.
  const settled = useDebounced(design, 500);
  useEffect(() => { if (settled !== DEFAULT) void api.settings({ design: settled }); }, [settled]);
  const L = design.layout;
  const fields = [['fileNo', 'File No.'], ['cabinet', 'Cabinet'], ['name', 'Name'], ['id', 'ID No.'], ['office', 'Office'], ['post', 'Post'], ['subject', 'Subject'], ['status', 'Status']];
  const toData = (r: Rec): Data => Object.fromEntries(fields.map(([f]) => [f, get(T, r, f as never)]));
  const zoom = Math.min(1.4, room / (L.pageW * 3.7795));
  const overflow = L.left + L.cols * L.w + (L.cols - 1) * L.gapX > L.pageW + 0.5 || L.top + L.rows * L.h + (L.rows - 1) * L.gapY > L.pageH + 0.5;
  const wanted = source === 'range' ? parseRanges(range) : null;
  const known = new Set(T.records.map(r => asciiDigits(get(T, r, 'fileNo'))));
  const missing = wanted ? [...wanted].filter(n => !known.has(n)) : [];
  const picked: Data[] = source === 'new' ? [fresh]
    : T.records.filter(source === 'all' ? () => true : source === 'cabinet' ? r => get(T, r, 'cabinet') === cab : source === 'selected' ? r => rows.includes(r.row)
      : (set => (r: Rec) => set.has(asciiDigits(get(T, r, 'fileNo'))))(parseRanges(range))).map(toData);
  const items = picked.flatMap(d => Array(Math.max(1, Math.min(copies, 100))).fill(d));
  const preview = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (preview.current) fit(preview.current); });
  const run = (mode: 'print' | 'pdf') => printDocument(<Pages d={design} items={items} skip={skip} />, `@page { size: ${L.pageW}mm ${L.pageH}mm; margin: 0 }`, mode, 'stickers.pdf', fit).catch(e => a.toast(e.message, true));
  const addToExcel = () => {
    const values = T.columns.filter(c => fresh[c.role]).map(c => ({ col: c.index, value: fresh[c.role] }));
    if (T.records.some(r => get(T, r, 'fileNo') === fresh.fileNo)) return a.toast(`File No. ${fresh.fileNo} already exists`, true);
    a.commit([], { sheet: T.sheet, headerRow: T.headerRow, values }, values.map(v => [T.columns.find(c => c.index === v.col)!.header, '', v.value]));
  };
  const num = (key: keyof Layout, label: string) => <label>{label}<input type="number" step="0.1" min="0" value={L[key]} onInput={e => { const v = Number(e.currentTarget.value); if (Number.isFinite(v) && v >= 0 && v <= 420) change({ layoutName: 'Custom', layout: { ...L, [key]: key === 'cols' || key === 'rows' ? Math.max(1, Math.round(v)) : v } }); }} /></label>;
  return <section class="page fill studio">
    <div class="controls">
      <div class="card"><h3>1 · What to print</h3>
        <select value={source} onChange={e => setSource(e.currentTarget.value)}>
          {rows.length > 0 && <option value="selected">Selected records ({rows.length})</option>}
          <option value="range">File number range</option><option value="cabinet">One cabinet</option><option value="all">All records</option><option value="new">A new file</option></select>
        {source === 'range' && <input value={range} placeholder="e.g. 1-24, 30" onInput={e => setRange(e.currentTarget.value)} />}
        {source === 'cabinet' && <select value={cab} onChange={e => setCab(e.currentTarget.value)}>{m.stats.byCabinet.map(([c]) => <option>{c}</option>)}</select>}
        {source === 'new' && <div class="form">{fields.slice(0, 5).map(([f, label]) => <label>{label}<input value={fresh[f]} onInput={e => setFresh({ ...fresh, [f]: e.currentTarget.value })} /></label>)}
          <button class="full" onClick={addToExcel} disabled={!fresh.fileNo}>Also add this file to Excel</button></div>}
      </div>
      <div class="card"><h3>2 · What the sticker says</h3>
        <div class="chips">{Object.entries(PRESETS).map(([n, lines]) => <button class="chip" onClick={() => change({ lines })}>{n}</button>)}</div>
        {fields.map(([f, label]) => {
          const l = design.lines.find(x => x.field === f);
          const set = (patch: Partial<Line>) => change({ lines: l ? design.lines.map(x => x.field === f ? { ...x, ...patch } : x) : [...design.lines, { ...line(f, 10), ...patch }] });
          return <div class="line-edit"><label class="check"><input type="checkbox" checked={!!l?.on} onChange={e => set({ on: e.currentTarget.checked })} />{label}</label>
            {l?.on && <span><input class="pre" value={l.prefix} placeholder="prefix" onInput={e => set({ prefix: e.currentTarget.value })} />
              <input type="number" min="5" max="72" value={l.size} title="Size (pt)" onInput={e => set({ size: Math.min(72, Math.max(5, Number(e.currentTarget.value) || 10)) })} />
              <button class={l.bold ? 'chip on' : 'chip'} onClick={() => set({ bold: !l.bold })}>B</button></span>}</div>;
        })}
        <input value={design.heading} placeholder="Optional heading, e.g. SLMEC" onInput={e => change({ heading: e.currentTarget.value })} />
        <div class="chips"><label class="check"><input type="checkbox" checked={design.border} onChange={e => change({ border: e.currentTarget.checked })} />Border</label>
          <label class="check"><input type="checkbox" checked={design.qr} onChange={e => change({ qr: e.currentTarget.checked })} />QR code</label>
          <label class="check"><input type="checkbox" checked={design.align === 'left'} onChange={e => change({ align: e.currentTarget.checked ? 'left' : 'center' })} />Left align</label></div>
      </div>
      <div class="card"><h3>3 · Paper</h3>
        <select value={design.layoutName} onChange={e => { const n = e.currentTarget.value; change({ layoutName: n, layout: LAYOUTS[n] ?? L }); setSkip(0); }}>{Object.keys(LAYOUTS).map(n => <option>{n}</option>)}<option>Custom</option></select>
        <div class="form">{num('w', 'Width mm')}{num('h', 'Height mm')}{num('cols', 'Columns')}{num('rows', 'Rows')}{num('left', 'Left margin')}{num('top', 'Top margin')}{num('gapX', 'Gap across')}{num('gapY', 'Gap down')}{num('pageW', 'Paper width')}{num('pageH', 'Paper height')}
          <label>Copies each<input type="number" min="1" max="100" value={copies} onInput={e => setCopies(Number(e.currentTarget.value) || 1)} /></label>
          <label>Used labels to skip<input type="number" min="0" value={skip} onInput={e => setSkip(Math.max(0, Number(e.currentTarget.value) || 0))} /></label></div>
      </div>
    </div>
    <div class="preview">
      <div class="toolbar"><b>{items.length} sticker(s) · {Math.ceil((items.length + skip % (L.cols * L.rows)) / (L.cols * L.rows)) || 0} page(s)</b><span class="spacer" />
        <button disabled={!items.length || overflow} onClick={() => run('pdf')}>{t('Save PDF')}</button><button class="primary" disabled={!items.length || overflow} onClick={() => run('print')}><Icon name="print" />{t('Print')}</button></div>
      {overflow && <div class="warn">These labels are larger than the paper. Reduce the size, rows or columns.</div>}
      {missing.length > 0 && <div class="warn">No file with number: {missing.slice(0, 12).join(', ')}{missing.length > 12 ? ` and ${missing.length - 12} more` : ''}</div>}
      <div class="paper-wrap" ref={wrap}><div ref={preview} style={{ zoom }}><Pages d={design} items={items.slice(0, L.cols * L.rows * 3 - skip % (L.cols * L.rows))} skip={skip} /></div></div>
      <small class="hint">Preview shows up to 3 pages. Print at 100% / “Actual size”.</small>
    </div>
  </section>;
}
