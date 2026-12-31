/** Parsing, analysis and indexing all run here, so large workbooks never freeze the window. */
import { readFile } from '../core/reader';
import { buildTable, mainSheet } from '../core/detect';
import { audit, stats } from '../core/analyze';
import { buildIndex } from '../core/search';
import type { FileSettings } from './ctx';

onmessage = (e: MessageEvent<{ bytes: Uint8Array; name: string; settings: FileSettings }>) => {
  try {
    const { bytes, name, settings } = e.data;
    const book = readFile(bytes, name);
    const tables = book.sheets.map(s => buildTable(s, settings.roles?.[s.name], settings.headers?.[s.name]));
    const main = tables.find(x => x.sheet === settings.main) ?? tables[mainSheet(tables)];
    const issues = audit(main);
    // One message keeps shared record objects shared on the other side.
    postMessage({ ok: true, model: { book, tables, main, issues, stats: stats(main, issues), index: buildIndex(main) } });
  } catch (err) { postMessage({ ok: false, error: (err as Error).message }); }
};
