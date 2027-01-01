import { h, render, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from './api';
import { t } from './i18n';
import { Icon } from './icons';

/** `drawer` slides in from the right. Only the topmost dialog answers Escape. */
export function Modal({ title, children, onClose, drawer }: { title: string; children: ComponentChildren; onClose: () => void; drawer?: boolean }) {
  const box = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  // Attached before paint, so an immediate Escape is never lost.
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && [...document.querySelectorAll('[role=dialog]')].at(-1) === box.current) close.current(); };
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); before?.focus(); };
  }, []);
  return <div class={drawer ? 'overlay side' : 'overlay'} onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div ref={box} tabIndex={-1} class={drawer ? 'modal drawer' : 'modal'} role="dialog" aria-modal="true" aria-label={title}>
      <header><h3>{title}</h3><button class="icon" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>{children}</div>
  </div>;
}
/** Marks the searched words inside a cell. */
export function highlight(text: string, query?: string): ComponentChildren {
  const words = query?.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words?.length) return text;
  const re = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(re).map((part, i) => (i % 2 ? <mark>{part}</mark> : part));
}
export function useDebounced<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => { const id = setTimeout(() => setLate(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return late;
}
export interface Col<T> { key: string; title: string; width: number; get: (row: T) => string; align?: 'right'; render?: (row: T, query?: string) => ComponentChildren }
const ROW = 36;
/** Only the visible rows exist in the DOM, so tens of thousands of records stay smooth. */
/** Adds a tick box to every row. */
export interface Pick<T> { id: (row: T) => number; picked: Set<number>; set: (next: Set<number>) => void }
export function VirtualTable<T>({ rows, cols, onRow, sortable = true, query, pick }: { rows: T[]; cols: Col<T>[]; onRow?: (r: T, col: string) => void; sortable?: boolean; query?: string; pick?: Pick<T> }) {
  const [active, setActive] = useState(-1);
  const [top, setTop] = useState(0), [height, setHeight] = useState(600), [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const o = new ResizeObserver(e => setHeight(e[0].contentRect.height)); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => { if (box.current) box.current.scrollTop = 0; setActive(-1); }, [rows.length, query]);
  const col = sort && cols.find(c => c.key === sort.key);
  // Sorting is redone only when the rows or the order change, never while scrolling.
  const data = useMemo(() => {
    if (!col) return rows;
    const collator = new Intl.Collator(undefined, { numeric: true });
    return [...rows].sort((a, b) => sort!.dir * collator.compare(col.get(a), col.get(b)));
  }, [rows, sort?.key, sort?.dir, cols]);
  const move = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && data[active] !== undefined) return onRow?.(data[active], cols[0].key);
    if (e.key === ' ' && pick && data[active] !== undefined) { e.preventDefault(); const id = pick.id(data[active]); return tick([id], !pick.picked.has(id)); }
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(data.length - 1, active + step)), el = box.current!;
    setActive(next);
    if (next * ROW < el.scrollTop) el.scrollTop = next * ROW;
    else if ((next + 2) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (next + 2) * ROW - el.clientHeight;
  };
  const from = Math.max(0, Math.floor(top / ROW) - 8), to = Math.min(data.length, Math.ceil((top + height) / ROW) + 8);
  const grid = (pick ? '44px ' : '') + cols.map(c => `minmax(${c.width}px, ${c.width}fr)`).join(' '), min = cols.reduce((n, c) => n + c.width, pick ? 44 : 0);
  const every = !!pick && rows.length > 0 && rows.every(r => pick.picked.has(pick.id(r)));
  const tick = (ids: number[], on: boolean) => { const next = new Set(pick!.picked); for (const id of ids) on ? next.add(id) : next.delete(id); pick!.set(next); };
  return <div class="vt" ref={box} tabIndex={0} onKeyDown={move} onScroll={e => setTop(e.currentTarget.scrollTop)}>
    <div class="vt-head" style={{ gridTemplateColumns: grid, minWidth: `${min}px` }}>
      {pick && <div class="tick"><input type="checkbox" aria-label="Select all" checked={every} onChange={() => tick(rows.map(pick.id), !every)} /></div>}
      {cols.map(c =>
      <div class={c.align ?? ''} onClick={() => sortable && setSort(s => s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}>{c.title}{sort?.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</div>)}</div>
    <div style={{ height: `${data.length * ROW}px`, position: 'relative', minWidth: `${min}px` }}>
      {data.slice(from, to).map((r, i) => <div class={from + i === active ? 'vt-row active' : 'vt-row'} style={{ top: `${(from + i) * ROW}px`, gridTemplateColumns: grid }}>
        {pick && <div class="tick"><input type="checkbox" aria-label="Select row" checked={pick.picked.has(pick.id(r))} onChange={e => tick([pick.id(r)], e.currentTarget.checked)} /></div>}
        {cols.map(c => <div class={c.align ?? ''} title={c.get(r)} onClick={() => { setActive(from + i); onRow?.(r, c.key); }}>{c.render ? c.render(r, query) : highlight(c.get(r), query)}</div>)}</div>)}
    </div>
    {!data.length && <p class="empty">Nothing to show.</p>}
  </div>;
}
/** Renders content into the print-only layer, then prints it or saves it as PDF. */
/** What the printer is told, so its dialog starts on the right paper. */
export interface Paper { pageSize: 'A4' | 'A5' | { width: number; height: number }; landscape?: boolean; margins?: { marginType: 'none' } }
export async function printDocument(content: ComponentChildren, pageCss: string, mode: 'print' | 'pdf', name: string, prepare?: (root: HTMLElement) => void, paper?: Paper) {
  const root = document.getElementById('print-root')!, style = document.getElementById('page-style')!;
  style.textContent = pageCss;
  render(<div>{content}</div>, root);
  document.body.classList.add('printing');
  try {
    await document.fonts.ready;
    await new Promise(r => setTimeout(r, 80));
    prepare?.(root);
    if (mode === 'pdf') await api.pdf(name); else await api.print(paper);
  } finally { document.body.classList.remove('printing'); render(null, root); }
}
export function ListDocument({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return <div class="doc"><h2>{title}</h2><p>{rows.length} {t('records')} · {new Date().toLocaleDateString()}</p>
    <table><thead><tr>{head.map(c => <th>{c}</th>)}</tr></thead><tbody>{rows.map(r => <tr>{r.map(c => <td>{c}</td>)}</tr>)}</tbody></table></div>;
}
export const A4 = '@page { size: A4 landscape; margin: 10mm }';
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ComponentChildren }) {
  return <header class="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><span class="spacer" />{children}</header>;
}
export const toCsv = (head: string[], rows: string[][]) =>
  // A leading =, +, - or @ is neutralised so exported text can never run as a formula.
  [head, ...rows].map(r => r.map(v => { const s = /^[=+\-@]/.test(v) && !/^-?[\d.,]+$/.test(v) ? "'" + v : v; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
