/** Small, fast XML helpers. Quoted attribute values may contain '>', so tags are matched quote-aware. */
export const TAG = /<(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const decode = (s: string) => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m);
export const encode = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decode(m[1] ?? m[2]) : undefined;
}
export interface Token { name: string; tag: string; close: boolean; selfClose: boolean; text: string; start: number; end: number }
/** Streams element tokens; namespace prefixes are stripped so `x:row` and `row` are the same. */
export function* tokens(xml: string): Generator<Token> {
  const re = new RegExp(TAG.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const tag = m[0];
    if (tag[1] === '?' || tag[1] === '!') continue;
    const close = tag[1] === '/';
    const name = /^<\/?(?:[\w.-]+:)?([\w.-]+)/.exec(tag)?.[1] ?? '';
    const next = xml.indexOf('<', re.lastIndex);
    yield { name, tag, close, selfClose: tag.endsWith('/>'), text: next > re.lastIndex ? xml.slice(re.lastIndex, next) : '', start: m.index, end: re.lastIndex };
  }
}
export const colIndex = (ref: string) => { let n = 0; for (let i = 0; i < ref.length; i++) { const c = ref.charCodeAt(i) - 64; if (c < 1 || c > 26) break; n = n * 26 + c; } return n - 1; };
export const colName = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
