# Abhilekh · अभिलेख

Offline Windows app that turns an Excel register into search, dashboard, cabinet index, follow-up list,
audit, sheet cross-check and a sticker studio. Developed by Abhishek Shah.

## Run or build (Windows, Node.js 20+)
    npm install
    npm start          # run the app
    npm test           # engine tests
    npm run typecheck
    npm run dist       # creates release/Abhilekh-1.2.0-portable.exe

## Using it
1. Open a workbook (button, Ctrl+O, or drag it onto the window). .xlsx, .xlsm, .csv, .tsv.
2. The app finds the header row and guesses each column. Fix wrong guesses under **Settings → Column mapping**.
3. **Ctrl+K** finds any record (arrow keys and Enter pick one). In tables, arrows move and Enter opens. In the
   record panel, Ctrl+S saves. Searching tolerates spelling (Poudel/Paudel), typos and Nepali/English script.
4. **Stickers** has two kinds:
   - **File sheet (half A4):** cover sheet with File.No, ID No., Name, Post, Subject, Office, स्थायी मिति, राजीनामा मिति and
     study leave dates. Two per A4 page (cut across the middle) or one per A5 page. **Every file** prints the details
     each entry has; **Complete only** needs name, office, post and all four dates, and lists what was left out.
   - **Labels:** small labels (number only, number + cabinet, …) on label sheets or a label printer.
   Print at "Actual size" and test one page on plain paper first.
5. **Ctrl+B** minimises the side panel. In Records, tick rows to print or export only those.
6. A workbook can be dropped onto the program icon, or opened with "Open with".

## How your file is protected
- Nothing is written without a confirmation showing old and new values.
- A copy goes to `Abhilekh Backups/` beside your file before every save (last 20 kept).
- Only the edited cells are rewritten; formatting and other sheets are not touched. Formula cells, Preeti cells, hidden merged cells and array formulas are locked.
- Saving is refused if the file is open in Excel or changed since it was loaded. Writes are atomic.
- A typed value keeps the cell's type: text stays text ("007" keeps its zeros), dates stay dates.
- **Undo** steps back through saves, and refuses if the file was edited elsewhere after the last save.
- Rows labelled Total / जम्मा are not counted as records. Adding a record is refused if the sheet ends in such a row.
- Formula results refresh when the file is next opened in Excel.
- The app blocks all web requests.

## Limits
- Old `.xls` and password-protected files: re-save as `.xlsx` without a password.
- Legacy Preeti text is shown as Unicode and can be edited only in Excel.
- CSV files are read-only.
- Adding a record extends the table and filter, not dropdown validations or formulas.
- Column detection is heuristic: check the mapping the first time you open a new layout.
- The program is not code-signed, so Windows SmartScreen may warn on first run.

## Code map
    src/core/       engine with no UI: reader, writer, detect, analyze, search, preeti, nepali
    src/main/       Electron window, file access, backups (the only code that touches the disk)
    src/renderer/   Preact interface; views/ has one file per area; worker.ts parses and analyses off the UI thread
    test/           engine tests

Common changes: new header spellings → `RULES` in `core/detect.ts`; new status words → `STATUS` in
`core/analyze.ts`; new paper size → `LAYOUTS` in `renderer/views/stickers.tsx`; file sheet fields →
`SHEET_FIELDS` in `core/filesheet.ts`, layout → `renderer/views/filesheet.tsx`; new translation →
`renderer/i18n.ts` (Nepali currently covers the main menus and buttons).
