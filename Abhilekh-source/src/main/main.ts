import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell, Menu } from 'electron';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readWorkbook, saveWorkbook, undoSave } from './files';
import type { Append } from '../core/writer';
import type { Edit } from '../core/types';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// Nothing in this app needs a network, so the engine is not given one.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');

const storePath = () => path.join(app.getPath('userData'), 'store.json');
interface Store { recent: { path: string; opened: number }[]; settings: Record<string, unknown> }
let store: Store = { recent: [], settings: {} };
/** The renderer may only touch files the person has chosen (dialog, drag-drop, recent list). */
const granted = new Set<string>();

let saving = Promise.resolve();
/** Writes are chained: overlapping saves of the settings file used to race on the temp file. */
const saveStore = () => (saving = saving.then(async () => {
  const tmp = storePath() + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(store));
  await fs.rename(tmp, storePath());
}).catch(e => console.error('Could not save settings', e)));
const allow = (p: string) => { if (!granted.has(path.resolve(p))) throw new Error('This file has not been opened by you.'); return path.resolve(p); };

async function open(file: string) {
  const opened = await readWorkbook(file);
  granted.add(opened.path);
  store.recent = [{ path: opened.path, opened: Date.now() }, ...store.recent.filter(r => r.path !== opened.path)].slice(0, 12);
  await saveStore();
  return opened;
}
const openKnown = (p: string) => {
  if (!granted.has(path.resolve(p)) && !store.recent.some(r => r.path === p)) throw new Error('Open this file with the Open button.');
  return open(p);
};

/** A workbook dropped on the program icon, or chosen through "Open with". */
const fileArg = (argv: string[]) => argv.slice(1).find(a => /\.(xlsx|xlsm|csv|tsv)$/i.test(a) && existsSync(a));
let pending: string | undefined = fileArg(process.argv);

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
  app.on('second-instance', (_e, argv) => {
    const w = BrowserWindow.getAllWindows()[0];
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.focus();
    if ((pending = fileArg(argv))) w.webContents.send('file-waiting');
  });
  // Groups the taskbar button and notifications under the app's own name on Windows.
  app.setAppUserModelId('np.edu.tu.abhilekh');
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
    handle('open-path', openKnown);
    // Dropped files arrive on their own channel: the preload derives the path from a real File object.
    handle('open-dropped', open);
    handle('save', (p: string, edits: Edit[], append: Append | undefined, mtime: number) => saveWorkbook(allow(p), edits, append, mtime));
    handle('undo', (p: string) => undoSave(allow(p)));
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
    ipcMain.handle('print', (e, paper?: Partial<Electron.WebContentsPrintOptions>) => new Promise(res => {
      // Only the paper settings are taken from the page.
      const { pageSize, landscape, margins } = paper ?? {};
      e.sender.print({ printBackground: true, ...(pageSize && { pageSize }), ...(landscape !== undefined && { landscape }), ...(margins && { margins }) }, (ok, reason) => res({ ok: ok || /cancel/i.test(reason), error: reason }));
    }));
    handle('launch-file', () => { const file = pending; pending = undefined; return file ? open(file) : null; });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
