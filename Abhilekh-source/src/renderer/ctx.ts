import type { Issue, Rec, Role, Table, Workbook, Edit } from '../core/types';
import type { Append } from '../core/writer';
import type { Index } from '../core/search';
import type { Stats } from '../core/analyze';
import type { Opened } from './api';

export interface FileSettings { main?: string; headers?: Record<string, number>; roles?: Record<string, Record<number, Role>>; hidden?: number[] }
export type View = 'home' | 'dashboard' | 'records' | 'cabinets' | 'followup' | 'audit' | 'stickers' | 'sheets' | 'settings';
/** Half-A4 cover sheet, or small labels. */
export type StickerKind = 'sheet' | 'label';
export interface Filter { query?: string; status?: string; cabinet?: string; rows?: number[] }
/** Everything derived from the open workbook. Views only read from here. */
export interface Model { file: Opened; book: Workbook; tables: Table[]; main: Table; index: Index; issues: Issue[]; stats: Stats; settings: FileSettings }
export interface Actions {
  go(view: View, filter?: Filter): void;
  openRecord(table: Table, rec: Rec | null, prefill?: Record<number, string>): void;
  commit(edits: Edit[], append?: Append, summary?: string[][]): void;
  stickers(rows: number[], kind?: StickerKind): void;
  toast(message: string, bad?: boolean): void;
  configure(patch: FileSettings): void;
  /** Stores a preference for this file without re-reading it. */
  remember(patch: FileSettings): void;
}
