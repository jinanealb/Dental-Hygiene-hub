# Notebooks ("GoodNotes inside the app") — plan, Nov 29 2026

## Her answers (questionnaire)
- Pens first: ballpoint + gel, fountain (calligraphy-like), rainbow / neon. Plus highlighter, eraser.
- Colours: a mix: classic row + pastel row + bright row.
- Layout: just the slides; "+" adds a blank page anywhere.
- Toolbar: top bar (GoodNotes-like).
- Canvas: import all lectures automatically, "New" badge until opened.
- Where: a Notes tab AND a shortcut on each class page (and Coming up).
- Extras wanted after pens: lasso, shape snapping, stickers & washi tape. (Not text boxes for now.)
- Finger: scroll only (Pencil writes; mouse writes on the laptop).
- Also: use the same new ink engine for Pencil writing/marking in the Books reader.

## Canvas facts (probe, Nov 29)
- 123 module files downloadable (88 PDF, ~22 Office pptx/docx, few images/zip), ~330 MB. Files tab is 403 in most
  courses, but module file items work. DH150 + HS132 also expose the Files tab (49 + 67 files).
- Nothing yet in DH160, SR134, HS120. ~80 YouTube links (not importable).

## Steps
1. Server: lecture sync (module File items + Files tab where allowed; PDFs downloaded to blobs; Office files listed
   for later conversion), ink store (append-only JSONL per notebook in /var/lib/chairside/ink, daily backup).
   App: Notes tab with class shelves, notebook viewer (pdf.js), new canvas ink engine (instant, no reloads while
   writing), pens, highlighter, eraser, undo/redo, offline outbox (IndexedDB) + cached lecture files, blank pages,
   class-page shortcut. Books reader Pencil uses the same engine.
2. PowerPoint → PDF (LibreOffice headless + swap), lasso, shape snapping, stickers + washi tape, paper styles,
   glitter pen, offline app start (service worker).
3. Export notebook as PDF with ink, slide-text search, page thumbnails.

## Limits told to her
Website latency slightly above native GoodNotes; no Pencil double-tap/squeeze; PowerPoint conversion imperfect;
no handwriting search; teacher-updated files: her annotated copy stays, "new version" note.
