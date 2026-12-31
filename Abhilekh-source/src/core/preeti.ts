/** Converts text typed in the legacy "Preeti" keyboard font to Unicode Devanagari. */
const MAP: Record<string, string> = {
  '~':'ञ्','`':'ञ','!':'१','@':'२','#':'३','$':'४','%':'५','^':'६','&':'७','*':'८','(':'९',')':'०','-':'(','_':')','+':'ं','=':'.',
  '1':'ज्ञ','2':'द्द','3':'घ','4':'द्ध','5':'छ','6':'ट','7':'ठ','8':'ड','9':'ढ','0':'ण्',
  q:'त्र',w:'ध',e:'भ',r:'च',t:'त',y:'थ',u:'ग',i:'ष्',o:'य',p:'उ','[':'ृ',']':'े','\\':'्',
  Q:'त्त',W:'ध्',E:'भ्',R:'च्',T:'त्',Y:'थ्',U:'ग्',I:'क्ष्',O:'इ',P:'ए','}':'ै','|':'्र',
  a:'ब',s:'क',d:'म',f:'ा',g:'न',h:'ज',j:'व',k:'प',l:'\u0001',';':'स',"'":'ु',
  A:'ब्',S:'क्',D:'म्',F:'ँ',G:'न्',H:'ज्',J:'व्',K:'प्',L:'ी',':':'स्','"':'ू',
  z:'श',x:'ह',c:'अ',v:'ख',b:'द',n:'ल',m:'\u0003',Z:'श्',X:'ह्',C:'ऋ',V:'ख्',B:'द्य',N:'ल्',M:'ः',
  '.':'।','/':'र','<':'?','>':'श्र','?':'रु','{':'\u0002',
  '¿':'रू','«':'्र','Ë':'ङ्ग','Í':'ङ्क','Ì':'न्न','§':'ट्ट','£':'घ्','¤':'झ्','¶':'ठ्ठ','Å':'हृ','å':'द्व','÷':'/','Ø':'्य','ˆ':'फ्','‰':'झ्','´':'झ','ª':'ङ','¡':'ज्ञ्','¢':'द्घ','Ý':'ट्ठ','•':'ड्ड','ç':'ॐ','°':'ङ्ढ','æ':'“','Æ':'”','±':'+'
};
const C = '[क-ह]';
const CLUSTER = `(?:${C}्)*${C}`;
export function preetiToUnicode(input: string): string {
  // Two-key combinations built with the "m" modifier.
  const src = input.replace(/Qm/g, '\u0008').replace(/k\\m/g, '\u0005\\').replace(/em/g, '\u0004').replace(/km/g, '\u0005').replace(/pm/g, '\u0006').replace(/qm/g, '\u0007');
  let s = '';
  for (const ch of src) s += ch === '\u0004' ? 'झ' : ch === '\u0005' ? 'फ' : ch === '\u0006' ? 'ऊ' : ch === '\u0007' ? 'क्र' : ch === '\u0008' ? 'क्त' : MAP[ch] ?? ch;
  return s.replace(/\u0003/g, '')
    .replace(/्ा/g, '')                       // half letter + aa-stroke makes the full letter
    .replace(/इ\u0002/g, 'ई')
    .replace(/अाे/g, 'ओ').replace(/अाै/g, 'औ').replace(/अा/g, 'आ').replace(/ाे/g, 'ो').replace(/ाै/g, 'ौ').replace(/एे/g, 'ऐ')
    .replace(new RegExp(`\u0001(${CLUSTER})`, 'g'), '$1ि')                               // short-i is typed first
    .replace(new RegExp(`(${CLUSTER}[ािीुूृेैोौंँः]*)\u0002([ंँ]?)`, 'g'), 'र्$1$2')     // reph is typed last
    .replace(/\u0001/g, 'ि').replace(/\u0002/g, 'र्')
    .replace(/([ंँ])([ािीुूृेैोौ])/g, '$2$1');
}
export const isLegacyFont = (name: string) => /preeti|himali|kantipur|himalaya ?tt|sagarmatha|fontasy/i.test(name);
