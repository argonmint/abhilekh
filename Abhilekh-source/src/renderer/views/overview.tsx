import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import NepaliDate from 'nepali-date-converter';
import { amount, get } from '../../core/analyze';
import { money } from '../../core/nepali';
import type { Actions, Model } from '../ctx';
import { t } from '../i18n';

export function Home({ lang, recent, onOpen, onRecent, onForget, busy }: { lang: string; recent: { path: string; opened: number }[]; onOpen: () => void; onRecent: (p: string) => void; onForget: (p: string) => void; busy: boolean }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id); }, []);
  let bs = '';
  try { bs = new NepaliDate(now).format('ddd, DD MMMM YYYY', lang === 'ne' ? 'np' : 'en') + (lang === 'ne' ? '' : ' BS'); } catch { /* outside calendar range */ }
  return <section class="page home">
    <div class="hero"><h1>अभिलेख <span>Abhilekh</span></h1>
      <div class="clock">{now.toLocaleTimeString()}</div>
      <p>{bs}<br />{now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
      <button class="primary big" onClick={onOpen} disabled={busy}>{busy ? 'Reading…' : '📂 ' + t('Open Excel file')}</button>
      <small>{t('or drag a file anywhere onto this window')} · .xlsx .xlsm .csv</small></div>
    {recent.length > 0 && <div class="card recent"><h3>{t('Recent files')}</h3>{recent.map(r => {
      const parts = r.path.split(/[\\/]/);
      return <div class="recent-row" onClick={() => onRecent(r.path)}><div><b>{parts.pop()}</b><small>{parts.join(' / ')}</small></div>
        <small>{new Date(r.opened).toLocaleString()}</small><button class="icon" title="Remove from list" onClick={e => { e.stopPropagation(); onForget(r.path); }}>✕</button></div>;
    })}</div>}
  </section>;
}
const COLORS = ['#f59e0b', '#22c55e', '#64748b', '#3b82f6', '#a855f7', '#ef4444', '#14b8a6', '#ec4899', '#84cc16', '#0ea5e9', '#f97316', '#94a3b8'];
function Donut({ data, onPick }: { data: [string, number][]; onPick: (k: string) => void }) {
  const total = data.reduce((n, d) => n + d[1], 0) || 1;
  let offset = 25;
  return <div class="donut"><svg viewBox="0 0 42 42">{data.map(([k, v], i) => {
    const share = (v / total) * 100, el = <circle cx="21" cy="21" r="15.915" fill="none" stroke={COLORS[i % 12]} stroke-width="5" stroke-dasharray={`${share} ${100 - share}`} stroke-dashoffset={offset} onClick={() => onPick(k)}><title>{k}: {v}</title></circle>;
    offset -= share; return el;
  })}<text x="21" y="22.5" text-anchor="middle">{total}</text></svg>
    <ul>{data.map(([k, v], i) => <li onClick={() => onPick(k)}><i style={{ background: COLORS[i % 12] }} />{k}<b>{v}</b></li>)}</ul></div>;
}
function Bars({ data, onPick }: { data: [string, number][]; onPick: (k: string) => void }) {
  const max = Math.max(1, ...data.map(d => d[1]));
  return <div class="bars">{data.map(([k, v]) => <div onClick={() => onPick(k)}><span title={k}>{k}</span><div><i style={{ width: `${(v / max) * 100}%` }} /></div><b>{v}</b></div>)}</div>;
}
export function Dashboard({ m, a }: { m: Model; a: Actions }) {
  const s = m.stats, T = m.main, high = m.issues.filter(i => i.level === 'high');
  const recovered = s.paid + s.remaining ? Math.round((100 * s.paid) / (s.paid + s.remaining)) : 0;
  return <section class="page">
    <div class="kpis">
      <div class="kpi" onClick={() => a.go('records')}><span>{t('Total records')}</span><b>{s.total}</b><small>sheet “{T.sheet}”</small></div>
      <div class="kpi green"><span>{t('Total paid')}</span><b>रु {money(s.paid)}</b><div class="meter"><i style={{ width: `${recovered}%` }} /></div><small>{recovered}% of paid + remaining</small></div>
      <div class="kpi red" onClick={() => a.go('followup')}><span>{t('Remaining to pay')}</span><b>रु {money(s.remaining)}</b><small>{s.dues.length} {t('records')}</small></div>
      <div class="kpi amber" onClick={() => a.go('audit')}><span>{t('Data quality')}</span><b>{s.quality}%</b><small>{high.length} high priority · {m.issues.length} total</small></div>
    </div>
    <div class="grid2">
      {s.byStatus.length > 0 && <div class="card"><h3>{t('By status')}</h3><Donut data={s.byStatus} onPick={status => a.go('records', { status })} /></div>}
      {s.byCabinet.length > 0 && <div class="card"><h3>{t('By cabinet')}</h3><Bars data={s.byCabinet.map(c => [c[0], c[1]])} onPick={cabinet => a.go('records', { cabinet })} /></div>}
      {s.dues.length > 0 && <div class="card"><h3>{t('Top dues')}</h3>{s.dues.slice(0, 7).map(r => <div class="line" onClick={() => a.openRecord(T, r)}><span>{get(T, r, 'name')}</span><b>रु {money(amount(T, r, 'remaining'))}</b></div>)}</div>}
      <div class="card"><h3>{t('Needs attention')}</h3>{m.issues.slice(0, 7).map(i => <div class="line" onClick={() => a.go('audit')}><span><em class={`lvl ${i.level}`}>{i.level}</em> {i.code}</span><small>{i.detail.slice(0, 48)}</small></div>)}{!m.issues.length && <p class="empty">All clear.</p>}</div>
      {s.byOffice.length > 0 && <div class="card"><h3>{t('By office')}</h3><Bars data={s.byOffice} onPick={query => a.go('records', { query })} /></div>}
    </div>
  </section>;
}
