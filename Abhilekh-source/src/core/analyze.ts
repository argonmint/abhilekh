import type { ColorTag, Issue, Rec, Role, Table } from './types';
import { within } from './search';
import { asciiDigits, parseAmount, parseDate, type YMD } from './nepali';

const STATUS: [string, RegExp][] = [
  ['File closed', /closed|बन्द|फरफारक भइसकेको/i],
  ['Partly paid', /partial|partly|आंशिक भुक्तानी/i],
  ['In process', /ypp|process|waiting|pending|प्रक्रिया/i],
  ['Not in contact', /सम्पर्कमा नरहे|not in contact|no contact/i],
  ['Removed from service', /हटा[इई]|removed|dismiss|terminat/i],
  ['Resigned', /resign|राजीनामा|राजिनामा/i],
  ['Retired', /retire|अवकाश/i],
  ['Returned / working', /working|returned|कार्यरत|फर्के/i],
  ['Paid', /\bpaid\b|चुक्ता|भुक्तान/i],
];
const COLOR_GROUP: Partial<Record<ColorTag, string>> = { orange: 'Paid', green: 'File closed', yellow: 'In process', blue: 'Returned / working' };
export function statusGroup(status: string, color?: ColorTag): string {
  if (!status.trim()) return (color && COLOR_GROUP[color]) || 'Not recorded';
  return STATUS.find(([, re]) => re.test(status))?.[0] ?? 'Other';
}
export const colOf = (t: Table, role: Role) => t.columns.find(c => c.role === role)?.index;
export const get = (t: Table, r: Rec, role: Role) => { const i = colOf(t, role); return i === undefined ? '' : r.cells[i]; };
export const amount = (t: Table, r: Rec, role: Role) => parseAmount(get(t, r, role)) ?? 0;
const order = (d: YMD) => d.y * 372 + (d.m - 1) * 31 + d.d;

export interface Stats {
  total: number; byStatus: [string, number][]; byCabinet: [string, number, number][]; byOffice: [string, number][];
  paid: number; remaining: number; benefit: number; dues: Rec[]; quality: number;
}
export function stats(t: Table, issues: Issue[] = []): Stats {
  const status = new Map<string, number>(), cabinet = new Map<string, [number, number]>(), office = new Map<string, number>();
  let paid = 0, remaining = 0, benefit = 0;
  for (const r of t.records) {
    if (r.group) status.set(r.group, (status.get(r.group) ?? 0) + 1);
    const due = amount(t, r, 'remaining');
    paid += amount(t, r, 'paid'); remaining += due; benefit += amount(t, r, 'benefit');
    const cab = get(t, r, 'cabinet'), off = get(t, r, 'office');
    if (cab) { const c = cabinet.get(cab) ?? [0, 0]; cabinet.set(cab, [c[0] + 1, c[1] + due]); }
    if (off) office.set(off, (office.get(off) ?? 0) + 1);
  }
  const flagged = new Set(issues.filter(i => i.level !== 'low').flatMap(i => i.rows ?? (i.row ? [i.row] : [])));
  return {
    total: t.records.length,
    byStatus: [...status].sort((a, b) => b[1] - a[1]),
    byCabinet: [...cabinet].map(([k, v]) => [k, v[0], v[1]] as [string, number, number]).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })),
    byOffice: [...office].sort((a, b) => b[1] - a[1]).slice(0, 8),
    paid, remaining, benefit,
    dues: t.records.filter(r => amount(t, r, 'remaining') > 0).sort((a, b) => amount(t, b, 'remaining') - amount(t, a, 'remaining')),
    quality: t.records.length ? Math.round(100 * (1 - flagged.size / t.records.length)) : 100,
  };
}
export function audit(t: Table): Issue[] {
  const out: Issue[] = [];
  const has = (role: Role) => colOf(t, role) !== undefined;
  const add = (level: Issue['level'], code: string, detail: string, row?: number, rows?: number[]) => out.push({ level, code, detail, row, rows });
  const seen: Record<'fileNo' | 'id', Map<string, number[]>> = { fileNo: new Map(), id: new Map() };
  const blanks = new Map<Role, number[]>(), shifted: number[] = [];
  const dates: Role[] = ['permanentDate', 'resignDate', 'fromDate', 'toDate'];

  for (const r of t.records) {
    for (const role of ['fileNo', 'id'] as const) {
      const v = get(t, r, role).replace(/\s+/g, '').toUpperCase();
      if (v && !/(-|-FP)$/.test(v)) seen[role].set(v, [...(seen[role].get(v) ?? []), r.row]);
    }
    for (const role of ['fileNo', 'name', 'cabinet', 'status'] as Role[])
      if (has(role) && !get(t, r, role)) blanks.set(role, [...(blanks.get(role) ?? []), r.row]);
    const id = get(t, r, 'id');
    if (id.endsWith('-')) add('medium', 'Incomplete ID', `ID "${id}" has no number`, r.row);

    const d: Partial<Record<Role, YMD>> = {};
    for (const role of dates) {
      const s = get(t, r, role);
      if (!s) continue;
      const p = parseDate(s);
      if (!p) { if (!/^(na|pending|-)$/i.test(s)) add('low', 'Unreadable date', `"${s.slice(0, 50)}"`, r.row); }
      else if (p.y < 2000) add('medium', 'English (AD) date', `"${s}" does not look like a BS date`, r.row);
      else d[role] = p;
    }
    const before = (a: Role, b: Role, msg: string, level: Issue['level'] = 'high') => { if (d[a] && d[b] && order(d[a]!) < order(d[b]!)) add(level, 'Date order', msg, r.row); };
    before('toDate', 'fromDate', '"To" date is earlier than "From" date');
    before('resignDate', 'permanentDate', 'Resignation is earlier than permanent appointment');
    before('fromDate', 'permanentDate', 'Leave starts before permanent appointment', 'medium');
    if (d.resignDate && d.fromDate) {
      const days = (d.fromDate.y - d.resignDate.y) * 360 + (d.fromDate.m - d.resignDate.m) * 30 + d.fromDate.d - d.resignDate.d;
      if (days > 0 && (days % 360 <= 2 || days % 360 >= 358)) shifted.push(r.row);
    }
    for (const role of ['paid', 'remaining', 'benefit'] as Role[]) {
      const s = get(t, r, role);
      if (s && parseAmount(s) === null) add('high', 'Invalid amount', `"${s.slice(0, 50)}" is not a single number and is left out of totals`, r.row);
    }
    if (r.group === 'Paid' && amount(t, r, 'remaining') > 0) add('high', 'Paid but still due', `Remaining ${get(t, r, 'remaining')}`, r.row);
    if (r.group === 'Paid' && has('paid') && !get(t, r, 'paid')) add('medium', 'Paid without amount', 'No paid amount recorded', r.row);
    if (r.color === 'yellow' && has('cabinet') && !/out/i.test(get(t, r, 'cabinet'))) add('medium', 'Marked outside', `Highlighted yellow but cabinet is ${get(t, r, 'cabinet')}`, r.row);
    const mail = get(t, r, 'email');
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(asciiDigits(mail))) add('low', 'Check email', `"${mail.slice(0, 60)}"`, r.row);
  }
  for (const [role, map] of Object.entries(seen))
    for (const [v, rows] of map) if (rows.length > 1) add('high', role === 'id' ? 'Duplicate ID' : 'Duplicate File No.', `${v} appears ${rows.length} times`, rows[0], rows);
  for (const [role, rows] of blanks) add(role === 'status' ? 'low' : 'medium', `Missing ${role === 'fileNo' ? 'File No.' : role}`, `${rows.length} record(s)`, rows[0], rows);
  if (shifted.length >= 5) add('high', 'Possible shifted columns', `${shifted.length} rows have an exact number of years between "Resigned" and "Leave From": they may be leave From/To typed one column early`, shifted[0], shifted);
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

