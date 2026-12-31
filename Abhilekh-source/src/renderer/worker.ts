/** Parsing runs off the UI thread so large workbooks never freeze the window. */
import { readFile } from '../core/reader';
onmessage = (e: MessageEvent<{ bytes: Uint8Array; name: string }>) => {
  try { postMessage({ ok: true, book: readFile(e.data.bytes, e.data.name) }); }
  catch (err) { postMessage({ ok: false, error: (err as Error).message }); }
};
