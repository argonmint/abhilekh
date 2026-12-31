/** Typo-tolerant search: all words must match, by substring first and by edit distance as a fallback. */
import type { Rec, Table } from './types';
import { fold, romanize } from './nepali';
import { colOf } from './analyze';

interface Entry { rec: Rec; blob: string; words: string[]; fileNo: string }
export interface Index { entries: Entry[] }
export function buildIndex(t: Table): Index {
  const f = colOf(t, 'fileNo');
  return { entries: t.records.map(rec => {
    const joined = rec.cells.filter(Boolean).join(' ');
    const blob = fold(/[\u0900-\u097F]/.test(joined) ? `${joined} ${romanize(joined)}` : joined);
    return { rec, blob, words: [...new Set(blob.split(/[^\p{L}\p{M}\p{N}@]+/u).filter(Boolean))], fileNo: f === undefined ? '' : fold(rec.cells[f]) };
  }) };
}
/** Damerau-Levenshtein, abandoned as soon as it exceeds `max`. */
export function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev2: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur[j] = d;
      if (d < best) best = d;
    }
    if (best > max) return false;
    prev2 = prev; prev = cur;
  }
  return prev[b.length] <= max;
}
export function search(index: Index, query: string): Rec[] {
  const q = fold(query.trim());
  if (!q) return index.entries.map(e => e.rec);
  if (/^\d+$/.test(query.trim())) {
    const exact = index.entries.filter(e => e.fileNo === q);
    if (exact.length) return exact.map(e => e.rec);
  }
  const terms = q.split(/\s+/);
  const hits: { rec: Rec; score: number }[] = [];
  for (const e of index.entries) {
    let score = 0, ok = true;
    for (const term of terms) {
      if (e.words.includes(term)) score += 10;
      else if (e.words.some(w => w.startsWith(term))) score += 7;
      else if (e.blob.includes(term)) score += 5;
      else if (term.length >= 4 && !/\d/.test(term) && e.words.some(w => within(term, w, term.length >= 7 ? 2 : 1))) score += 2;
      else { ok = false; break; }
    }
    if (ok) hits.push({ rec: e.rec, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.rec.row - b.rec.row).map(h => h.rec);
}
