import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell, Menu } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyChanges, type Append } from '../core/writer';
import type { Edit } from '../core/types';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// Nothing in this app needs a network, so the engine is not given one.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');

const MAX_FILE = 60 * 1024 * 1024, BACKUPS = 20;
const storePath = () => path.join(app.getPath('userData'), 'store.json');
interface Store { recent: { path: string; opened: number }[]; settings: Record<string, unknown> }
let store: Store = { recent: [], settings: {} };
/** The renderer may only touch files the person has chosen (dialog, drag-drop, recent list). */
const granted = new Set<string>();
const lastBackup = new Map<string, string>();

const saveStore = async () => { const tmp = storePath() + '.tmp'; await fs.writeFile(tmp, JSON.stringify(store)); await fs.rename(tmp, storePath()); };
const allow = (p: string) => { if (!granted.has(path.resolve(p))) throw new Error('This file has not been opened by you.'); return path.resolve(p); };

async function open(file: string) {
  const full = path.resolve(file);
  if (!/\.(xlsx|xlsm|csv|tsv|xls)$/i.test(full)) throw new Error('Please choose an Excel (.xlsx, .xlsm) or CSV file.');
  const stat = await fs.stat(full).catch(() => { throw new Error('The file was not found. It may have been moved or renamed.'); });
  if (stat.size > MAX_FILE) throw new Error('This file is larger than 60 MB.');
  const bytes = await fs.readFile(full);
  granted.add(full);
  store.recent = [{ path: full, opened: Date.now() }, ...store.recent.filter(r => r.path !== full)].slice(0, 12);
  await saveStore();
  return { path: full, name: path.basename(full), bytes: new Uint8Array(bytes), mtime: stat.mtimeMs };
}
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 17);

async function assertClosedInExcel(file: string) {
  const lock = path.join(path.dirname(file), '~$' + path.basename(file));
  if (await fs.stat(lock).then(() => true, () => false)) throw new Error('This workbook is open in Excel. Close it there, then try again.');
}
async function writeAtomic(file: string, bytes: Uint8Array) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const h = await fs.open(tmp, 'w');
    try { await h.writeFile(bytes); await h.sync(); } finally { await h.close(); }
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    if (['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw new Error('The file is locked or read-only. Close it in Excel and try again.');
    throw e;
  }
}
async function save(file: string, edits: Edit[], append: Append | undefined, mtime: number) {
  const full = allow(file);
  if (!/\.(xlsx|xlsm)$/i.test(full)) throw new Error('Editing is available for .xlsx and .xlsm files only.');
  await assertClosedInExcel(full);
  if (Math.abs((await fs.stat(full)).mtimeMs - mtime) > 2) throw new Error('The file was changed by another program. Reload it first.');
  const original = await fs.readFile(full);
  const result = applyChanges(new Uint8Array(original), edits, append);
  const dir = path.join(path.dirname(full), 'Abhilekh Backups'), base = path.basename(full).replace(/\.\w+$/, ''), ext = path.extname(full);
  await fs.mkdir(dir, { recursive: true });
  const backup = path.join(dir, `${base}.${stamp()}${ext}`);
  await fs.writeFile(backup, original);
  await writeAtomic(full, result.bytes);
  lastBackup.set(full, backup);
  const old = (await fs.readdir(dir)).filter(f => f.startsWith(base + '.') && f.endsWith(ext)).sort();
  await Promise.all(old.slice(0, -BACKUPS).map(f => fs.rm(path.join(dir, f), { force: true })));
  return { ...(await open(full)), newRow: result.newRow };
}
async function undo(file: string) {
  const full = allow(file), backup = lastBackup.get(full);
  if (!backup) throw new Error('There is no change to undo in this session.');
  await assertClosedInExcel(full);
  await writeAtomic(full, await fs.readFile(backup));
  lastBackup.delete(full);
  return open(full);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 980, minHeight: 620, show: false, title: 'Abhilekh', backgroundColor: '#ffffff',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  void win.loadURL('app://ui/index.html');
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    // Offline by design: no dictionary downloads and no web requests of any kind.
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.setSpellCheckerDictionaryDownloadURL('https://offline.invalid/');
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, done) => done({ cancel: true }));
    try { store = { ...store, ...JSON.parse(await fs.readFile(storePath(), 'utf8')) }; } catch { /* first run */ }
    const root = path.join(__dirname, 'renderer');
    protocol.handle('app', req => {
      const file = path.join(root, decodeURIComponent(new URL(req.url).pathname));
      return file.startsWith(root + path.sep) ? net.fetch(pathToFileURL(file).toString()) : new Response('', { status: 404 });
    });
    const handle = (name: string, fn: (...a: any[]) => unknown) => ipcMain.handle(name, async (_e, ...a) => {
      try { return { ok: true, value: await fn(...a) }; } catch (e) { return { ok: false, error: (e as Error).message }; }
    });
    handle('open-dialog', async () => {
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'xlsm', 'csv', 'tsv', 'xls'] }] });
      return r.canceled ? null : open(r.filePaths[0]);
    });
    handle('open-path', (p: string) => open(p));
    handle('save', save);
    handle('undo', undo);
    handle('mtime', async (p: string) => (await fs.stat(allow(p))).mtimeMs);
    handle('store', () => store);
    handle('settings', async (patch: Record<string, unknown>) => { Object.assign(store.settings, patch); await saveStore(); });
    handle('forget', async (p: string) => { store.recent = store.recent.filter(r => r.path !== p); await saveStore(); });
    handle('show', (p: string) => shell.showItemInFolder(allow(p)));
    handle('export-csv', async (name: string, csv: string) => {
      const r = await dialog.showSaveDialog({ defaultPath: name, filters: [{ name: 'CSV', extensions: ['csv'] }] });
      if (r.canceled || !r.filePath) return null;
      await fs.writeFile(r.filePath, '\uFEFF' + csv, 'utf8');
      return r.filePath;
    });
    ipcMain.handle('pdf', async (e, name: string) => {
      try {
        const data = await e.sender.printToPDF({ printBackground: true, preferCSSPageSize: true });
        const r = await dialog.showSaveDialog({ defaultPath: name, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
        if (!r.canceled && r.filePath) await fs.writeFile(r.filePath, data);
        return { ok: true, value: r.canceled ? null : r.filePath };
      } catch (err) { return { ok: false, error: (err as Error).message }; }
    });
    ipcMain.handle('print', e => new Promise(res => e.sender.print({ printBackground: true }, (ok, reason) => res({ ok: ok || /cancel/i.test(reason), error: reason }))));
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
