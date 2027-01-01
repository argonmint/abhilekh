import { contextBridge, ipcRenderer, webUtils } from 'electron';

const call = async (channel: string, ...args: unknown[]) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
contextBridge.exposeInMainWorld('api', {
  openDialog: () => call('open-dialog'),
  openPath: (p: string) => call('open-path', p),
  openDropped: (f: File) => call('open-dropped', webUtils.getPathForFile(f)),
  save: (p: string, edits: unknown, append: unknown, mtime: number) => call('save', p, edits, append, mtime),
  undo: (p: string) => call('undo', p),
  mtime: (p: string) => call('mtime', p),
  store: () => call('store'),
  settings: (patch: object) => call('settings', patch),
  forget: (p: string) => call('forget', p),
  show: (p: string) => call('show', p),
  exportCsv: (name: string, csv: string) => call('export-csv', name, csv),
  pdf: (name: string) => call('pdf', name),
  print: (paper?: object) => call('print', paper),
  launchFile: () => call('launch-file'),
  onFileWaiting: (run: () => void) => { ipcRenderer.on('file-waiting', () => run()); },
});
