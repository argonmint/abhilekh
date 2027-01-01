import { h, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Rec, Role } from '../../core/types';
import { get } from '../../core/analyze';
import { asciiDigits } from '../../core/nepali';
import { search } from '../../core/search';
import { REQUIRED, SHEET_FIELDS, fieldLabel, missing, sheetData, type SheetData, type SheetField } from '../../core/filesheet';
import { PageHead, printDocument, useDebounced, type Paper } from '../ui';
import { Icon } from '../icons';
import type { Actions, Model, StickerKind } from '../ctx';
import { api } from '../api';
import { t } from '../i18n';
import { FileSheet, SHEET_DEFAULT, SheetPages, fitSheets, perPage, qrSvg, sheetPageCss, type SheetDesign } from './filesheet';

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
const LABEL_FIELDS: [Role, string][] = [['fileNo', 'File No.'], ['cabinet', 'Cabinet'], ['name', 'Name'], ['id', 'ID No.'], ['office', 'Office'], ['post', 'Post'], ['subject', 'Subject'], ['status', 'Status']];
const NEW_FIELDS: Role[] = ['fileNo', 'id', 'name', 'post', 'subject', 'office', 'cabinet', 'permanentDate', 'resignDate', 'fromDate', 'toDate'];
const MM = 3.7795;

