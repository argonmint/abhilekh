import type { Edit } from '../core/types';
import type { Append } from '../core/writer';
export interface Opened { path: string; name: string; bytes: Uint8Array; mtime: number; canUndo: boolean; newRow?: number }
export interface Api {
  openDialog(): Promise<Opened | null>; openPath(p: string): Promise<Opened>; openDropped(f: File): Promise<Opened>;
  save(p: string, edits: Edit[], append: Append | undefined, mtime: number): Promise<Opened>; undo(p: string): Promise<Opened>; mtime(p: string): Promise<number>;
  store(): Promise<{ recent: { path: string; opened: number }[]; settings: Record<string, any> }>; settings(patch: object): Promise<void>; forget(p: string): Promise<void>;
  show(p: string): Promise<void>; exportCsv(name: string, csv: string): Promise<string | null>; pdf(name: string): Promise<string | null>; print(paper?: object): Promise<void>;
  launchFile(): Promise<Opened | null>; onFileWaiting(run: () => void): void;
}
export const api = (window as unknown as { api: Api }).api;
