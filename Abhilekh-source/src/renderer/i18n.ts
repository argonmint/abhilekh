/** English text is the key; add a language by adding another dictionary. */
const ne: Record<string, string> = {
  Home: 'गृहपृष्ठ', Dashboard: 'ड्यासबोर्ड', Records: 'अभिलेख', Cabinets: 'क्याबिनेट', 'Follow-up': 'बक्यौता', Audit: 'जाँच', 'Cross-check': 'भिडान', Stickers: 'स्टिकर', Sheets: 'सिटहरू', Settings: 'सेटिङ',
  'Open Excel file': 'एक्सेल फाइल खोल्नुहोस्', 'Recent files': 'हालका फाइलहरू', 'or drag a file anywhere onto this window': 'वा फाइल यहाँ तानेर छोड्नुहोस्',
  'Search name, ID, file no, campus…': 'नाम, सङ्केत, फाइल नं, क्याम्पस खोज्नुहोस्…', 'Add record': 'नयाँ अभिलेख', 'Export CSV': 'CSV निर्यात', Print: 'छाप्नुहोस्', 'Save PDF': 'PDF बचत',
  'Total records': 'कुल अभिलेख', 'Total paid': 'कुल तिरेको', 'Remaining to pay': 'तिर्न बाँकी', 'Data quality': 'तथ्याङ्क गुणस्तर', 'By status': 'अवस्था अनुसार', 'By cabinet': 'क्याबिनेट अनुसार', 'Top dues': 'धेरै बक्यौता', 'Needs attention': 'ध्यान दिनुपर्ने', 'By office': 'कार्यालय अनुसार',
  'All cabinets': 'सबै क्याबिनेट', 'All status': 'सबै अवस्था', records: 'अभिलेख', Save: 'बचत गर्नुहोस्', Cancel: 'रद्द', 'Write to Excel file': 'एक्सेलमा लेख्नुहोस्', 'Please confirm': 'कृपया पुष्टि गर्नुहोस्',
  'Undo last change': 'अन्तिम परिवर्तन फिर्ता', Reload: 'पुनः लोड', 'Developed by': 'विकासकर्ता', Language: 'भाषा', Theme: 'रूप', Light: 'उज्यालो', 'Same as Windows': 'विन्डोज अनुसार', 'Clear filters': 'फिल्टर हटाउनुहोस्', Columns: 'स्तम्भहरू', selected: 'छानिएका', Undo: 'फिर्ता', 'Quick find': 'छिटो खोज',
  'You have unsaved changes.': 'बचत नगरिएका परिवर्तन छन्।', Discard: 'त्याग्नुहोस्', 'Keep editing': 'सम्पादन जारी राख्नुहोस्', 'Saved. A backup was kept.': 'बचत भयो। ब्याकअप राखिएको छ।', Dark: 'अँध्यारो', 'Print stickers': 'स्टिकर छाप्नुहोस्', 'Print index': 'सूची छाप्नुहोस्', Minimise: 'सानो पार्नुहोस्', 'File sheet (half A4)': 'फाइल पाना (आधा A4)', Labels: 'लेबल', 'Good morning': 'शुभ प्रभात', 'Good afternoon': 'शुभ दिन', 'Good evening': 'शुभ सन्ध्या',
};
let lang = 'en';
export const setLang = (l: string) => { lang = l; };
export const t = (s: string) => (lang === 'ne' ? ne[s] ?? s : s);
