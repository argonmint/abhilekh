import { h, render } from 'preact';
import { useCallback, useEffect, useErrorBoundary, useRef, useState } from 'preact/hooks';
import type { Edit, Rec, Table } from '../core/types';
import type { Append } from '../core/writer';
import { get } from '../core/analyze';
import { search } from '../core/search';
import { Icon, type IconName } from './icons';
import { api, type Opened } from './api';
import { Modal } from './ui';
import { setLang, t } from './i18n';
import type { Actions, FileSettings, Filter, Model, StickerKind, View } from './ctx';
import { Dashboard, Home } from './views/overview';
import { RecordEditor, Records } from './views/records';
import { Audit, FollowUp, Settings, SheetsView } from './views/manage';
import { Cabinets } from './views/cabinets';
import { StickerStudio } from './views/stickers';

type Analysed = Omit<Model, 'file' | 'settings'>;
function analyse(file: Opened, settings: FileSettings): Promise<Model> {
  return new Promise((resolve, reject) => {
    const w = new Worker('worker.js');
    w.onmessage = e => { w.terminate(); e.data.ok ? resolve({ ...(e.data.model as Analysed), file, settings }) : reject(new Error(e.data.error)); };
    w.onerror = e => { w.terminate(); reject(new Error(e.message || 'Could not read the file.')); };
    w.postMessage({ bytes: file.bytes, name: file.name, settings });
  });
}
const NAV: [View & IconName, string][] = [['home', 'Home'], ['dashboard', 'Dashboard'], ['records', 'Records'], ['cabinets', 'Cabinets'], ['followup', 'Follow-up'], ['audit', 'Audit'], ['stickers', 'Stickers'], ['sheets', 'Sheets'], ['settings', 'Settings']];