function Sticker({ d, data }: { d: Design; data: Data }) {
  const svg = useMemo(() => (d.qr ? qrSvg([data.fileNo, data.cabinet, data.id]) : ''), [d.qr, data.fileNo, data.cabinet, data.id]);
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
function fitLabels(root: HTMLElement) {
  for (const box of root.querySelectorAll<HTMLElement>('.st-text')) {
    const lines = [...box.querySelectorAll<HTMLElement>('.st-line')];
    for (let i = 0; i < 25 && (box.scrollHeight > box.clientHeight + 1 || lines.some(l => l.scrollWidth > l.clientWidth + 1)); i++)
      for (const l of lines) l.style.fontSize = `${parseFloat(l.style.fontSize) * 0.93}pt`;
  }
}
function LabelPages({ d, cells }: { d: Design; cells: (Data | null)[] }) {
  const per = d.layout.cols * d.layout.rows, L = d.layout;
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
const Seg = <T extends string>({ value, options, onPick }: { value: T; options: [T, string][]; onPick: (v: T) => void }) =>
  <div class="seg" role="radiogroup">{options.map(([v, text]) => <button role="radio" aria-checked={v === value} class={v === value ? 'on' : ''} onClick={() => onPick(v)}>{text}</button>)}</div>;
const Group = ({ title, children }: { title: string; children: ComponentChildren }) => <div class="group"><h4>{title}</h4>{children}</div>;
const Check = ({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: ComponentChildren }) =>
  <label class="check"><input type="checkbox" checked={on} onChange={e => set(e.currentTarget.checked)} />{children}</label>;

type Source = 'all' | 'range' | 'cabinet' | 'picked' | 'new';

export function StickerStudio({ m, a, rows, kind: wantedKind }: { m: Model; a: Actions; rows: number[]; kind?: StickerKind }) {
  const T = m.main;
  const [kind, setKind] = useState<StickerKind>(wantedKind ?? 'sheet');
  const [design, setDesign] = useState<Design>(DEFAULT), [sheet, setSheet] = useState<SheetDesign>(SHEET_DEFAULT);
  const [source, setSource] = useState<Source>(rows.length ? 'picked' : 'all'), [range, setRange] = useState('1-24'), [cab, setCab] = useState(m.stats.byCabinet[0]?.[0] ?? '');
  const [picked, setPicked] = useState(() => new Set(rows)), [find, setFind] = useState('');
  const [onlyComplete, setOnlyComplete] = useState(false);
  const [skip, setSkip] = useState(0), [copies, setCopies] = useState(1), [page, setPage] = useState(0), [zoomBy, setZoomBy] = useState(1);
  const nextNo = useMemo(() => String(T.records.reduce((n, r) => Math.max(n, Number(asciiDigits(get(T, r, 'fileNo'))) || 0), 0) + 1), [T]);
  const [fresh, setFresh] = useState<Data>({ fileNo: nextNo, cabinet: '' });
  const [ready, setReady] = useState(false);
  useEffect(() => { api.store().then(s => {
    if (s.settings.design) setDesign({ ...DEFAULT, ...s.settings.design });
    if (s.settings.fileSheet) setSheet({ ...SHEET_DEFAULT, ...s.settings.fileSheet });
    setReady(true);
  }); }, []);
  // Saved once typing pauses, and only after the stored design has been read.
  const settledLabel = useDebounced(design, 500), settledSheet = useDebounced(sheet, 500);
  useEffect(() => { if (ready && settledLabel !== DEFAULT) void api.settings({ design: settledLabel }); }, [settledLabel]);
  useEffect(() => { if (ready && settledSheet !== SHEET_DEFAULT) void api.settings({ fileSheet: settledSheet }); }, [settledSheet]);
  // After a file is added, move on to the next number so it cannot be added twice.
  useEffect(() => setFresh(f => (T.records.some(r => get(T, r, 'fileNo') === f.fileNo) ? { fileNo: nextNo, cabinet: f.cabinet } : f)), [nextNo]);

  const isSheet = kind === 'sheet', L = design.layout;
  const known = useMemo(() => new Set(T.records.map(r => asciiDigits(get(T, r, 'fileNo')))), [T]);
  const chosen: Rec[] = useMemo(() => {
    if (source === 'new') return [];
    if (source === 'all') return T.records;
    if (source === 'cabinet') return T.records.filter(r => get(T, r, 'cabinet') === cab);
    if (source === 'picked') return T.records.filter(r => picked.has(r.row));
    const set = parseRanges(range);
    return T.records.filter(r => set.has(asciiDigits(get(T, r, 'fileNo'))));
  }, [T, source, cab, picked, range]);
  const notFound = source === 'range' ? [...parseRanges(range)].filter(n => !known.has(n)) : [];
  // The file sheet can be limited to entries that carry every required detail.
  const checked = useMemo(() => chosen.map(r => { const data = sheetData(T, r); return { r, data, gaps: missing(data) }; }), [T, chosen]);
  const skipped = isSheet && onlyComplete ? checked.filter(x => x.gaps.length) : [];
  const repeat = Math.max(1, Math.min(copies, 100));
  const times = <X,>(list: X[]) => list.flatMap(x => Array<X>(repeat).fill(x));
  const sheetItems: SheetData[] = times(source === 'new' ? [fresh as SheetData] : checked.filter(x => !onlyComplete || !x.gaps.length).map(x => x.data));
  const labelItems: Data[] = times(source === 'new' ? [fresh] : chosen.map(r => Object.fromEntries(LABEL_FIELDS.map(([f]) => [f, get(T, r, f)]))));
  const per = isSheet ? perPage(sheet) : L.cols * L.rows;
  const cells: (Data | null)[] = [...Array(skip % (L.cols * L.rows)).fill(null), ...labelItems];
  const count = isSheet ? sheetItems.length : labelItems.length;
  const pages = count ? Math.ceil((isSheet ? sheetItems.length : cells.length) / per) : 0;
  const at = Math.min(page, Math.max(0, pages - 1));
  const overflow = !isSheet && (L.left + L.cols * L.w + (L.cols - 1) * L.gapX > L.pageW + 0.5 || L.top + L.rows * L.h + (L.rows - 1) * L.gapY > L.pageH + 0.5);

  const stage = useRef<HTMLDivElement>(null), paper = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 600, h: 600 });
  useLayoutEffect(() => { const o = new ResizeObserver(e => setRoom({ w: e[0].contentRect.width, h: e[0].contentRect.height })); o.observe(stage.current!); return () => o.disconnect(); }, []);
  const pageW = isSheet ? 210 : L.pageW, pageH = isSheet ? (sheet.paper === 'a4x2' ? 297 : 148) : L.pageH;
  const zoom = Math.max(0.1, Math.min(room.w / (pageW * MM), room.h / (pageH * MM), 1.5)) * zoomBy;
  // Only the page on screen is laid out, so previewing hundreds of files stays instant.
  useLayoutEffect(() => { if (paper.current) (isSheet ? fitSheets : fitLabels)(paper.current); });

  const run = (mode: 'print' | 'pdf') => {
    const media: Paper = isSheet ? (sheet.paper === 'a4x2' ? { pageSize: 'A4' } : { pageSize: 'A5', landscape: true })
      : L.pageW === 210 && L.pageH === 297 ? { pageSize: 'A4' } : { pageSize: { width: Math.round(L.pageW * 1000), height: Math.round(L.pageH * 1000) } };
    return printDocument(isSheet ? <SheetPages d={sheet} items={sheetItems} /> : <LabelPages d={design} cells={cells} />,
      isSheet ? sheetPageCss(sheet) : `@page { size: ${L.pageW}mm ${L.pageH}mm; margin: 0 }`, mode, isSheet ? 'file-sheets.pdf' : 'stickers.pdf',
      isSheet ? fitSheets : fitLabels, { ...media, margins: { marginType: 'none' } }).catch(e => a.toast(e.message, true));
  };
  const addToExcel = () => {
    const values = T.columns.filter(c => fresh[c.role]?.trim()).map(c => ({ col: c.index, value: fresh[c.role].trim() }));
    if (known.has(asciiDigits(fresh.fileNo))) return a.toast(`File No. ${fresh.fileNo} already exists`, true);
    a.commit([], { sheet: T.sheet, headerRow: T.headerRow, values }, values.map(v => [T.columns.find(c => c.index === v.col)!.header, '', v.value]));
  };
  const change = (patch: Partial<Design>) => setDesign(d => ({ ...d, ...patch }));
  const tune = (patch: Partial<SheetDesign>) => setSheet(d => ({ ...d, ...patch }));
  const num = (key: keyof Layout, label: string) => <label>{label}<input type="number" step="0.1" min="0" value={L[key]} onInput={e => { const v = Number(e.currentTarget.value); if (Number.isFinite(v) && v >= 0 && v <= 420) change({ layoutName: 'Custom', layout: { ...L, [key]: key === 'cols' || key === 'rows' ? Math.max(1, Math.round(v)) : v } }); }} /></label>;
  const results = source === 'picked' ? search(m.index, find).slice(0, 60) : [];
  const toggle = (row: number, on: boolean) => setPicked(p => { const next = new Set(p); on ? next.add(row) : next.delete(row); return next; });

  return <section class="page fill">
    <PageHead title={t('Stickers')} sub={isSheet ? 'Half-A4 cover sheet for the front of each file' : 'Small labels for spines, folders and drawers'}>
      <Seg value={kind} options={[['sheet', t('File sheet (half A4)')], ['label', t('Labels')]]} onPick={k => { setKind(k); setPage(0); }} />
    </PageHead>
    <div class="studio">
      <div class="controls">
        <Group title="Which files">
          <Seg<Source> value={source} options={[['all', 'All'], ['range', 'Numbers'], ['cabinet', 'Cabinet'], ['picked', 'Choose'], ['new', 'New']]} onPick={s => { setSource(s); setPage(0); }} />
          {source === 'range' && <input value={range} placeholder="e.g. 1-24, 30" aria-label="File numbers" onInput={e => setRange(e.currentTarget.value)} />}
          {source === 'cabinet' && <select value={cab} onChange={e => setCab(e.currentTarget.value)}>{m.stats.byCabinet.map(([c, n]) => <option value={c} selected={c === cab}>{c} ({n})</option>)}</select>}
          {source === 'picked' && <div class="picker">
            <input value={find} placeholder={t('Search name, ID, file no, campus…')} onInput={e => setFind(e.currentTarget.value)} />
            <div class="pick-list">{results.map(r => <Check on={picked.has(r.row)} set={v => toggle(r.row, v)}><span>{get(T, r, 'fileNo')} · {get(T, r, 'name')}</span></Check>)}</div>
            <div class="between"><small class="hint">{picked.size} chosen</small><button class="link" disabled={!picked.size} onClick={() => setPicked(new Set())}>Clear</button></div></div>}
          {source === 'new' && <div class="form">{NEW_FIELDS.filter(f => T.columns.some(c => c.role === f)).map(f => <label class={f === 'name' || f === 'office' ? 'full' : ''}>{fieldLabel(f as SheetField)}<input value={fresh[f] ?? ''} onInput={e => setFresh({ ...fresh, [f]: e.currentTarget.value })} /></label>)}
            <button class="full" onClick={addToExcel} disabled={!fresh.fileNo}>Also add this file to Excel</button></div>}
          {isSheet && source !== 'new' && <div class="rule">
            <Seg value={onlyComplete ? 'complete' : 'every'} options={[['every', 'Every file'], ['complete', 'Complete only']]} onPick={v => { setOnlyComplete(v === 'complete'); setPage(0); }} />
            <small class="hint">{onlyComplete ? `Needs ${REQUIRED.map(fieldLabel).join(', ')}.` : 'Prints the details each entry has.'}</small></div>}
        </Group>

        {isSheet ? <div class="groups">
          <Group title="On the sheet">
            <label class="field">Heading<input value={sheet.heading} placeholder="e.g. SLMEC" onInput={e => tune({ heading: e.currentTarget.value })} /></label>
            <div class="two">{SHEET_FIELDS.map(([f, label]) => <Check on={!sheet.hide.includes(f)} set={on => tune({ hide: on ? sheet.hide.filter(x => x !== f) : [...sheet.hide, f] })}>{label}</Check>)}</div>
            <hr />
            <Check on={sheet.cabinet} set={cabinet => tune({ cabinet })}>Also show Cabinet No.</Check>
            <Check on={sheet.qr} set={qr => tune({ qr })}>QR code (file no, cabinet, ID)</Check>
            <Check on={sheet.blanks} set={blanks => tune({ blanks })}>Keep empty details as blanks to write in</Check>
          </Group>
          <Group title="Paper">
            <select value={sheet.paper} onChange={e => { tune({ paper: e.currentTarget.value as SheetDesign['paper'] }); setPage(0); }}>
              <option value="a4x2">A4, two per page (cut across the middle)</option><option value="a5">A5 landscape, one per page</option></select>
            <label class="field">Copies of each<input type="number" min="1" max="100" value={copies} onInput={e => setCopies(Number(e.currentTarget.value) || 1)} /></label>
          </Group>
        </div> : <div class="groups">
          <Group title="On the label">
            <div class="chips">{Object.entries(PRESETS).map(([n, lines]) => <button class={design.lines === lines ? 'chip on' : 'chip'} onClick={() => change({ lines })}>{n}</button>)}</div>
            {LABEL_FIELDS.map(([f, label]) => {
              const l = design.lines.find(x => x.field === f);
              const set = (patch: Partial<Line>) => change({ lines: l ? design.lines.map(x => x.field === f ? { ...x, ...patch } : x) : [...design.lines, { ...line(f, 10), ...patch }] });
              return <div class="line-edit"><Check on={!!l?.on} set={on => set({ on })}>{label}</Check>
                {l?.on && <span><input class="pre" value={l.prefix} placeholder="prefix" onInput={e => set({ prefix: e.currentTarget.value })} />
                  <input type="number" min="5" max="72" value={l.size} title="Size (pt)" onInput={e => set({ size: Math.min(72, Math.max(5, Number(e.currentTarget.value) || 10)) })} />
                  <button class={l.bold ? 'chip on' : 'chip'} title="Bold" onClick={() => set({ bold: !l.bold })}>B</button></span>}</div>;
            })}
            <input value={design.heading} placeholder="Optional heading, e.g. SLMEC" onInput={e => change({ heading: e.currentTarget.value })} />
            <div class="chips"><Check on={design.border} set={border => change({ border })}>Border</Check><Check on={design.qr} set={qr => change({ qr })}>QR code</Check>
              <Check on={design.align === 'left'} set={v => change({ align: v ? 'left' : 'center' })}>Left align</Check></div>
          </Group>
          <Group title="Paper">
            <select value={design.layoutName} onChange={e => { const n = e.currentTarget.value; change({ layoutName: n, layout: LAYOUTS[n] ?? L }); setSkip(0); setPage(0); }}>{Object.keys(LAYOUTS).map(n => <option value={n} selected={n === design.layoutName}>{n}</option>)}<option value="Custom" selected={design.layoutName === 'Custom'}>Custom</option></select>
            <div class="form"><label>Copies of each<input type="number" min="1" max="100" value={copies} onInput={e => setCopies(Number(e.currentTarget.value) || 1)} /></label>
              <label>Used labels to skip<input type="number" min="0" value={skip} onInput={e => setSkip(Math.max(0, Number(e.currentTarget.value) || 0))} /></label></div>
            <details><summary>Sizes and margins (mm)</summary><div class="form">{num('w', 'Width')}{num('h', 'Height')}{num('cols', 'Columns')}{num('rows', 'Rows')}{num('left', 'Left margin')}{num('top', 'Top margin')}{num('gapX', 'Gap across')}{num('gapY', 'Gap down')}{num('pageW', 'Paper width')}{num('pageH', 'Paper height')}</div></details>
          </Group>
        </div>}
      </div>

      <div class="preview">
        <div class="toolbar">
          <div class="tally"><b>{count}</b> {isSheet ? 'sheet(s)' : 'label(s)'} on <b>{pages}</b> page(s)</div><span class="spacer" />
          <div class="pager"><button aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}><Icon name="left" /></button><span>{pages ? at + 1 : 0} / {pages}</span><button aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><Icon name="right" /></button></div>
          <select aria-label="Zoom" value={String(zoomBy)} onChange={e => setZoomBy(Number(e.currentTarget.value))}><option value="1">Fit page</option><option value="1.5">150%</option><option value="2">200%</option></select>
          <button disabled={!count || overflow} onClick={() => run('pdf')}><Icon name="download" />{t('Save PDF')}</button>
          <button class="primary" disabled={!count || overflow} onClick={() => run('print')}><Icon name="print" />{t('Print')}</button></div>
        {overflow && <div class="warn">These labels are larger than the paper. Reduce the size, rows or columns.</div>}
        {notFound.length > 0 && <div class="warn">No file with number: {notFound.slice(0, 12).join(', ')}{notFound.length > 12 ? ` and ${notFound.length - 12} more` : ''}</div>}
        {skipped.length > 0 && <details class="skipped"><summary>{skipped.length} file(s) left out because details are missing</summary>
          <div>{skipped.map(x => <div class="line" onClick={() => a.openRecord(T, x.r)}><span>{x.data.fileNo} · {x.data.name}</span><small>{x.gaps.map(fieldLabel).join(', ')}</small></div>)}</div></details>}
        <div class="paper-wrap" ref={stage}>
          {!count && <p class="empty">{source === 'picked' ? 'Tick the files to print in the list on the left.' : skipped.length ? 'None of these files has every required detail. Choose “Every file” to print them anyway.' : 'No files match. Change “Which files”.'}</p>}
          <div ref={paper} style={{ zoom }}>{count > 0 && (isSheet ? <SheetPages d={sheet} items={sheetItems.slice(at * per, (at + 1) * per)} />
            : <LabelPages d={design} cells={cells.slice(at * per, (at + 1) * per)} />)}</div></div>
        <small class="hint">Print at 100% (“Actual size”) and try one page on plain paper first.</small>
      </div>
    </div>
  </section>;
}
