import { h, render, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { api } from './api';
import { t } from './i18n';

export function Modal({ title, children, onClose, wide }: { title: string; children: ComponentChildren; onClose: () => void; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  return <div class="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div class={wide ? 'modal wide' : 'modal'} role="dialog" aria-label={title}><header><h3>{title}</h3><button class="icon" onClick={onClose}>✕</button></header>{children}</div>
  </div>;
}
export interface Col<T> { key: string; title: string; width: number; get: (row: T) => string; align?: 'right'; render?: (row: T) => ComponentChildren }
const ROW = 36;
/** Only the visible rows exist in the DOM, so tens of thousands of records stay smooth. */
export function VirtualTable<T>({ rows, cols, onRow, sortable = true }: { rows: T[]; cols: Col<T>[]; onRow?: (r: T, col: string) => void; sortable?: boolean }) {
  const [top, setTop] = useState(0), [height, setHeight] = useState(600), [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const o = new ResizeObserver(e => setHeight(e[0].contentRect.height)); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => { if (box.current) box.current.scrollTop = 0; }, [rows.length]);
  const col = sort && cols.find(c => c.key === sort.key);
  const data = col ? [...rows].sort((a, b) => sort!.dir * col.get(a).localeCompare(col.get(b), undefined, { numeric: true })) : rows;
  const from = Math.max(0, Math.floor(top / ROW) - 8), to = Math.min(data.length, Math.ceil((top + height) / ROW) + 8);
  const grid = cols.map(c => `minmax(${c.width}px, ${c.width}fr)`).join(' '), min = cols.reduce((n, c) => n + c.width, 0);
  return <div class="vt" ref={box} onScroll={e => setTop(e.currentTarget.scrollTop)}>
    <div class="vt-head" style={{ gridTemplateColumns: grid, minWidth: `${min}px` }}>{cols.map(c =>
      <div class={c.align ?? ''} onClick={() => sortable && setSort(s => s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}>{c.title}{sort?.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</div>)}</div>
    <div style={{ height: `${data.length * ROW}px`, position: 'relative', minWidth: `${min}px` }}>
      {data.slice(from, to).map((r, i) => <div class="vt-row" style={{ top: `${(from + i) * ROW}px`, gridTemplateColumns: grid }}>
        {cols.map(c => <div class={c.align ?? ''} title={c.get(r)} onClick={() => onRow?.(r, c.key)}>{c.render ? c.render(r) : c.get(r)}</div>)}</div>)}
    </div>
    {!data.length && <p class="empty">Nothing to show.</p>}
  </div>;
}
/** Renders content into the print-only layer, then prints it or saves it as PDF. */
export async function printDocument(content: ComponentChildren, pageCss: string, mode: 'print' | 'pdf', name: string, prepare?: (root: HTMLElement) => void) {
  const root = document.getElementById('print-root')!, style = document.getElementById('page-style')!;
  style.textContent = pageCss;
  render(<div>{content}</div>, root);
  document.body.classList.add('printing');
  try {
    await document.fonts.ready;
    await new Promise(r => setTimeout(r, 80));
    prepare?.(root);
    if (mode === 'pdf') await api.pdf(name); else await api.print();
  } finally { document.body.classList.remove('printing'); render(null, root); }
}
export function ListDocument({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return <div class="doc"><h2>{title}</h2><p>{rows.length} {t('records')} · {new Date().toLocaleDateString()}</p>
    <table><thead><tr>{head.map(c => <th>{c}</th>)}</tr></thead><tbody>{rows.map(r => <tr>{r.map(c => <td>{c}</td>)}</tr>)}</tbody></table></div>;
}
export const A4 = '@page { size: A4 landscape; margin: 10mm }';
export const toCsv = (head: string[], rows: string[][]) =>
  // A leading =, +, - or @ is neutralised so exported text can never run as a formula.
  [head, ...rows].map(r => r.map(v => { const s = /^[=+\-@]/.test(v) && !/^-?[\d.,]+$/.test(v) ? "'" + v : v; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
