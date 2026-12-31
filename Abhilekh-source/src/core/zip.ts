import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
export type Parts = Record<string, Uint8Array>;
const MAX_TOTAL = 400 * 1024 * 1024; // guards against zip bombs
export function openZip(bytes: Uint8Array): Parts {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an old .xls file or a password-protected workbook. Open it in Excel and "Save As" .xlsx without a password.');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('This is not a valid Excel file (.xlsx / .xlsm).');
  let total = 0;
  try {
    return unzipSync(bytes, { filter: f => { total += f.originalSize; if (total > MAX_TOTAL) throw new Error('too large'); return true; } });
  } catch (e) { throw new Error(`The file is damaged or too large to open safely (${(e as Error).message}).`); }
}
export const text = (p: Parts, name: string) => (p[name] ? strFromU8(p[name]) : '');
export const put = (p: Parts, name: string, s: string) => { p[name] = strToU8(s); };
export const pack = (p: Parts) => zipSync(p, { level: 6 });
/** Resolves a relationship target against the folder of the owning part. */
export function resolve(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const out = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) seg === '..' ? out.pop() : seg !== '.' && out.push(seg);
  return out.join('/');
}
export const relsPath = (part: string) => part.replace(/([^/]+)$/, '_rels/$1.rels');
