import { h } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { amount, colOf, get } from '../../core/analyze';
import { asciiDigits, money } from '../../core/nepali';
import { search } from '../../core/search';
import type { Rec, Role } from '../../core/types';
import { PageHead, VirtualTable } from '../ui';
import { Icon } from '../icons';
import type { Actions, Model } from '../ctx';
import { t } from '../i18n';
import { columns } from './records';
import { need, printList } from './manage';

const NONE = 'No cabinet';
/** "Files 1–31, 204": runs of consecutive numbers, so a stray file does not read as a long range. */
function spanOf(sorted: number[]) {
  const runs: [number, number][] = [];
  for (const n of sorted) { const last = runs.at(-1); if (last && n - last[1] <= 1) last[1] = n; else runs.push([n, n]); }
  if (!runs.length) return '';
  const text = runs.slice(0, 2).map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ');
  return `${sorted.length > 1 ? 'Files' : 'File'} ${text}${runs.length > 2 ? ` +${runs.length - 2} more` : ''}`;
}

export function Cabinets({ m, a }: { m: Model; a: Actions }) {
  const T = m.main;
  const drawers = useMemo(() => {
    const map = new Map<string, Rec[]>();
    for (const r of T.records) { const c = get(T, r, 'cabinet') || NONE; const list = map.get(c); list ? list.push(r) : map.set(c, [r]); }
    return [...map].sort((x, y) => Number(x[0] === NONE) - Number(y[0] === NONE) || x[0].localeCompare(y[0], undefined, { numeric: true })).map(([name, rows]) => {
      const numbers = rows.map(r => Number(asciiDigits(get(T, r, 'fileNo')))).filter(n => Number.isFinite(n) && n > 0).sort((x, y) => x - y);
      return { name, rows, due: rows.reduce((n, r) => n + amount(T, r, 'remaining'), 0), span: spanOf(numbers) };
    });
  }, [T]);
  const [sel, setSel] = useState(drawers[0]?.name ?? ''), [query, setQuery] = useState(''), [status, setStatus] = useState('');
  if (colOf(T, 'cabinet') === undefined) return need('cabinet');
  const drawer = drawers.find(d => d.name === sel) ?? drawers[0];
  const most = Math.max(1, ...drawers.map(d => d.rows.length));
  const inside = new Set(drawer?.rows.map(r => r.row));
  const found = (query.trim() ? search(m.index, query) : drawer?.rows ?? []).filter(r => inside.has(r.row));
  const rows = status ? found.filter(r => r.group === status) : found;
  const groups = [...(drawer?.rows ?? []).reduce((n, r) => (r.group ? n.set(r.group, (n.get(r.group) ?? 0) + 1) : n), new Map<string, number>())].sort((x, y) => y[1] - x[1]);
  const INDEX: Role[] = ['fileNo', 'id', 'name', 'office', 'status'];
  const cols = columns(T).filter(c => INDEX.includes(T.columns[T.columns.findIndex(x => String(x.index) === c.key)].role));
  const ids = rows.map(r => r.row), title = `Cabinet index – ${drawer?.name}`;
  return <section class="page fill">
    <PageHead title={t('Cabinets')} sub={`${drawers.length} drawers holding ${T.records.length} files`} />
    <div class="cabinets">
      <div class="drawers">{drawers.map(d => <button class={`drawer-front ${d.name === drawer?.name ? 'on' : ''} ${d.name === NONE || /out/i.test(d.name) ? 'outside' : ''}`} onClick={() => { setSel(d.name); setStatus(''); setQuery(''); }}>
        <span class="holder"><b>{d.name}</b><small>{d.span}</small></span>
        <span class="fill-meter"><i style={{ width: `${(d.rows.length / most) * 100}%` }} /></span>
        <span class="between"><small>{d.rows.length} {t('records')}</small>{d.due > 0 && <small class="owed">रु {money(d.due)}</small>}</span>
      </button>)}</div>
      {drawer && <div class="contents">
        <div class="toolbar"><h3>{drawer.name}</h3><div class="searchbox"><Icon name="search" /><input value={query} placeholder="Search in this cabinet" onInput={e => setQuery(e.currentTarget.value)} /></div><span class="spacer" />
          <button title={t('Print index')} onClick={() => printList(m, a, title, rows, INDEX, 'print')}><Icon name="print" />Index</button>
          <button title={t('Save PDF')} onClick={() => printList(m, a, title, rows, INDEX, 'pdf')}><Icon name="download" />PDF</button>
          <button disabled={!rows.length} onClick={() => a.stickers(ids, 'label')}><Icon name="stickers" />Labels</button>
          <button class="primary" disabled={!rows.length} onClick={() => a.stickers(ids, 'sheet')}><Icon name="sheet" />File sheets</button></div>
        {groups.length > 1 && <div class="chips"><button class={status ? 'chip' : 'chip on'} onClick={() => setStatus('')}>{t('All status')} <b>{drawer.rows.length}</b></button>
          {groups.map(([g, n]) => <button class={status === g ? 'chip on' : 'chip'} onClick={() => setStatus(status === g ? '' : g)}>{g} <b>{n}</b></button>)}</div>}
        <VirtualTable rows={rows} cols={cols} query={query} onRow={r => a.openRecord(T, r)} />
      </div>}
    </div>
  </section>;
}
