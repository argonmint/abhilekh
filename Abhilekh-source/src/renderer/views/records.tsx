import { h } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Rec, Table } from '../../core/types';
import { amount, colOf, get } from '../../core/analyze';
import { search } from '../../core/search';
import { money } from '../../core/nepali';
import { A4, ListDocument, Modal, PageHead, VirtualTable, highlight, printDocument, toCsv, useDebounced, type Col } from '../ui';
import { Icon } from '../icons';
import type { Actions, Filter, Model } from '../ctx';
import { api } from '../api';
import { t } from '../i18n';

const WIDTH: Partial<Record<string, number>> = { fileNo: 80, id: 90, name: 290, cabinet: 100, status: 190, office: 210, subject: 160, post: 130, email: 210, remarks: 260, paid: 130, remaining: 130 };
const ORDER = ['fileNo', 'cabinet', 'name', 'id', 'status', 'office', 'post', 'subject', 'remaining', 'paid'];
export function columns(table: Table, all = false): Col<Rec>[] {
  const rank = (r: string) => (ORDER.indexOf(r) + 1) || 99;
  const list = all ? table.columns : [...table.columns].sort((a, b) => rank(a.role) - rank(b.role));
  return list.map(c => ({
    key: String(c.index), title: c.header, width: WIDTH[c.role] ?? 130, align: c.kind === 'number' && ['paid', 'remaining', 'benefit', 'total'].includes(c.role) ? 'right' as const : undefined,
    get: (r: Rec) => r.cells[c.index],
    render: c.role === 'status' ? (r: Rec) => <span class={`pill g-${r.group.replace(/\W+/g, '-')}`}>{r.cells[c.index] || r.group}</span>
      : ['paid', 'remaining', 'benefit', 'total'].includes(c.role) ? (r: Rec) => { const s = r.cells[c.index]; return s && !Number.isNaN(Number(s)) ? money(Number(s)) : s; }
      : c.role === 'name' ? (r: Rec, q?: string) => <span>{r.color && <i class={`dot c-${r.color}`} />}{highlight(r.cells[c.index], q)}</span> : undefined,
  }));
}
export function Records({ m, a, filter }: { m: Model; a: Actions; filter: Filter }) {
  const [query, setQuery] = useState(filter.query ?? ''), [status, setStatus] = useState(filter.status ?? ''), [cabinet, setCabinet] = useState(filter.cabinet ?? ''), [only, setOnly] = useState(filter.rows);
  const [hidden, setHidden] = useState<number[]>(m.settings.hidden ?? []), [picking, setPicking] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  // The column list stays open until a click or Escape outside it.
  useEffect(() => {
    if (!picking) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menu.current?.contains(e.target as Node)) setPicking(false); };
    addEventListener('mousedown', away); addEventListener('keydown', away);
    return () => { removeEventListener('mousedown', away); removeEventListener('keydown', away); };
  }, [picking]);
  const [picked, setPicked] = useState(() => new Set<number>());
  const T = m.main, q = useDebounced(query, m.main.records.length > 3000 ? 120 : 0);
  const found = useMemo(() => {
    const set = only && new Set(only);
    return search(m.index, q).filter(r => (!cabinet || get(T, r, 'cabinet') === cabinet) && (!set || set.has(r.row)));
  }, [m.index, q, cabinet, only]);
  const counts = useMemo(() => found.reduce((n, r) => (r.group ? n.set(r.group, (n.get(r.group) ?? 0) + 1) : n), new Map<string, number>()), [found]);
  const rows = useMemo(() => (status ? found.filter(r => r.group === status) : found), [found, status]);
  const all = useMemo(() => columns(T), [T]), cols = useMemo(() => all.filter(c => !hidden.includes(Number(c.key))), [all, hidden]);
  // Actions apply to the ticked rows, or to everything listed when nothing is ticked.
  const targets = () => (picked.size ? T.records.filter(r => picked.has(r.row)) : rows);
  const head = cols.map(c => c.title), body = () => targets().map(r => cols.map(c => c.get(r)));
  const exportCsv = () => api.exportCsv('records.csv', toCsv(head, body())).then(p => p && a.toast('CSV saved'), e => a.toast(e.message, true));
  const print = () => printDocument(<ListDocument title={m.file.name} head={head.slice(0, 7)} rows={body().map(r => r.slice(0, 7))} />, A4, 'print', 'records.pdf', undefined, { pageSize: 'A4', landscape: true }).catch(e => a.toast(e.message, true));
  const due = useMemo(() => rows.reduce((n, r) => n + amount(T, r, 'remaining'), 0), [rows]);
  const top = q.trim() && rows[0];
  const toggle = (i: number) => { const next = hidden.includes(i) ? hidden.filter(x => x !== i) : [...hidden, i]; setHidden(next); a.remember({ hidden: next }); };
  const clear = () => { setQuery(''); setStatus(''); setCabinet(''); setOnly(undefined); };
  return <section class="page fill">
    <PageHead title={t('Records')} sub={`${rows.length} of ${T.records.length} shown${due > 0 ? `, रु ${money(due)} still to pay` : ''}`}>
      <button class="primary" onClick={() => a.openRecord(T, null)}><Icon name="plus" />{t('Add record')}</button>
    </PageHead>
    <div class="toolbar">
      <div class="searchbox"><Icon name="search" /><input autofocus value={query} placeholder={t('Search name, ID, file no, campus…')} onInput={e => setQuery(e.currentTarget.value)}
        onKeyDown={e => { if (e.key === 'Escape') setQuery(''); if (e.key === 'Enter' && rows[0]) a.openRecord(T, rows[0]); }} /></div>
      {colOf(T, 'cabinet') !== undefined && <select value={cabinet} onChange={e => setCabinet(e.currentTarget.value)}><option value="">{t('All cabinets')}</option>{m.stats.byCabinet.map(([c]) => <option value={c} selected={c === cabinet}>{c}</option>)}</select>}
      {(query || status || cabinet || only) && <button onClick={clear}>{t('Clear filters')}</button>}
      <span class="spacer" />
      <button onClick={() => a.stickers(targets().map(r => r.row), 'sheet')} disabled={!rows.length}><Icon name="sheet" />File sheets</button>
      <button onClick={() => a.stickers(targets().map(r => r.row), 'label')} disabled={!rows.length}><Icon name="stickers" />Labels</button>
      <div class="menu" ref={menu}><button title={t('Columns')} onClick={() => setPicking(!picking)}><Icon name="columns" /></button>
        {picking && <div class="menu-list">{all.map(c => <label class="check"><input type="checkbox" checked={!hidden.includes(Number(c.key))} onChange={() => toggle(Number(c.key))} />{c.title}</label>)}</div>}</div>
      <button title={t('Export CSV')} onClick={exportCsv}><Icon name="download" /></button>
      <button title={t('Print')} onClick={print}><Icon name="print" /></button>
    </div>
    {counts.size > 0 && <div class="chips">
      <button class={status ? 'chip' : 'chip on'} onClick={() => setStatus('')}>{t('All status')} <b>{found.length}</b></button>
      {[...counts].sort((x, y) => y[1] - x[1]).map(([s, n]) => <button class={status === s ? 'chip on' : 'chip'} onClick={() => setStatus(status === s ? '' : s)}>{s} <b>{n}</b></button>)}
      {only && <button class="chip on" onClick={() => setOnly(undefined)}>{only.length} {t('selected')} ✕</button>}</div>}
    {top && get(T, top, 'cabinet') && <div class="answer" onClick={() => a.openRecord(T, top)}>
      {get(T, top, 'fileNo') && <b>File {get(T, top, 'fileNo')}</b>} → <b class="cab">{get(T, top, 'cabinet')}</b> <span>{get(T, top, 'name')}</span></div>}
    {picked.size > 0 && <div class="selection"><b>{picked.size} ticked</b><span>Buttons above now apply to these files only.</span><span class="spacer" /><button onClick={() => setPicked(new Set())}>Untick all</button></div>}
    <VirtualTable rows={rows} cols={cols} query={q} onRow={r => a.openRecord(T, r)} pick={{ id: r => r.row, picked, set: setPicked }} />
  </section>;
}
export function RecordEditor({ table, rec, prefill, a, onClose }: { table: Table; rec: Rec | null; prefill?: Record<number, string>; a: Actions; onClose: () => void }) {
  const [vals, setVals] = useState<Record<number, string>>(() => Object.fromEntries(table.columns.map(c => [c.index, rec?.cells[c.index] ?? prefill?.[c.index] ?? ''])));
  const [leaving, setLeaving] = useState(false);
  const changed = table.columns.filter(c => vals[c.index] !== (rec?.cells[c.index] ?? '') && !rec?.locks[c.index]);
  const submit = () => {
    if (!changed.length) return;
    const summary = changed.map(c => [c.header, rec?.cells[c.index] ?? '', vals[c.index]]);
    if (rec) a.commit(changed.map(c => ({ sheet: table.sheet, row: rec.row, col: c.index, value: vals[c.index].trim(), expected: rec.cells[c.index] })), undefined, summary);
    else a.commit([], { sheet: table.sheet, headerRow: table.headerRow, values: changed.map(c => ({ col: c.index, value: vals[c.index].trim() })) }, summary);
  };
  const close = () => (changed.length ? setLeaving(true) : onClose());
  const copy = () => navigator.clipboard.writeText(table.columns.filter(c => vals[c.index]).map(c => `${c.header}: ${vals[c.index]}`).join('\n')).then(() => a.toast('Details copied'), () => a.toast('Could not copy', true));
  const title = rec ? rec.cells[colOf(table, 'name') ?? -1] || `Row ${rec.row}` : t('Add record');
  return <Modal title={title} onClose={close} drawer>
    <form class="form" onSubmit={e => { e.preventDefault(); submit(); }} onKeyDown={e => { if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); submit(); } }}>
      {table.columns.map(c => {
        const lock = rec?.locks[c.index], dirty = changed.includes(c);
        return <label class={`${['remarks', 'name', 'email'].includes(c.role) ? 'full' : ''} ${dirty ? 'dirty' : ''}`}>
          <span>{c.header}{lock && <em title={lock === 'formula' ? 'Calculated by a formula' : 'Typed in a Preeti font: edit in Excel'}> <Icon name="lock" size={11} /> {lock === 'formula' ? 'formula' : 'Preeti'}</em>}</span>
          <input value={vals[c.index]} disabled={!!lock} onInput={e => setVals({ ...vals, [c.index]: e.currentTarget.value })} /></label>;
      })}
      <button type="submit" hidden />
    </form>
    {leaving && <div class="warn">{t('You have unsaved changes.')} <button onClick={onClose}>{t('Discard')}</button><button onClick={() => setLeaving(false)}>{t('Keep editing')}</button></div>}
    <footer>{rec && <button onClick={() => { a.stickers([rec.row], 'sheet'); onClose(); }}><Icon name="sheet" />File sheet</button>}
      {rec && <button onClick={() => { a.stickers([rec.row], 'label'); onClose(); }}><Icon name="stickers" />Label</button>}
      <button title="Copy details" onClick={copy}><Icon name="copy" /></button><span class="spacer" />
      <button onClick={close}>{t('Cancel')}</button><button class="primary" disabled={!changed.length} onClick={submit}>{t('Save')}{changed.length > 0 && ` (${changed.length})`}</button></footer>
  </Modal>;
}
