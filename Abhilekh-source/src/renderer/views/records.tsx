import { h } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Rec, Table } from '../../core/types';
import { amount, colOf, get } from '../../core/analyze';
import { search } from '../../core/search';
import { money } from '../../core/nepali';
import { A4, ListDocument, Modal, VirtualTable, printDocument, toCsv, type Col } from '../ui';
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
      : c.role === 'name' ? (r: Rec) => <span>{r.color && <i class={`dot c-${r.color}`} />}{r.cells[c.index]}</span> : undefined,
  }));
}
export function Records({ m, a, filter }: { m: Model; a: Actions; filter: Filter }) {
  const [query, setQuery] = useState(filter.query ?? ''), [status, setStatus] = useState(filter.status ?? ''), [cabinet, setCabinet] = useState(filter.cabinet ?? ''), [only, setOnly] = useState(filter.rows);
  const T = m.main;
  const rows = useMemo(() => {
    const set = only && new Set(only);
    return search(m.index, query).filter(r => (!status || r.group === status) && (!cabinet || get(T, r, 'cabinet') === cabinet) && (!set || set.has(r.row)));
  }, [m, query, status, cabinet, only]);
  const cols = useMemo(() => columns(T), [T]);
  const head = cols.map(c => c.title), body = () => rows.map(r => cols.map(c => c.get(r)));
  const due = rows.reduce((n, r) => n + amount(T, r, 'remaining'), 0);
  const top = query && rows[0];
  return <section class="page fill">
    <div class="toolbar">
      <input class="search" autofocus value={query} placeholder={t('Search name, ID, file no, campus…')} onInput={e => setQuery(e.currentTarget.value)} />
      {colOf(T, 'cabinet') !== undefined && <select value={cabinet} onChange={e => setCabinet(e.currentTarget.value)}><option value="">{t('All cabinets')}</option>{m.stats.byCabinet.map(([c]) => <option>{c}</option>)}</select>}
      {m.stats.byStatus.length > 0 && <select value={status} onChange={e => setStatus(e.currentTarget.value)}><option value="">{t('All status')}</option>{m.stats.byStatus.map(([s]) => <option>{s}</option>)}</select>}
      {only && <button class="chip" onClick={() => setOnly(undefined)}>{only.length} selected ✕</button>}
      <span class="spacer" />
      <button onClick={() => a.openRecord(T, null)}>＋ {t('Add record')}</button>
      <button onClick={() => a.stickers(rows.map(r => r.row))} disabled={!rows.length}>🏷 {t('Stickers')}</button>
      <button onClick={async () => (await api.exportCsv('records.csv', toCsv(head, body()))) && a.toast('CSV saved')}>{t('Export CSV')}</button>
      <button onClick={() => printDocument(<ListDocument title={m.file.name} head={head.slice(0, 7)} rows={body().map(r => r.slice(0, 7))} />, A4, 'print', 'records.pdf').catch(e => a.toast(e.message, true))}>{t('Print')}</button>
    </div>
    {top && get(T, top, 'cabinet') && <div class="answer" onClick={() => a.openRecord(T, top)}>
      {get(T, top, 'fileNo') && <b>File {get(T, top, 'fileNo')}</b>} → <b class="cab">{get(T, top, 'cabinet')}</b> <span>{get(T, top, 'name')}</span></div>}
    <div class="count">{rows.length} {t('records')}{due > 0 && <span> · {t('Remaining to pay')}: रु {money(due)}</span>}</div>
    <VirtualTable rows={rows} cols={cols} onRow={r => a.openRecord(T, r)} />
  </section>;
}
export function RecordEditor({ table, rec, prefill, a, onClose }: { table: Table; rec: Rec | null; prefill?: Record<number, string>; a: Actions; onClose: () => void }) {
  const [vals, setVals] = useState<Record<number, string>>(() => Object.fromEntries(table.columns.map(c => [c.index, rec?.cells[c.index] ?? prefill?.[c.index] ?? ''])));
  const changed = table.columns.filter(c => vals[c.index] !== (rec?.cells[c.index] ?? '') && !rec?.formula[c.index]);
  const submit = () => {
    const summary = changed.map(c => [c.header, rec?.cells[c.index] ?? '', vals[c.index]]);
    if (rec) a.commit(changed.map(c => ({ sheet: table.sheet, row: rec.row, col: c.index, value: vals[c.index].trim(), expected: rec.cells[c.index] })), undefined, summary);
    else a.commit([], { sheet: table.sheet, headerRow: table.headerRow, values: changed.map(c => ({ col: c.index, value: vals[c.index].trim() })) }, summary);
  };
  const title = rec ? rec.cells[colOf(table, 'name') ?? 0] || `Row ${rec.row}` : t('Add record');
  return <Modal title={title} onClose={onClose} wide>
    <div class="form">{table.columns.map(c => {
      const locked = rec?.formula[c.index];
      return <label class={c.role === 'remarks' || c.role === 'name' ? 'full' : ''}>{c.header}{locked && <em> formula – locked</em>}
        <input value={vals[c.index]} disabled={locked} onInput={e => setVals({ ...vals, [c.index]: e.currentTarget.value })} /></label>;
    })}</div>
    <footer>{rec && <button onClick={() => { a.stickers([rec.row]); onClose(); }}>🏷 {t('Stickers')}</button>}<span class="spacer" />
      <button onClick={onClose}>{t('Cancel')}</button><button class="primary" disabled={!changed.length} onClick={submit}>{t('Save')}</button></footer>
  </Modal>;
}
