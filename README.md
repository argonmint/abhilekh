# Abhilekh · अभिलेख

Offline Windows app that turns an Excel register into search, dashboard, cabinet index, follow-up list,
audit, sheet cross-check and a sticker studio. Developed by Abhishek Shah.

## Run or build (Windows, Node.js 20+)
    npm install
    npm start          # run the app
    npm test           # engine tests
    npm run typecheck
    npm run dist       # creates release/Abhilekh-1.0.0-portable.exe

## Using it
1. Open a workbook (button, Ctrl+O, or drag it onto the window). .xlsx, .xlsm, .csv, .tsv.
2. The app finds the header row and guesses each column. Fix wrong guesses under **Settings → Column mapping**.
3. **Ctrl+K** finds any record. Searching tolerates spelling (Poudel/Paudel), typos and Nepali/English script.
4. **Stickers**: pick records, a preset (number only, number + cabinet, …), paper size, then Print or Save PDF.
   Print at "Actual size" and test on plain paper first.

## How your file is protected
- Nothing is written without a confirmation showing old and new values.
- A copy goes to `Abhilekh Backups/` beside your file before every save (last 20 kept).
- Only the edited cells are rewritten; formatting and other sheets are not touched. Formula cells are locked.
- Saving is refused if the file is open in Excel or changed since it was loaded. Writes are atomic.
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
    src/renderer/   Preact interface; views/ has one file per area; worker.ts parses off the UI thread
    test/           engine tests

Common changes: new header spellings → `RULES` in `core/detect.ts`; new status words → `STATUS` in
`core/analyze.ts`; new paper size → `LAYOUTS` in `renderer/views/stickers.tsx`; new translation →
`renderer/i18n.ts` (Nepali currently covers the main menus and buttons).
