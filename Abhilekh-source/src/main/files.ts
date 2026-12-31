/** All disk access for workbooks. No Electron imports, so it is covered by the tests. */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { applyChanges, type Append } from '../core/writer';
import type { Edit } from '../core/types';

const MAX_FILE = 60 * 1024 * 1024, BACKUPS = 20;
export interface Opened { path: string; name: string; bytes: Uint8Array; mtime: number; canUndo: boolean; newRow?: number }
/** Each save pushes its backup; `mtime` is what the file looked like right after that save. */
const history = new Map<string, { backup: string; mtime: number }[]>();

export async function readWorkbook(file: string): Promise<Opened> {
  const full = path.resolve(file);
  if (!/\.(xlsx|xlsm|csv|tsv|xls)$/i.test(full)) throw new Error('Please choose an Excel (.xlsx, .xlsm) or CSV file.');
  const stat = await fs.stat(full).catch(() => { throw new Error('The file was not found. It may have been moved or renamed.'); });
  if (stat.size > MAX_FILE) throw new Error('This file is larger than 60 MB.');
  const bytes = new Uint8Array(await fs.readFile(full));
  return { path: full, name: path.basename(full), bytes, mtime: stat.mtimeMs, canUndo: !!history.get(full)?.length };
}
async function assertClosedInExcel(file: string) {
  const lock = path.join(path.dirname(file), '~$' + path.basename(file));
  if (await fs.stat(lock).then(() => true, () => false)) throw new Error('This workbook is open in Excel. Close it there, then try again.');
}
const unchanged = async (file: string, mtime: number) => Math.abs((await fs.stat(file)).mtimeMs - mtime) <= 2;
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
/** One write at a time, so two quick clicks can never interleave. */
let queue: Promise<unknown> = Promise.resolve();
const exclusive = <T>(job: () => Promise<T>): Promise<T> => { const next = queue.then(job, job); queue = next.catch(() => {}); return next; };

export const saveWorkbook = (file: string, edits: Edit[], append: Append | undefined, mtime: number) => exclusive(async () => {
  const full = path.resolve(file);
  if (!/\.(xlsx|xlsm)$/i.test(full)) throw new Error('Editing is available for .xlsx and .xlsm files only.');
  await assertClosedInExcel(full);
  if (!(await unchanged(full, mtime))) throw new Error('The file was changed by another program. Reload it first.');
  const original = await fs.readFile(full);
  const result = applyChanges(new Uint8Array(original), edits, append);
  const dir = path.join(path.dirname(full), 'Abhilekh Backups'), ext = path.extname(full), base = path.basename(full, ext);
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/\D/g, '');
  const backup = path.join(dir, `${base}.${stamp}${ext}`);
  await fs.writeFile(backup, original, { flag: 'wx' });
  await writeAtomic(full, result.bytes);
  const stack = history.get(full) ?? [];
  history.set(full, [...stack, { backup, mtime: (await fs.stat(full)).mtimeMs }].slice(-BACKUPS));
  // Prune only this workbook's own backups ("Book" must not remove those of "Book.old").
  const mine = (f: string) => f.startsWith(base + '.') && f.endsWith(ext) && /^\d{17}$/.test(f.slice(base.length + 1, -ext.length));
  await Promise.all((await fs.readdir(dir)).filter(mine).sort().slice(0, -BACKUPS).map(f => fs.rm(path.join(dir, f), { force: true })));
  return { ...(await readWorkbook(full)), newRow: result.newRow };
});
export const undoSave = (file: string) => exclusive(async () => {
  const full = path.resolve(file), stack = history.get(full), last = stack?.at(-1);
  if (!last) throw new Error('There is no change to undo in this session.');
  await assertClosedInExcel(full);
  if (!(await unchanged(full, last.mtime))) throw new Error('The file was edited after that save, so undo would erase those edits. Your earlier copy is in "Abhilekh Backups".');
  await writeAtomic(full, await fs.readFile(last.backup));
  stack!.pop();
  const previous = stack!.at(-1);
  if (previous) previous.mtime = (await fs.stat(full)).mtimeMs;
  return readWorkbook(full);
});
