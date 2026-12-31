import { h } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { amount, colOf, crossCheck, get } from '../../core/analyze';
import { money } from '../../core/nepali';
import type { Rec, Role } from '../../core/types';
import { ROLES } from '../../core/types';
import { Icon } from '../icons';
import { A4, ListDocument, VirtualTable, printDocument, toCsv } from '../ui';
import type { Actions, Model } from '../ctx';
import { api } from '../api';
import { t } from '../i18n';

const need = (what: string) => <section class="page"><p class="empty">No {what} column was detected. Set it under Settings → Column mapping.</p></section>;

function printList(m: Model, a: Actions, title: string, rows: Rec[], roles: Role[], mode: 'print' | 'pdf') {
  const cols = roles.filter(r => colOf(m.main, r) !== undefined).map(r => m.main.columns.find(c => c.role === r)!);
  printDocument(<ListDocument title={title} head={cols.map(c => c.header)} rows={rows.map(r => cols.map(c => r.cells[c.index]))} />, A4, mode, `${title}.pdf`).catch(e => a.toast(e.message, true));
}
export function Cabinets({ m, a }: { m: Model; a: Actions }) {
  const [sel, setSel] = useState(m.stats.byCabinet[0]?.[0] ?? '');
  if (colOf(m.main, 'cabinet') === undefined) return need('cabinet');
  const rows = m.main.records.filter(r => get(m.main, r, 'cabinet') === sel);
  const INDEX: Role[] = ['fileNo', 'id', 'name', 'office', 'status'];
  return <section class="page fill">
    <div class="cab-grid">{m.stats.byCabinet.map(([c, n, due]) => <button class={c === sel ? 'cab-card on' : 'cab-card'} onClick={() => setSel(c)}><b>{c}</b><span>{n} {t('records')}</span>{due > 0 && <small>रु {money(due)} due</small>}</button>)}</div>
    <div class="toolbar"><h3>{sel}</h3><span class="spacer" />
      <button onClick={() => printList(m, a, `Cabinet index – ${sel}`, rows, INDEX, 'print')}>{t('Print index')}</button>
      <button onClick={() => printList(m, a, `Cabinet index – ${sel}`, rows, INDEX, 'pdf')}>{t('Save PDF')}</button>
      <button class="primary" onClick={() => a.stickers(rows.map(r => r.row))}><Icon name="stickers" />{t('Print stickers')}</button></div>
    <VirtualTable rows={rows} cols={INDEX.filter(r => colOf(m.main, r) !== undefined).map(role => ({ key: role, title: m.main.columns.find(c => c.role === role)!.header, width: role === 'name' ? 300 : 140, get: (r: Rec) => get(m.main, r, role) }))} onRow={r => a.openRecord(m.main, r)} />
  </section>;
}
export function FollowUp({ m, a }: { m: Model; a: Actions }) {
  if (colOf(m.main, 'remaining') === undefined) return need('“remaining amount”');
  const roles: Role[] = (['fileNo', 'cabinet', 'name', 'office', 'remaining', 'status', 'email'] as Role[]).filter(r => colOf(m.main, r) !== undefined);
  const cols = roles.map(role => ({ key: role, title: m.main.columns.find(c => c.role === role)!.header, width: role === 'name' ? 280 : 130, align: role === 'remaining' ? 'right' as const : undefined, get: (r: Rec) => role === 'remaining' ? money(amount(m.main, r, role)) : get(m.main, r, role) }));
  const emails = m.stats.dues.map(r => get(m.main, r, 'email')).filter(e => e.includes('@'));
  return <section class="page fill">
    <div class="toolbar"><div class="total">रु {money(m.stats.remaining)}<small>{m.stats.dues.length} {t('records')}</small></div><span class="spacer" />
      {emails.length > 0 && <button onClick={() => navigator.clipboard.writeText(emails.join('; ')).then(() => a.toast(`${emails.length} emails copied`), () => a.toast('Could not copy', true))}>Copy emails</button>}
      <button onClick={async () => (await api.exportCsv('follow-up.csv', toCsv(cols.map(c => c.title), m.stats.dues.map(r => cols.map(c => c.get(r)))))) && a.toast('CSV saved')}>{t('Export CSV')}</button>
      <button onClick={() => printList(m, a, 'Amounts still to be recovered', m.stats.dues, roles, 'print')}>{t('Print')}</button></div>
    <VirtualTable rows={m.stats.dues} cols={cols} onRow={r => a.openRecord(m.main, r)} />
  </section>;
}
export function Audit({ m, a }: { m: Model; a: Actions }) {
  const [tab, setTab] = useState<'issues' | 'cross'>('issues'), [level, setLevel] = useState('');
  const others = m.tables.filter(x => x !== m.main && x.records.length);
  const [other, setOther] = useState(others[0]?.sheet ?? '');
  const matches = useMemo(() => { const o = others.find(x => x.sheet === other); return o ? crossCheck(m.main, o) : []; }, [m, other]);
  const byRow = useMemo(() => new Map(m.main.records.map(r => [r.row, r])), [m]);
  const label = (row?: number) => { const r = row ? byRow.get(row) : undefined; return r ? `${get(m.main, r, 'fileNo') || 'Row ' + r.row} · ${get(m.main, r, 'name')}` : ''; };
  const issues = m.issues.filter(i => !level || i.level === level);
  return <section class="page">
    <div class="toolbar"><div class="tabs"><button class={tab === 'issues' ? 'on' : ''} onClick={() => setTab('issues')}>{t('Audit')} ({m.issues.length})</button>
      <button class={tab === 'cross' ? 'on' : ''} onClick={() => setTab('cross')}>{t('Cross-check')}</button></div><span class="spacer" />
      {tab === 'issues' ? <select value={level} onChange={e => setLevel(e.currentTarget.value)}><option value="">All priorities</option><option>high</option><option>medium</option><option>low</option></select>
        : <select value={other} onChange={e => setOther(e.currentTarget.value)}>{others.map(o => <option value={o.sheet} selected={o.sheet === other}>{o.sheet}</option>)}</select>}
      <button onClick={async () => (await api.exportCsv('audit.csv', toCsv(['Priority', 'Problem', 'Record', 'Detail'], issues.map(i => [i.level, i.code, label(i.row), i.detail])))) && a.toast('CSV saved')}>{t('Export CSV')}</button></div>
    {tab === 'issues' ? <div class="list">{issues.map(i => <div class="issue" onClick={() => i.rows && i.rows.length > 1 ? a.go('records', { rows: i.rows }) : i.row && a.openRecord(m.main, byRow.get(i.row)!)}>
      <em class={`lvl ${i.level}`}>{i.level}</em><div><b>{i.code}</b> <span>{i.rows && i.rows.length > 1 ? '' : label(i.row)}</span><small>{i.detail}</small></div><span class="go">→</span></div>)}</div>
      : <div>
        <p class="hint">Compares amounts in “{other || '—'}” with the paid column of “{m.main.sheet}”. {matches.filter(x => x.state === 'matched').length} agree.</p>
        <div class="list">{matches.filter(x => x.state !== 'matched').map(x => <div class="issue" onClick={() => x.to && a.openRecord(m.main, byRow.get(x.to)!)}>
          <em class={`lvl ${x.state === 'different' ? 'high' : 'medium'}`}>{x.state}</em>
          <div><b>{x.name || `Row ${x.row}`}</b><small>Row {x.row}: {money(x.value)} {x.state === 'different' ? `— register has ${x.other === undefined ? 'no amount' : money(x.other)} (${label(x.to)})` : '— not found in the register'}</small></div><span class="go">→</span></div>)}
          {!matches.length && <p class="empty">Nothing comparable on this sheet.</p>}</div></div>}
  </section>;
}
export function SheetsView({ m, a }: { m: Model; a: Actions }) {
  const [name, setName] = useState(m.book.sheets[0].name), [at, setAt] = useState<{ row: number; col: number } | null>(null), [draft, setDraft] = useState<string | null>(null);
  const sheet = m.book.sheets.find(s => s.name === name) ?? m.book.sheets[0];
  const rows = useMemo(() => [...sheet.rows.keys()].sort((x, y) => x - y), [sheet]);
  // The selected cell is read from the current data, so it stays correct after a save or reload.
  const found = at ? sheet.rows.get(at.row)?.[at.col] : undefined;
  const cell = at && { ...at, text: found?.text ?? '', formula: !!found?.formula, legacy: !!found?.legacy };
  const value = draft ?? cell?.text ?? '';
  useEffect(() => setDraft(null), [m]);
  const letter = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const cols = [{ key: '#', title: '#', width: 55, get: (r: number) => String(r) }, ...Array.from({ length: Math.min(sheet.maxCol, 80) }, (_, i) => ({ key: String(i), title: letter(i), width: 150, get: (r: number) => sheet.rows.get(r)?.[i]?.text ?? '' }))];
  return <section class="page fill sheets">
    <aside>{m.book.sheets.map(s => <button class={s.name === sheet.name ? 'on' : ''} onClick={() => { setName(s.name); setAt(null); setDraft(null); }}>{s.name}<small>{s.maxRow} rows{s.hidden ? ' · hidden' : ''}</small></button>)}</aside>
    <div class="sheet-main">
      <div class="toolbar formula"><b>{cell ? letter(cell.col) + cell.row : '—'}</b>
        <input value={value} disabled={!cell || cell.formula || cell.legacy} placeholder="Click a cell" onInput={e => setDraft(e.currentTarget.value)} />
        <button class="primary" disabled={!cell || value === cell.text || cell.formula || cell.legacy} onClick={() => cell && a.commit([{ sheet: sheet.name, row: cell.row, col: cell.col, value, expected: cell.text }], undefined, [[letter(cell.col) + cell.row, cell.text, value]])}>{t('Save')}</button>
        {cell?.formula && <small>formula – locked</small>}{cell?.legacy && <small>legacy font – shown as Unicode, edit in Excel</small>}</div>
      <VirtualTable rows={rows} cols={cols} sortable={false} onRow={(r, key) => { if (key === '#') return; setAt({ row: r, col: Number(key) }); setDraft(null); }} />
    </div>
  </section>;
}
export function Settings({ m, a, lang, theme, setPref }: { m: Model | null; a: Actions; lang: string; theme: string; setPref: (p: { lang?: string; theme?: string }) => void }) {
  const [sheet, setSheet] = useState(m?.main.sheet ?? '');
  const table = m?.tables.find(x => x.sheet === sheet);
  return <section class="page">
    <div class="card"><h3>{t('Settings')}</h3><div class="form">
      <label>{t('Language')}<select value={lang} onChange={e => setPref({ lang: e.currentTarget.value })}><option value="en">English</option><option value="ne">नेपाली</option></select></label>
      <label>{t('Theme')}<select value={theme} onChange={e => setPref({ theme: e.currentTarget.value })}><option value="system">{t('Same as Windows')}</option><option value="light">{t('Light')}</option><option value="dark">{t('Dark')}</option></select></label></div></div>
    {m && table && <div class="card"><h3>Column mapping</h3><p class="hint">The app guessed what each column means. Correct any wrong guess; it is remembered for this file.</p>
      <div class="form">
        <label>Sheet<select value={sheet} onChange={e => setSheet(e.currentTarget.value)}>{m.tables.map(x => <option>{x.sheet}</option>)}</select></label>
        <label>Header row number<input type="number" min="1" value={table.headerRow} onChange={e => a.configure({ headers: { ...m.settings.headers, [sheet]: Math.max(1, Number(e.currentTarget.value) || 1) } })} /></label>
        <label>Main register<button disabled={m.main.sheet === sheet} onClick={() => a.configure({ main: sheet })}>{m.main.sheet === sheet ? 'This sheet ✓' : 'Use this sheet'}</button></label>
      </div>
      <table class="map"><tbody>{table.columns.map(c => <tr><td>{c.header}</td><td><select value={c.role} onChange={e => a.configure({ roles: { ...m.settings.roles, [sheet]: { ...m.settings.roles?.[sheet], [c.index]: e.currentTarget.value as Role } } })}>{ROLES.map(r => <option value={r}>{r}</option>)}</select></td><td class="hint">{c.kind}{c.confidence === 0 ? '' : c.confidence < 1 ? ' · auto' : ' · set by you'}</td></tr>)}</tbody></table></div>}
  </section>;
}