export interface Match { row: number; name: string; value: number; state: 'matched' | 'different' | 'missing'; to?: number; other?: number }
const nameKey = (s: string) => s.replace(/\(.*?\)|श्री|डा\.|स्व\.|dr\.|mr\.|mrs\.|[\s.]/gi, '').replace(/व/g, 'ब').replace(/ी/g, 'ि').replace(/ू/g, 'ु').toLowerCase();
/** Reconciles a second sheet against the register, by amount first and then by name. */
export function crossCheck(main: Table, other: Table): Match[] {
  const mainAmount = colOf(main, 'paid'), nameCol = colOf(other, 'name');
  if (mainAmount === undefined) return [];
  // Whatever the column is called, compare the one whose figures agree with the register most often.
  const known = new Set(main.records.map(r => Math.round(parseAmount(r.cells[mainAmount]) ?? 0)).filter(Boolean));
  const hitsIn = (i: number) => other.records.filter(r => known.has(Math.round(parseAmount(r.cells[i]) ?? 0))).length;
  const amountCol = other.columns.map(c => [c.index, hitsIn(c.index)]).filter(c => c[1] > 1).sort((a, b) => b[1] - a[1])[0]?.[0] ?? colOf(other, 'total') ?? colOf(other, 'paid');
  if (amountCol === undefined) return [];
  const byAmount = new Map<number, Rec>(), byName = new Map<string, Rec>();
  for (const r of main.records) {
    const v = parseAmount(r.cells[mainAmount]);
    if (v) byAmount.set(Math.round(v), r);
    // Names are often "नेपाली (English)": index both halves.
    for (const part of get(main, r, 'name').split(/[()]/)) if (nameKey(part)) byName.set(nameKey(part), r);
  }
  return other.records.flatMap((r): Match[] => {
    const value = parseAmount(r.cells[amountCol]);
    if (value === null) return [];
    const name = nameCol === undefined ? '' : r.cells[nameCol];
    const exact = byAmount.get(Math.round(value)) ?? byAmount.get(Math.round(value) - 1) ?? byAmount.get(Math.round(value) + 1);
    if (exact) return [{ row: r.row, name, value, state: 'matched', to: exact.row }];
    const key = nameKey(name);
    // Allow a letter of spelling difference (तुलाधर / तुलाधार).
    const named = byName.get(key) ?? (key.length >= 8 ? [...byName].find(([k]) => within(key, k, 1))?.[1] : undefined);
    return [named ? { row: r.row, name, value, state: 'different', to: named.row, other: parseAmount(named.cells[mainAmount]) ?? undefined } : { row: r.row, name, value, state: 'missing' }];
  });
}
