export type Value = string | number | boolean | null;
export interface Cell { v: Value; text: string; style: number; formula?: boolean; color?: ColorTag; legacy?: boolean; isDate?: boolean }
export interface Sheet { name: string; path: string; hidden: boolean; rows: Map<number, Cell[]>; maxRow: number; maxCol: number }
export interface Workbook { sheets: Sheet[] }
export type ColorTag = 'orange' | 'yellow' | 'green' | 'blue' | 'red' | 'purple' | 'grey';

export const ROLES = ['fileNo','id','name','post','subject','office','cabinet','status','permanentDate','resignDate','fromDate','toDate','remaining','paid','benefit','total','email','remarks','text'] as const;
export type Role = (typeof ROLES)[number];
export interface Column { index: number; header: string; role: Role; kind: 'text' | 'number' | 'date' | 'empty'; confidence: number }
/** Why a cell must not be edited here. */
export type Lock = 'formula' | 'legacy';
export interface Rec { row: number; cells: string[]; locks: (Lock | undefined)[]; color?: ColorTag; group: string }
export interface Table { sheet: string; headerRow: number; columns: Column[]; records: Rec[]; totals: number[] }
export interface Issue { level: 'high' | 'medium' | 'low'; code: string; row?: number; rows?: number[]; detail: string }
/** A single cell change. `row` is 1-based, `col` 0-based. `expected` guards against stale edits. */
export interface Edit { sheet: string; row: number; col: number; value: string; expected?: string }
