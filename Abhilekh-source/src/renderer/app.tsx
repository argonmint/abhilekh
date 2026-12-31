import { h, render } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Edit, Rec, Table, Workbook } from '../core/types';
import type { Append } from '../core/writer';
import { buildTable, mainSheet } from '../core/detect';
import { audit, stats, get } from '../core/analyze';
import { buildIndex, search } from '../core/search';
import { api, type Opened } from './api';
import { Modal } from './ui';
import { setLang, t } from './i18n';
import type { Actions, FileSettings, Filter, Model, View } from './ctx';
import { Dashboard, Home } from './views/overview';
import { RecordEditor, Records } from './views/records';
import { Audit, Cabinets, FollowUp, Settings, SheetsView } from './views/manage';
import { StickerStudio } from './views/stickers';

function parse(file: Opened): Promise<Workbook> {
  return new Promise((resolve, reject) => {
    const w = new Worker('worker.js');
    w.onmessage = e => { w.terminate(); e.data.ok ? resolve(e.data.book) : reject(new Error(e.data.error)); };
    w.onerror = e => { w.terminate(); reject(new Error(e.message || 'Could not read the file.')); };
    w.postMessage({ bytes: file.bytes, name: file.name });
  });
}
function buildModel(file: Opened, book: Workbook, settings: FileSettings): Model {
  const tables = book.sheets.map(s => buildTable(s, settings.roles?.[s.name], settings.headers?.[s.name]));
  const main = tables.find(x => x.sheet === settings.main) ?? tables[mainSheet(tables)];
  const issues = audit(main);
  return { file, book, tables, main, issues, stats: stats(main, issues), index: buildIndex(main), settings };
}
const NAV: [View, string, string][] = [['home', '⌂', 'Home'], ['dashboard', '◔', 'Dashboard'], ['records', '☰', 'Records'], ['cabinets', '▦', 'Cabinets'], ['followup', '₨', 'Follow-up'], ['audit', '⚑', 'Audit'], ['stickers', '🏷', 'Stickers'], ['sheets', '▤', 'Sheets'], ['settings', '⚙', 'Settings']];

