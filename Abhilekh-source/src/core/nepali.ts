const DIGITS = '०१२३४५६७८९';
export const asciiDigits = (s: string) => s.replace(/[०-९]/g, d => String(DIGITS.indexOf(d)));

const CONS: Record<string, string> = { क:'k',ख:'kh',ग:'g',घ:'gh',ङ:'ng',च:'ch',छ:'chh',ज:'j',झ:'jh',ञ:'n',ट:'t',ठ:'th',ड:'d',ढ:'dh',ण:'n',त:'t',थ:'th',द:'d',ध:'dh',न:'n',प:'p',फ:'ph',ब:'b',भ:'bh',म:'m',य:'y',र:'r',ल:'l',व:'v',श:'sh',ष:'sh',स:'s',ह:'h' };
const VOWEL: Record<string, string> = { अ:'a',आ:'a',इ:'i',ई:'i',उ:'u',ऊ:'u',ऋ:'ri',ए:'e',ऐ:'ai',ओ:'o',औ:'au','ा':'a','ि':'i','ी':'i','ु':'u','ू':'u','ृ':'ri','े':'e','ै':'ai','ो':'o','ौ':'au','ं':'n','ँ':'n','ः':'h' };
/** Rough Devanagari → Latin, so that typing "suvedi" finds सुवेदी. */
export function romanize(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (CONS[c]) {
      out += CONS[c];
      const n = s[i + 1];
      if (n === '्') i++;
      else if (n && (CONS[n] || n === 'ं')) out += 'a'; // inherent vowel, dropped at word end
    } else out += VOWEL[c] ?? (DIGITS.includes(c) ? String(DIGITS.indexOf(c)) : c);
  }
  return out;
}
/** Collapses spelling variants common in romanised Nepali names (Poudel/Paudel, Vishnu/Bishnu …). */
export const fold = (s: string) => asciiDigits(s.normalize('NFC').toLowerCase())
  .replace(/ou|ow/g, 'au').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/[vw]/g, 'b').replace(/sh/g, 's').replace(/chh/g, 'ch').replace(/ph/g, 'f')
  .replace(/([a-z])\1+/g, '$1');

export interface YMD { y: number; m: number; d: number }
/** Reads the many ways dates get typed: २०६०/१०/२२, 2060-10-22, 2078.04.01, 3/13/2050, 13/10/2057. */
export function parseDate(s: string): YMD | null {
  const t = asciiDigits(s);
  let m = /(\d{4})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{1,2})/.exec(t);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4})/.exec(t))) { y = +m[3]; [mo, d] = +m[1] > 12 ? [+m[2], +m[1]] : [+m[1], +m[2]]; }
  else return null;
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 32 ? { y, m: mo, d } : null;
}
export const fmtDate = (d: YMD) => `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
export function parseAmount(s: string): number | null {
  const t = asciiDigits(s).replace(/(रु\.?|rs\.?|npr|[,\s]|\/-$|\/=$)/gi, '');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
/** Lakh/crore grouping used in Nepal: 1,96,75,100.07 */
export const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
