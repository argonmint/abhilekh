import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import NepaliDate from 'nepali-date-converter';
import { amount, colOf, get } from '../../core/analyze';
import { money } from '../../core/nepali';
import { REQUIRED, detail, fieldLabel, missing, sheetData } from '../../core/filesheet';
import { PageHead } from '../ui';
import { Icon, type IconName } from '../icons';
import type { Actions, Model } from '../ctx';
import { t } from '../i18n';

interface HomeProps { lang: string; recent: { path: string; opened: number }[]; onOpen: () => void; onRecent: (p: string) => void; onForget: (p: string) => void; busy: boolean; m: Model | null; a: Actions; onFind: () => void }

const split = (path: string) => { const parts = path.split(/[\\/]/); return { name: parts.pop()!, folder: parts.join(' / ') }; };
function ago(time: number, now: Date) {
  const mins = Math.max(0, Math.round((now.getTime() - time) / 60000));
  return mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : new Date(time).toLocaleDateString();
}
export function Home({ lang, recent, onOpen, onRecent, onForget, busy, m, a, onFind }: HomeProps) {
  const [now, setNow] = useState(new Date()), [filter, setFilter] = useState('');
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id); }, []);
  const ne = lang === 'ne';
  let bsDay = '', bsMonth = '';
  try { const d = new NepaliDate(now); bsDay = d.format('DD', ne ? 'np' : 'en'); bsMonth = d.format('MMMM YYYY', ne ? 'np' : 'en'); } catch { /* outside calendar range */ }
  const hour = now.getHours(), hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const shown = recent.filter(r => r.path.toLowerCase().includes(filter.toLowerCase()));
  const actions: [IconName, string, string, () => void][] = m ? [
    ['search', 'Find a file', 'Where is it kept?', onFind],
    ['plus', 'Add a file', 'New row in the register', () => a.openRecord(m.main, null)],
    ['stickers', 'File sheets', 'Half-A4 covers to print', () => a.stickers([], 'sheet')],
    ['cabinets', 'Cabinets', `${m.stats.byCabinet.length} in use`, () => a.go('cabinets')],
  ] : [];
  return <section class="page home">
    <header class="home-top">
      <div class="leaf" aria-label="Today in Bikram Sambat"><b>{bsDay || now.getDate()}</b><span>{bsMonth || now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span></div>
      <div class="hello"><h1>{t(hello)}</h1>
        <p>{now.toLocaleDateString(ne ? 'ne-NP' : undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p></div>
      <div class="clock">{now.toLocaleTimeString()}</div>
    </header>

    <div class="home-grid">
      <div class="home-main">
        {m ? <div class="card open-now">
          <div class="between"><div><h2>{m.file.name}</h2><p class="hint">{m.stats.total} files in “{m.main.sheet}”{m.stats.dues.length > 0 && `, ${m.stats.dues.length} with money still due`}</p></div>
            <button class="primary" onClick={() => a.go('dashboard')}>{t('Dashboard')}</button></div>
          <div class="actions">{actions.map(([icon, title, sub, run]) => <button onClick={run}><Icon name={icon} size={22} /><b>{title}</b><small>{sub}</small></button>)}</div>
        </div> : <div class="card dropzone">
          <Icon name="open" size={34} />
          <h2>Open your register</h2>
          <p class="hint">{t('or drag a file anywhere onto this window')} (.xlsx, .xlsm, .csv)</p>
          <button class="primary big" onClick={onOpen} disabled={busy}>{busy ? 'Reading…' : t('Open Excel file')}</button>
          {recent[0] && <button class="link" disabled={busy} onClick={() => onRecent(recent[0].path)}>Continue with {split(recent[0].path).name}</button>}
        </div>}
        <p class="privacy"><Icon name="lock" size={13} />Works offline. Your files stay on this computer.</p>
      </div>

      <div class="card recent">
        <div class="between"><h3>{t('Recent files')}</h3>{m && <button class="link" onClick={onOpen} disabled={busy}>{t('Open Excel file')}</button>}</div>
        {recent.length > 4 && <input value={filter} placeholder="Filter by name or folder" onInput={e => setFilter(e.currentTarget.value)} />}
        <div class="recent-list">{shown.map(r => { const { name, folder } = split(r.path); return <div class={m?.file.path === r.path ? 'recent-row current' : 'recent-row'} title={r.path} tabIndex={0} role="button"
          onClick={() => onRecent(r.path)} onKeyDown={e => e.key === 'Enter' && onRecent(r.path)}>
          <Icon name="sheets" size={20} /><div><b>{name}</b><small>{folder}</small></div><small class="when">{ago(r.opened, now)}</small>
          <button class="icon" title="Remove from list" aria-label={`Remove ${name} from list`} onClick={e => { e.stopPropagation(); onForget(r.path); }}><Icon name="close" size={13} /></button></div>; })}
          {!shown.length && <p class="empty">{recent.length ? 'No recent file matches.' : 'Files you open appear here.'}</p>}</div>
      </div>
    </div>
  </section>;
}

const COLORS = ['#d97706', '#15803d', '#64748b', '#2563eb', '#7c3aed', '#dc2626', '#0d9488', '#db2777', '#65a30d', '#0284c7', '#ea580c', '#94a3b8'];
function StatusBar({ data, onPick }: { data: [string, number][]; onPick: (k: string) => void }) {
  const total = data.reduce((n, d) => n + d[1], 0) || 1;
  return <div class="status">
    <div class="stack">{data.map(([k, v], i) => <button title={`${k}: ${v}`} aria-label={`${k}: ${v}`} style={{ flexGrow: v, background: COLORS[i % 12] }} onClick={() => onPick(k)} />)}</div>
    <ul>{data.map(([k, v], i) => <li onClick={() => onPick(k)}><i style={{ background: COLORS[i % 12] }} />{k}<small>{Math.round((100 * v) / total)}%</small><b>{v}</b></li>)}</ul></div>;
}
function Bars({ data, onPick, of }: { data: [string, number][]; onPick: (k: string) => void; of?: number }) {
  const max = of ?? Math.max(1, ...data.map(d => d[1]));
  return <div class="bars">{data.map(([k, v]) => <div onClick={() => onPick(k)}><span title={k}>{k}</span><div><i style={{ width: `${(v / max) * 100}%` }} /></div><b>{v}</b></div>)}</div>;
}
export function Dashboard({ m, a }: { m: Model; a: Actions }) {
  const s = m.stats, T = m.main, high = m.issues.filter(i => i.level === 'high');
  const recovered = s.paid + s.remaining ? Math.round((100 * s.paid) / (s.paid + s.remaining)) : 0;
  // How many entries carry each detail that the file sheet prints.
  const sheetFields = REQUIRED.filter(f => colOf(T, f) !== undefined);
  const present = sheetFields.map(f => [f, T.records.filter(r => detail(r.cells[colOf(T, f)!])).length] as const);
  const complete = T.records.filter(r => !missing(sheetData(T, r)).length).length;
  const gaps = (label: string) => { const f = present.find(p => fieldLabel(p[0]) === label)![0]; a.go('records', { rows: T.records.filter(r => !detail(r.cells[colOf(T, f)!])).map(r => r.row) }); };
  return <section class="page">
    <PageHead title={t('Dashboard')} sub={`${m.file.name}, sheet “${T.sheet}”`}>
      <button onClick={() => a.stickers([], 'sheet')}><Icon name="stickers" />File sheets</button>
      <button class="primary" onClick={() => a.openRecord(T, null)}><Icon name="plus" />{t('Add record')}</button>
    </PageHead>
    <div class="figures">
      <button onClick={() => a.go('records')}><span>{t('Total records')}</span><b>{s.total}</b><small>{s.byCabinet.length} cabinets</small></button>
      {colOf(T, 'paid') !== undefined && <button onClick={() => a.go('followup')}><span>{t('Total paid')}</span><b>रु {money(s.paid)}</b><div class="meter"><i style={{ width: `${recovered}%` }} /></div><small>{recovered}% of paid and remaining</small></button>}
      {colOf(T, 'remaining') !== undefined && <button class="due" onClick={() => a.go('followup')}><span>{t('Remaining to pay')}</span><b>रु {money(s.remaining)}</b><small>{s.dues.length} {t('records')}</small></button>}
      <button onClick={() => a.go('audit')}><span>{t('Data quality')}</span><b>{s.quality}%</b><div class="meter amber"><i style={{ width: `${s.quality}%` }} /></div><small>{high.length} high priority of {m.issues.length}</small></button>
    </div>
    <div class="grid2">
      {s.byStatus.length > 0 && <div class="card"><h3>{t('By status')}</h3><StatusBar data={s.byStatus} onPick={status => a.go('records', { status })} /></div>}
      {s.byCabinet.length > 0 && <div class="card"><h3>{t('By cabinet')}</h3><Bars data={s.byCabinet.map(c => [c[0], c[1]])} onPick={cabinet => a.go('records', { cabinet })} /></div>}
      {present.length > 0 && <div class="card"><div class="between"><h3>Details on record</h3><small class="hint">{complete} of {s.total} complete</small></div>
        <Bars data={present.map(([f, n]) => [fieldLabel(f), n])} of={Math.max(1, s.total)} onPick={gaps} /><p class="hint">Click a row to list the files missing that detail.</p></div>}
      <div class="card"><div class="between"><h3>{t('Needs attention')}</h3><button class="link" onClick={() => a.go('audit')}>All {m.issues.length}</button></div>
        {m.issues.slice(0, 7).map(i => <div class="line" onClick={() => a.go('audit')}><span><em class={`lvl ${i.level}`}>{i.level}</em> {i.code}</span><small>{i.detail.slice(0, 48)}</small></div>)}{!m.issues.length && <p class="empty">All clear.</p>}</div>
      {s.dues.length > 0 && <div class="card"><h3>{t('Top dues')}</h3>{s.dues.slice(0, 8).map(r => <div class="line" onClick={() => a.openRecord(T, r)}><span>{get(T, r, 'name')}</span><b>रु {money(amount(T, r, 'remaining'))}</b></div>)}</div>}
      {s.byOffice.length > 0 && <div class="card"><h3>{t('By office')}</h3><Bars data={s.byOffice} onPick={query => a.go('records', { query })} /></div>}
    </div>
  </section>;
}