function App() {
  const [data, setData] = useState<{ file: Opened; book: Workbook; settings: FileSettings } | null>(null);
  const [view, setView] = useState<View>('home'), [filter, setFilter] = useState<Filter>({}), [nav, setNav] = useState(0);
  const [recent, setRecent] = useState<{ path: string; opened: number }[]>([]), [prefs, setPrefs] = useState({ lang: 'en', theme: 'light' });
  const [busy, setBusy] = useState(false), [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [editor, setEditor] = useState<{ table: Table; rec: Rec | null; prefill?: Record<number, string> } | null>(null);
  const [confirm, setConfirm] = useState<{ edits: Edit[]; append?: Append; summary: string[][] } | null>(null);
  const [stickerRows, setStickerRows] = useState<number[]>([]), [about, setAbout] = useState(false), [palette, setPalette] = useState<string | null>(null), [stale, setStale] = useState(false);
  setLang(prefs.lang);
  const model = useMemo(() => data && buildModel(data.file, data.book, data.settings), [data]);
  const timer = useRef(0);
  const notify = useCallback((text: string, bad?: boolean) => { clearTimeout(timer.current); setToast({ text, bad }); timer.current = window.setTimeout(() => setToast(null), bad ? 7000 : 3000); }, []);
  const refresh = () => api.store().then(s => { setRecent(s.recent); return s; });

  useEffect(() => { refresh().then(s => setPrefs(p => ({ ...p, ...s.settings.prefs }))).catch(e => notify(e.message, true)); }, []);
  useEffect(() => { document.documentElement.dataset.theme = prefs.theme; }, [prefs.theme]);

  async function load(get_: () => Promise<Opened | null>, keepView = false) {
    setBusy(true);
    try {
      const file = await get_();
      if (!file) return;
      const [book, store] = await Promise.all([parse(file), api.store()]);
      setData({ file, book, settings: store.settings.files?.[file.path] ?? {} });
      setRecent(store.recent); setStale(false); setEditor(null); setConfirm(null);
      if (!keepView) { setStickerRows([]); setFilter({}); setView('dashboard'); }
    } catch (e) { notify((e as Error).message, true); }
    finally { setBusy(false); }
  }
  const a: Actions = {
    go: (v, f = {}) => { setFilter(f); setView(v); setNav(n => n + 1); if (v === 'stickers') setStickerRows([]); },
    openRecord: (table, rec, prefill) => setEditor({ table, rec, prefill }),
    commit: (edits, append, summary = []) => setConfirm({ edits, append, summary }),
    stickers: rows => { setStickerRows(rows); setView('stickers'); setNav(n => n + 1); },
    toast: notify,
    configure: patch => setData(d => {
      if (!d) return d;
      const settings = { ...d.settings, ...patch };
      api.store().then(s => api.settings({ files: { ...s.settings.files, [d.file.path]: settings } }));
      return { ...d, settings };
    }),
  };
  async function write() {
    const c = confirm!;
    setConfirm(null);
    await load(() => api.save(data!.file.path, c.edits, c.append, data!.file.mtime).then(f => { notify('Saved. A backup was kept.'); return f; }), true);
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === 'o') { e.preventDefault(); void load(api.openDialog); }
      else if (e.ctrlKey && k === 'k' && model) { e.preventDefault(); setPalette(''); }
      else if (e.key === 'Escape') setPalette(null);
    };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) void load(() => api.openDropped(f)); };
    const focus = () => { if (data) api.mtime(data.file.path).then(m => setStale(Math.abs(m - data.file.mtime) > 2), () => setStale(true)); };
    addEventListener('keydown', key); addEventListener('dragover', over); addEventListener('drop', drop); addEventListener('focus', focus);
    return () => { removeEventListener('keydown', key); removeEventListener('dragover', over); removeEventListener('drop', drop); removeEventListener('focus', focus); };
  });
  const setPref = (p: { lang?: string; theme?: string }) => { const next = { ...prefs, ...p }; setPrefs(next); void api.settings({ prefs: next }); };
  const hits = palette && model ? search(model.index, palette).slice(0, 9) : [];
  const pick = (r: Rec) => { setPalette(null); a.openRecord(model!.main, r); };

  return <div class="shell">
    <nav><div class="brand">अ<span>Abhilekh</span></div>
      {NAV.map(([v, icon, label]) => <button class={view === v ? 'on' : ''} disabled={!model && !['home', 'settings'].includes(v)} onClick={() => a.go(v)}><i>{icon}</i><span>{t(label)}</span>{v === 'audit' && model && model.issues.some(i => i.level === 'high') && <b>{model.issues.filter(i => i.level === 'high').length}</b>}</button>)}
      <span class="spacer" /><button class="help" title="About" onClick={() => setAbout(true)}>?</button></nav>
    <main>
      {model && view !== 'home' && <div class="filebar"><b>{model.file.name}</b><button class="search-hint" onClick={() => setPalette('')}>Quick find · Ctrl+K</button><span class="spacer" />
        <button onClick={() => load(() => api.undo(model.file.path), true)}>↶ {t('Undo last change')}</button>
        <button onClick={() => load(() => api.openPath(model.file.path), true)}>⟳ {t('Reload')}</button>
        <button onClick={() => load(api.openDialog)}>📂</button></div>}
      {stale && <div class="banner">This file was changed outside the app. <button onClick={() => load(() => api.openPath(data!.file.path), true)}>{t('Reload')}</button></div>}
      {view === 'home' || (!model && view !== 'settings') ? <Home lang={prefs.lang} recent={recent} busy={busy} onOpen={() => load(api.openDialog)} onRecent={p => load(() => api.openPath(p))} onForget={p => api.forget(p).then(refresh)} />
        : view === 'settings' ? <Settings m={model} a={a} lang={prefs.lang} theme={prefs.theme} setPref={setPref} />
        : view === 'dashboard' ? <Dashboard m={model!} a={a} />
        : view === 'records' ? <Records key={nav} m={model!} a={a} filter={filter} />
        : view === 'cabinets' ? <Cabinets m={model!} a={a} />
        : view === 'followup' ? <FollowUp m={model!} a={a} />
        : view === 'audit' ? <Audit m={model!} a={a} />
        : view === 'sheets' ? <SheetsView m={model!} a={a} />
        : <StickerStudio key={nav} m={model!} a={a} rows={stickerRows} />}
    </main>
    {editor && <RecordEditor table={editor.table} rec={editor.rec} prefill={editor.prefill} a={a} onClose={() => setEditor(null)} />}
    {confirm && <Modal title={t('Please confirm')} onClose={() => setConfirm(null)}>
      <p>{confirm.append ? `Add a new row to “${confirm.append.sheet}”` : 'Change the following'} in <b>{data?.file.name}</b>?</p>
      <table class="map"><tbody>{confirm.summary.map(([f, from, to]) => <tr><td>{f}</td><td class="old">{from}</td><td>→</td><td><b>{to || '(empty)'}</b></td></tr>)}</tbody></table>
      <p class="hint">A backup copy is saved in “Abhilekh Backups” beside your file first.</p>
      <footer><span class="spacer" /><button onClick={() => setConfirm(null)}>{t('Cancel')}</button><button class="primary" onClick={write}>{t('Write to Excel file')}</button></footer></Modal>}
    {palette !== null && model && <div class="overlay top" onMouseDown={e => e.target === e.currentTarget && setPalette(null)}><div class="palette">
      <input ref={el => el?.focus()} value={palette} placeholder={t('Search name, ID, file no, campus…')} onInput={e => setPalette(e.currentTarget.value)} onKeyDown={e => e.key === 'Enter' && hits[0] && pick(hits[0])} />
      {hits.map(r => <div class="line" onClick={() => pick(r)}><span>{get(model.main, r, 'fileNo')} · {get(model.main, r, 'name') || r.cells.filter(Boolean).slice(0, 2).join(' ')}</span><b>{get(model.main, r, 'cabinet')}</b></div>)}</div></div>}
    {about && <Modal title="Abhilekh" onClose={() => setAbout(false)}><p>Excel file register, search, audit and sticker studio. Works fully offline; your data never leaves this computer.</p>
      <p><b>{t('Developed by')} Abhishek Shah</b></p><p class="hint">Ctrl+O open · Ctrl+K quick find · Esc close</p></Modal>}
    {busy && <div class="loading"><i /></div>}
    {toast && <div class={toast.bad ? 'toast bad' : 'toast'} role="status">{toast.text}</div>}
  </div>;
}
render(<App />, document.getElementById('app')!);