function App() {
  const [model, setModel] = useState<Model | null>(null);
  const [view, setView] = useState<View>('home'), [filter, setFilter] = useState<Filter>({}), [nav, setNav] = useState(0);
  const [recent, setRecent] = useState<{ path: string; opened: number }[]>([]), [prefs, setPrefs] = useState<{ lang: string; theme: string; mini?: boolean }>({ lang: 'en', theme: 'system' });
  const [busy, setBusy] = useState(false), [toast, setToast] = useState<{ text: string; bad?: boolean; undo?: boolean } | null>(null);
  const working = useRef(false), [cursor, setCursor] = useState(0);
  const [editor, setEditor] = useState<{ table: Table; rec: Rec | null; prefill?: Record<number, string> } | null>(null);
  const [confirm, setConfirm] = useState<{ edits: Edit[]; append?: Append; summary: string[][] } | null>(null);
  const [stickerRows, setStickerRows] = useState<number[]>([]), [stickerKind, setStickerKind] = useState<StickerKind>(), [about, setAbout] = useState(false), [palette, setPalette] = useState<string | null>(null), [stale, setStale] = useState(false);
  setLang(prefs.lang);
  const timer = useRef(0);
  const notify = useCallback((text: string, bad?: boolean, undo?: boolean) => { clearTimeout(timer.current); setToast({ text, bad, undo }); timer.current = window.setTimeout(() => setToast(null), bad || undo ? 8000 : 3000); }, []);
  const refresh = () => api.store().then(s => { setRecent(s.recent); return s; });

  useEffect(() => { refresh().then(s => setPrefs(p => ({ ...p, ...s.settings.prefs }))).catch(e => notify(e.message, true)); }, []);
  const openWaiting = useRef(() => {});
  openWaiting.current = () => void load(api.launchFile);
  useEffect(() => { api.onFileWaiting(() => openWaiting.current()); openWaiting.current(); }, []);
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = prefs.theme === 'system' ? (dark.matches ? 'dark' : 'light') : prefs.theme; };
    apply(); dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [prefs.theme]);

  /** One open/save/reload at a time: a second click while busy is ignored. */
  async function load(get_: () => Promise<Opened | null>, keepView = false): Promise<boolean> {
    if (working.current) return false;
    // Opening another file must not silently throw away what is being typed.
    if (!keepView && (editor || confirm)) { notify('Close the open record first, then open the file again.', true); return false; }
    working.current = true; setBusy(true);
    try {
      const file = await get_();
      if (!file) return false;
      const store = await api.store();
      setModel(await analyse(file, store.settings.files?.[file.path] ?? {}));
      setRecent(store.recent); setStale(false); setEditor(null); setConfirm(null);
      if (!keepView) { setStickerRows([]); setFilter({}); setNav(n => n + 1); setView('dashboard'); }
      return true;
    } catch (e) { notify((e as Error).message, true); return false; }
    finally { working.current = false; setBusy(false); }
  }
  const persist = async (path: string, settings: FileSettings) => { const s = await api.store(); await api.settings({ files: { ...s.settings.files, [path]: settings } }); };
  const a: Actions = {
    go: (v, f = {}) => { setFilter(f); setView(v); setNav(n => n + 1); if (v === 'stickers') { setStickerRows([]); setStickerKind(undefined); } },
    openRecord: (table, rec, prefill) => setEditor({ table, rec, prefill }),
    commit: (edits, append, summary = []) => setConfirm({ edits, append, summary }),
    stickers: (rows, kind) => { setStickerRows(rows); setStickerKind(kind); setView('stickers'); setNav(n => n + 1); },
    toast: notify,
    remember: patch => { if (!model) return; const settings = { ...model.settings, ...patch }; setModel({ ...model, settings }); void persist(model.file.path, settings); },
    configure: patch => {
      if (!model) return;
      const settings = { ...model.settings, ...patch };
      // Column meanings changed, so the whole analysis is redone.
      void load(async () => { await persist(model.file.path, settings); return model.file; }, true);
    },
  };
  async function write() {
    const c = confirm!;
    setConfirm(null);
    if (await load(() => api.save(model!.file.path, c.edits, c.append, model!.file.mtime), true)) notify(t('Saved. A backup was kept.'), false, true);
    // On failure the editor stays open, so nothing typed is lost.
  }
  // Narrow windows start minimised until the person chooses otherwise.
  const mini = prefs.mini ?? innerWidth < 1150;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === 'o') { e.preventDefault(); void load(api.openDialog); }
      else if (e.ctrlKey && k === 'b') { e.preventDefault(); setPref({ mini: !mini }); }
      else if (e.ctrlKey && k === 'k' && model) { e.preventDefault(); setPalette(''); }
      else if (e.key === 'Escape') setPalette(null);
    };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) void load(() => api.openDropped(f)); };
    const focus = () => { if (model) api.mtime(model.file.path).then(m => setStale(Math.abs(m - model.file.mtime) > 2), () => setStale(true)); };
    addEventListener('keydown', key); addEventListener('dragover', over); addEventListener('drop', drop); addEventListener('focus', focus);
    return () => { removeEventListener('keydown', key); removeEventListener('dragover', over); removeEventListener('drop', drop); removeEventListener('focus', focus); };
  });
  const setPref = (p: { lang?: string; theme?: string; mini?: boolean }) => { const next = { ...prefs, ...p }; setPrefs(next); void api.settings({ prefs: next }); };
  const undo = () => { if (model) void load(() => api.undo(model.file.path), true).then(ok => ok && notify('Last change undone')); };
  const hits = palette && model ? search(model.index, palette).slice(0, 9) : [];
  const pick = (r: Rec) => { setPalette(null); a.openRecord(model!.main, r); };

  return <div class="shell">
    <nav class={mini ? 'mini' : ''}>
      <div class="brand"><i aria-hidden="true">अ</i><span>Abhilekh</span></div>
      {NAV.map(([v, label]) => <button class={view === v ? 'on' : ''} title={t(label)} aria-label={t(label)} disabled={!model && !['home', 'settings'].includes(v)} onClick={() => a.go(v)}><Icon name={v} size={18} /><span>{t(label)}</span>{v === 'audit' && model && model.issues.some(i => i.level === 'high') && <b>{model.issues.filter(i => i.level === 'high').length}</b>}</button>)}
      <span class="spacer" />
      <button class="fold" title={`${mini ? 'Expand' : 'Minimise'} side panel (Ctrl+B)`} aria-label={mini ? 'Expand side panel' : 'Minimise side panel'} aria-expanded={!mini} onClick={() => setPref({ mini: !mini })}><Icon name="panel" size={18} /><span>{t('Minimise')}</span></button>
      <button class="help" title="About" onClick={() => setAbout(true)}>?</button></nav>
    <main>
      {model && view !== 'home' && <div class="filebar"><div class="crumb"><b>{model.file.name}</b><small>{model.main.sheet} · {model.stats.total} {t('records')}</small></div>
        <button class="search-hint" onClick={() => { setPalette(''); setCursor(0); }}><Icon name="search" />{t('Quick find')}<kbd>Ctrl K</kbd></button><span class="spacer" />
        <button disabled={busy || !model.file.canUndo} onClick={undo}><Icon name="undo" />{t('Undo last change')}</button>
        <button disabled={busy} title={t('Reload')} onClick={() => load(() => api.openPath(model.file.path), true)}><Icon name="reload" /></button>
        <button disabled={busy} title={t('Open Excel file')} onClick={() => load(api.openDialog)}><Icon name="open" /></button></div>}
      {stale && <div class="banner">This file was changed outside the app. <button onClick={() => load(() => api.openPath(model!.file.path), true)}>{t('Reload')}</button></div>}
      {view === 'home' || (!model && view !== 'settings') ? <Home lang={prefs.lang} m={model} a={a} onFind={() => { setPalette(''); setCursor(0); }} recent={recent} busy={busy} onOpen={() => load(api.openDialog)} onRecent={p => load(() => api.openPath(p))} onForget={p => api.forget(p).then(refresh)} />
        : view === 'settings' ? <Settings m={model} a={a} lang={prefs.lang} theme={prefs.theme} setPref={setPref} />
        : view === 'dashboard' ? <Dashboard m={model!} a={a} />
        : view === 'records' ? <Records key={nav} m={model!} a={a} filter={filter} />
        : view === 'cabinets' ? <Cabinets m={model!} a={a} />
        : view === 'followup' ? <FollowUp m={model!} a={a} />
        : view === 'audit' ? <Audit m={model!} a={a} />
        : view === 'sheets' ? <SheetsView m={model!} a={a} />
        : <StickerStudio key={nav} m={model!} a={a} rows={stickerRows} kind={stickerKind} />}
    </main>
    {editor && <RecordEditor table={editor.table} rec={editor.rec} prefill={editor.prefill} a={a} onClose={() => setEditor(null)} />}
    {confirm && <Modal title={t('Please confirm')} onClose={() => setConfirm(null)}>
      <p>{confirm.append ? `Add a new row to “${confirm.append.sheet}”` : 'Change the following'} in <b>{model?.file.name}</b>?</p>
      <table class="map"><tbody>{confirm.summary.map(([f, from, to]) => <tr><td>{f}</td><td class="old">{from}</td><td>→</td><td><b>{to || '(empty)'}</b></td></tr>)}</tbody></table>
      <p class="hint">A backup copy is saved in “Abhilekh Backups” beside your file first.</p>
      <footer><span class="spacer" /><button onClick={() => setConfirm(null)}>{t('Cancel')}</button><button class="primary" onClick={write}>{t('Write to Excel file')}</button></footer></Modal>}
    {palette !== null && model && <div class="overlay top" onMouseDown={e => e.target === e.currentTarget && setPalette(null)}><div class="palette">
      <input ref={el => el?.focus()} value={palette} placeholder={t('Search name, ID, file no, campus…')} onInput={e => { setPalette(e.currentTarget.value); setCursor(0); }} onKeyDown={e => {
        if (e.key === 'Enter' && hits[cursor]) pick(hits[cursor]);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setCursor(Math.max(0, Math.min(hits.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)))); }
      }} />
      {hits.map((r, i) => <div class={i === cursor ? 'line active' : 'line'} onClick={() => pick(r)}><span>{get(model.main, r, 'fileNo')} · {get(model.main, r, 'name') || r.cells.filter(Boolean).slice(0, 2).join(' ')}</span><b>{get(model.main, r, 'cabinet')}</b></div>)}</div></div>}
    {about && <Modal title="Abhilekh" onClose={() => setAbout(false)}><p>Excel file register, search, audit and sticker studio. Works fully offline; your data never leaves this computer.</p>
      <p><b>{t('Developed by')} Abhishek Shah</b></p><p class="hint">Ctrl+O open · Ctrl+K quick find · Ctrl+B side panel · Esc close</p></Modal>}
    {busy && <div class="loading"><i /></div>}
    {toast && <div class={toast.bad ? 'toast bad' : 'toast'} role="status">{toast.text}{toast.undo && <button onClick={() => { setToast(null); undo(); }}>{t('Undo')}</button>}<button class="icon" aria-label="Dismiss" onClick={() => setToast(null)}><Icon name="close" size={13} /></button></div>}
  </div>;
}
/** A fault in one screen must never leave a blank window. */
function Root() {
  const [error, reset] = useErrorBoundary();
  if (error) return <div class="crash"><h2>Something went wrong on this screen.</h2><p>Your Excel file has not been changed.</p><pre>{String((error as Error).message ?? error)}</pre><button class="primary" onClick={reset}>Restart screen</button></div>;
  return <App />;
}
render(<Root />, document.getElementById('app')!);
