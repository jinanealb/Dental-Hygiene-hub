# History and decisions

Newest first. Add a line whenever something meaningful changes.

## 2026-12-08: Exam scope per class (HS120 first)
- Her ask: the Micro prof uses the same slides for other programs and says in class "only this point, ignore the rest",
  so cards from whole slides waste her time. Syllabus check: it lists sub-topics per lecture and which lectures each exam
  covers, but not slide-level detail (and the outline's objectives are broad). So the scope = syllabus topics + what he says.
- `scope/<CODE>.md` (deployed to /opt/chairside/vendor/scope/): read by the server for cards, mock exams, blank-page checks
  and the tutor. `mode: strict` on line 1 (HS120 only) = Claude keeps to it and writes fewer cards if needed; no mode = guide.
- Same day, her follow-up: not too strict. `strict` became `mode: focus`: unmarked slides still count (lower priority,
  fewer cards); only slides she crossed out or scribbled over are left out.
- Exam stickers on slides are now shown to Claude (red box in the slide picture + "EXAM STICKERS: slide …" line), and
  those slides get pictures first.

## 2026-11-28: iPad page loading
- CDHO Handbook pages showed "tap to retry" on iPad Safari (server version). Added `app/page_patch.py`: if pdf.js streaming
  a book part fails, the part is downloaded whole and opened from memory; failed pages now show the reason under "tap to retry".

## 2026-11-28: Moved to her own server
- DigitalOcean droplet (Toronto, $6/mo, Ubuntu 24.04), app at https://137-184-175-96.sslip.io with password login,
  HTTPS from Let's Encrypt via Go autocert, systemd service `chairside`, firewall (ufw) allows 22/80/443.
- Why: on iPad, Safari/Chrome/Claude app blocked the artifact's book files (third-party cookies), and the artifact's
  1 GB cloud cap didn't fit all books. Own server = same-origin cookies, no cap, full-screen home-screen app with the tooth icon.
- Migration path: old artifact → Books → "Back up or move my data" → Download a backup → restore here.
  Restored books are marked `needsFile` until she opens each one and picks the original PDF/EPUB once
  (attach rebuilds chapter list, search text and cover on the server; marks/cards keep their book id).
- Claude Code installed on the server for future changes; this repo holds everything.

## 2026-11-28: iPad work
- Apple Pencil: Pencil tool in the reader (pen, marker, eraser, colours, 3 sizes, undo). Pencil draws, finger scrolls
  (touchstart with touchType "stylus" is preventDefault'ed). Strokes saved as marks with type "ink", flat point list
  `d=[x,y,pressure,…]` normalized to 0..10000 (flat because some stores reject nested arrays).
- Smoother scrolling on iOS: lower canvas pixel cap (4.5 MP), keep ±2 pages rendered, render 1 page at a time while flinging,
  `contain: layout paint` on pages.
- Book files load from the URL the platform gives per device (artifact only); clear error with a Safari tip on 401/403.

## 2026-11-27
- Steadier PDF text selection (PDF.js-style end-of-content element moved after the selection focus).
- Highlight colour bar docked at top/bottom of the reader so it never covers the text.
- Readings: per-chapter checklist lines with page counts (PDF exact from chapter list; EPUB estimated at 3000 chars/page),
  "Open" jumps to the chapter. findChapter() prefers real chapter entries over quick-reference lists and ends a chapter at
  the next chapter-like heading. CDHO Handbook and IPAC Guidelines linked as books.
- Add your own readings, tests/exams and deadlines (+ Add buttons; stored in plan.custom).
- Fixed planner saving in the artifact (set() on an existing doc was refused; now update() first, new doc `plan`).
- Course dates added from her notes: Stats (Test 1 Jan 6, Midterm Jan 22, Test 2 Mar 17, Final Apr 7 L1–L11),
  Micro (Test 1 Jan 13, Midterm Feb 8, Test 2 Mar 3, Final Mar 24 L6–L11), Infection Control (Test Dec 11 online with
  Respondus, both assignments due Dec 11 11:59 PM, Final Dec 18).

## 2026-11-25: Planner merged into Chairside Study
- The separate "Dental Hygiene Semester 1" artifact was merged into Chairside Study as tabs.
- To-do renamed "Assignments & deadlines" (only things handed in / checked off). "Get ready" removed from Coming up
  (kept as a checklist in Program rules). Coming up has a 3-week calendar. Square, modern, professional restyle.
- Windows home version (Go .exe + same app.html) built as an alternative; mostly superseded by the server.

## 2026-11-28: re-adding a restored book showed "add the book" again
After choosing the file for a restored book (needsFile), the upload saved fine but openBook() read the
book from S.books, which the 2.5 s poll had replaced with a fresh copy still saying needsFile:true.
Fix (ipad_patch.py): after the update, also patch the current S.books entry.

## 2026-11-28: duplicate book warning
Adding a file whose size (same kind) or file name matches a shelf book shows "already on your shelf":
Open it / Add a second copy / Cancel. If that shelf book is a restored one still missing its file, the
main button is "Use this file", which runs the attach flow for it.

## 2026-11-28: garbled chapter names (Gehrig / Fundamentals of Periodontal Instrumentation)
That PDF's own chapter list (and some page text) uses a broken small-caps font: "ERGOnOMiCS AnD PERiODOnt AL inSt RUMEnt At iOn".
app/chapfix.js detects it, rebuilds words using the book's body text as a dictionary, shows Title Case,
and saves the result on the shelf doc as chapFix {original: fixed}. Only that book triggers it; other books untouched.

## 2026-11-29: "isn't a PDF or EPUB file" for Windows short names
Her laptop sometimes gives the browser 8.3 short names (DENTAL~1, ILLUST~1.EPU), so the extension check failed.
The file chooser now looks inside the file (%PDF- / zip with application/epub+zip) and renames it to .pdf/.epub.

## 2026-11-29 · Canvas sync
- Server reads Canvas every 30 min (read-only), stores doc `canvas`. App shows Canvas dates, submitted status, marks,
  LockDown/time-limit pills, "Today" card, announcements page, sync status in Classes.
- First sync found: DH110 Test 1 is **Dec 14** 11:50–12:45 on Canvas (planner had Dec 7). DH150 Quiz/Test 1 is Dec 1, 2:00–2:40 PM.
  DH150 also has a Canvas "Quiz 1 (LockDown)" open until Apr 9 (probably the LockDown practice quiz).
- Several courses have an undated "Quiz 1" on Canvas (likely practice/placeholder); shown only on class pages.

## 2026-11-29 · missing FPI modules + no double-tap zoom
- Gehrig's PDF chapter list skips Modules 9, 14, 22, 25, so readings like "FPI ch 14, 16" couldn't open/count them
  and the reader's chapter list lacked them (Module 8 also ran on through 9). app/chapfix.js now finds gaps in numbered
  chapter lists, locates the title page + running header in the page text, and saves `chapAdd {title: page}` on the
  shelf doc (`{}` = checked). Used by the reader and by Readings (plan.js bookData). Found: 9→p230, 14→338, 22→581, 25→657.
  db.json copied first to backups/db-before-chapadd-*.json.
- iPad: double tap (finger or Pencil, e.g. while highlighting) zoomed the page. plan.css sets `touch-action:manipulation`
  everywhere (box mode keeps `none`). Pinch zoom still works.

## 2026-11-29 · freehand marker, ballpoint pen
- Pencil Marker used to be held to a straight line (vertical movement scaled to 15%). Now fully freehand, round ends.
- Pen is now a ballpoint: new strokes saved with `st:"ball"`, drawn as a filled outline (width 0.0019 × size of page width,
  ±30% from smoothed Pencil pressure, light point smoothing, small round ends), finer point spacing, predicted points
  drawn ahead of the tip while writing (not saved), up to 3000 points per stroke. Old pen strokes look the same as before.
- Stroke stabilization 55% (`INK_STAB` in ink.js) for pen and marker: drawn point keeps 55% of its lag per 1/60 s
  (time-based, so the same feel at 60/120/240 Hz), stroke catches up to the lift point at the end. Saved points are the
  smoothed ones. Predicted points removed (they fought the smoothing).

## 2026-11-29 · writing no longer vanishes / less lag
- Cause: every save reloaded the book's whole notes collection; an older reload answer could land after a newer
  stroke and replace S.anns without it (stroke vanished until the next reload). Each reload also redrew every page with notes.
- Fix: local.js ignores out-of-order reload answers (per-listener sequence) and after a write reloads only listeners
  for that path (the 2.5 s version poll still refreshes everything). extras.js `ANN_PEND`: saves/deletes stay pending
  and are laid over reloads until the server shows them. Snapshot handler redraws only pages whose notes changed
  (`annSig`, key-order-independent). Patches in build.py.
- Erasing: erased strokes are pending-deleted at once and never redrawn (inkSvg skips `_gone`), so they no longer flash back.

## 2026-11-29 · Notes (GoodNotes-style lecture notebooks), step 1
- Questionnaire answers + plan: notes/plan-notebooks.md. Canvas probe: 123 module files (88 PDF, ~22 Office).
- New ink engine (app/ink.js) for notebooks AND the Books Pencil: live stroke on its own canvas, drawn in the same event
  as the Pencil moves (+ a catch-up tail so stabilization 55% never looks laggy), finished strokes painted once onto the
  page canvas, no reloads while writing. Pens: ballpoint, gel, fountain (calligraphy 45° nib), rainbow, neon, highlighter;
  eraser (whole strokes), lasso (move / recolour / delete), undo/redo, 3 sizes, colour rows Classic/Pastel/Bright.
- Ink saved via an IndexedDB outbox → /api/ink (append-only file per notebook); works offline, syncs when back.
- Ink canvases exist only for on-screen pages that have ink (iPad memory). Book reader: "first canvas" selectors changed to
  `:scope > canvas` so re-rendering a page can't delete the ink canvas.
- Fixed backup(): pruning now only counts db-20* files (would otherwise have deleted other files in backups/).
- Tested in headless Chromium on a copy of the data: all pens, eraser, undo, lasso move, blank pages, reopen, book Pencil,
  her existing CDHO Handbook handwriting renders.

## 2026-11-29 · Microbiology readings opened the wrong place
- Samaranayake numbers its parts like chapters ("2 Basic immunology" holds chapters 8–10), and findChapter preferred the
  part over "2 Bacterial structure and taxonomy". Entries that contain numbered chapters are now penalised.
  Checked all 124 reading chapter links: only SAM ch 2–5 changed (all were wrong before).
- FPI "not available" on iPad = the home-screen app was still running an old copy; fully closing it fixed it.

## 2026-11-29 · Notes step 2
- LibreOffice installed (impress + writer + Carlito/Caladea/Liberation fonts). Test: Vital Signs .pptx (8 MB, 56 slides)
  → PDF in 6 s, ~250 MB RAM. 25 Office lecture files get converted on the first sync after deploy.
- Glitter pen, washi tape, 13 stickers (tooth, toothbrush, star, heart, check, bulb, flower, sparkles, arrow, EXAM!,
  IMPORTANT, REVIEW, ASK PROF?), shape snapping, paper styles, offline start (service worker), auto-update check.
- Fixed: notebook opening twice at app start (race between start-up render and lecture list arriving).

## 2026-11-29 · Dental stickers, class folders with previews
- Stickers: replaced toothbrush/bulb/flower/arrow in the tray (still drawn if already placed) with outline drawings to
  write on: molar side, premolar side, incisor front + side, molar chewing side, quadrant 1–8, upper + lower arch
  (arches generated from real crown widths, `archSVG`).
- Notes home = one folder per class (count, new, 3 preview images); `#notes-CODE` = that class's lectures by week as cards
  with first-page previews. Server makes previews with pdftoppm (poppler-utils): blob `<pdf blob>t`, JPEG 420 px, `thumb` field.

## 2026-11-29 · Notes step 3 + "My notebooks"
- Save as PDF with writing (tested: 52-page export, ink in the right place), slide-text search across lectures
  (tested: "pulse" → 16 slides, opens at the slide), page grid, Find in this lecture.
- Each class folder starts with "My notebooks" (her own notebooks) and a New notebook tile.

## 2026-11-29 · Two documents side by side
- For practice paper + answer key: "Side by side" in a notebook opens a second lecture/notebook/PDF beside it (picker lists
  the same class first, with search). Each side scrolls/zooms on its own, you can write on both; pens, zoom, find, pages and
  Save as PDF act on the side last touched. Sideways = left/right; upright = stacked; drag the divider to resize.
- Tested: two lectures open, writing on the right side saved to that lecture, undo, rotate to portrait, close one side.

## 2026-11-29 · Orofacial Anatomy chapters + reading progress
- BI's PDF outline had no page numbers at all. Filled from the book text (all 36 chapters, e.g. Incisors 155–172,
  local anesthesia 448–462); saved as `chapP` on the shelf doc. Workbook copies of chapter titles no longer win.
- Readings: progress bar per line from her highlights / Pencil marks (server `/api/readstat`), "Continue p. N" opens
  where she stopped. Tested: CDHO ch 9 (pp. 99–107, marks to 105) → 78%, Continue p. 105.

## 2026-11-30 · Smoother Pencil writing
- Bug: on a page with no writing yet, the stroke stayed invisible until the Pencil lifted (live layer shrank to 1 px
  because `sf.busy` was never set). Fixed; tested in WebKit: 0 → 4114 ink pixels visible mid-stroke.
- Less work per stroke: undo/redo buttons update in place instead of rebuilding the whole toolbar; prefs only saved when
  the recent colour changes; sending to the server waits ~0.4 s and never while the Pencil is down; the full device copy
  of the notebook waits 2.5 s and never while writing.
- Ink draws slightly ahead of the Pencil using predicted points (where the browser offers them); laptop Chrome/Edge use a
  low-latency canvas. Holding the Pencil still can't start a text selection on notebook pages.

## 2026-11-30 · Pens trimmed + stabilization slider
- Her request: toolbar pens are now only Ballpoint, Fountain, Neon, Highlighter (gel merged into ballpoint; glitter and
  rainbow removed). Old strokes made with gel/glitter/rainbow still draw, erase and move as before.
- "Stabilize" slider (0–100%) next to the sizes for every pen: INKP.stab = value × 0.0085 (old default 0.55 = 65%).

## 2026-11-30 · Smooth ink step 1: speed meter
- Hidden panel: tap "Saved" or the page number (e.g. "2 / 52") 5 times quickly. Shows strokes, strokes cut short by the
  iPad (pointercancel), Pencil landing off a page, events/s, predicted %, delay before the app sees an event, our work
  per event, pen-down / lift cost, slow frames while writing, pressure range, canvas memory.
- "Send to Claude" saves a run to `data/users/local/inkstats/<id>` (read them from /var/lib/chairside/db.json).
- Test machine (headless WebKit, no GPU): pen down avg 58 ms, worst 225 ms (live layers sized per page) → step 3 target.

## 2026-11-30 · Smooth ink step 2: nothing moves or loads while writing
- Her first meter runs (iPad 7, lecture, 156 strokes): our work per Pencil event 0.2 ms (max 3), pen down/up < 3 ms,
  0 strokes cut, 0 off-page; but 7% slow frames (longest 81 ms) and event delay p95 43 ms / max 125 ms → the hitches
  come from other work on the main thread, not the ink code. Pressure always ~0.1 → her pen probably has no pressure
  (Logitech Crayon?) → ask; step 4 should simulate pressure from speed when it's flat.
- Now: slides (notebooks) and book pages wait to start drawing until the Pencil has been up 350 ms (`inkIdle()`);
  a render already running finishes. Pages finished after scrolling away are dropped (was a memory leak: `el._vis`).
  One render per page per zoom level (`el._rg`).
- Palm: touches that land while the Pencil is down (or ≤150 ms after) can't scroll the page. A page still sliding
  when the Pencil lands stops (overflow:hidden for 2 frames). If the page moves anyway, ink stays attached to it.

## 2026-11-30 · Step 2 made it worse → fixed
- Her run after step 2: delay avg 41 ms (p95 126, max 412), 39% slow frames, longest 202 ms (was 13 ms / 7% / 81 ms).
  Cause: slides waited for 350 ms of "Pencil up", which in real handwriting lands in the middle of the next word, and
  then a whole page render ran at once. Also removed the overflow:hidden "stop sliding" trick (rebuilds the scroll layer).
- Now: page renders (notebooks + books) pause between pdf.js steps while the Pencil is down (`renderTask.onContinue =
  inkPauseRender`) and resume the moment it lifts; renders start immediately on scroll as before. Pre-render distance on
  iPad 120% → 60% of a screen. Meter also records raw Touch.force (her pointer pressure was a flat 0.12 on every point
  with a 1st-gen Apple Pencil, all 696 strokes in cv1496459).
- Her run after the fix (88 strokes, lecture): delay avg 13 ms (p95 38, max 138), 7% slow frames, longest 89 ms,
  canvases 67 MB (was 90). She: "it feels good". Touch.force is also a flat 0.120 → her pen sends no pressure at all
  (likely a third-party "Pencil"-type stylus, or pressure off) → step 4 must simulate pressure from speed.

## 2026-11-30 · Smooth ink step 3: lighter layers + no blank flash on zoom
- Her pen is a Metapen A12 (no pressure). Noted in CLAUDE.md.
- One live layer instead of two full-page ones, sized to the visible part of the page (iPad 7 landscape: 2112×1580
  instead of 2 × 2112×2733 → ~70% fewer pixels). The old "tail" is wiped by clearing its box and redrawing, clipped,
  the finished pieces of the stroke that cross it. Tested: self-crossing loops, nothing left after lift, lasso move.
- Slides on small 3 GB iPads (`SMALL_IOS`, long side ≤ 1112 pt): 2.6 MP per slide (1.9 MP side by side) instead of 3.6.
  Book pages were already capped at 4.5 MP on iOS (ipad_patch.py).
- Her report: zooming made the screen go blank for a moment. Zoom, rotation and side-by-side now keep the old slide
  pictures (stretched) until the sharp ones are drawn (`canvas._gen` = zoom level it was drawn at).
- Her run after step 3 (160 strokes, 3 min): 7% slow frames (no change), delay avg 17 / p95 54 / max 229 ms,
  one 362 ms freeze. Step 3 did NOT measurably help writing (my 4–5% estimate was wrong). She found scrolling right
  after opening a lecture laggier → caused by the step-2-fix pre-render cut (120% → 60%) + all nearby slides drawing at once.
- Fix: slides go through a queue (`NBQ`): two at a time, closest to the middle of the screen first (active pane first);
  pre-render distance back to 120%; slide sharpness back to 3.6 MP (the 2.6 MP cap didn't move her numbers).
  Test (cv111 open, slow test server): visible slides drawn ~1 s sooner (p13 6.0 s / p14 6.4 s vs 7.0 / 7.2 s).

## 2026-11-30 · Smooth ink step 4: nicer ballpoint + fountain
- New strokes from ballpoint/fountain carry `v: 2` (server keeps raw JSON); older strokes draw exactly as before.
- v2 look: width from pressure, or from writing speed when the pen sends none (`INKP.flat[pointerType]`, learned per
  stroke: raw pressure range ≤ 0.03 over ≥ 8 points = flat; her Metapen = flat). Speed = screen px/ms, smoothed over
  ~45 ms → `speedPressure()` 0.3–0.75 stored as the point's pressure (so exports/other devices draw the same).
- Start taper over 3.2× pen width (causal: same while writing and after), end taper over ≤ 2.4× width applied when
  the Pencil lifts (`_live` flag while writing). Snapped shapes (line/oval/rectangle) drop v2 and stay even.
- Tested: first stroke, undo/redo, server save, self-crossing loops, live layer empty after lift. Comparison image
  made in WebKit (ends of short dashes show the taper; thickness change with speed is subtle on purpose).

## 2026-11-30 · Lasso: resize + change pen; washi tape out of the toolbar
- Selection box has a corner handle (bottom-right, `.inkSelH`): drag to scale the selection from its top-left corner
  (0.2×–5×); points and pen width scale together (`inkScale`, one undo step).
- With a selection, tapping Ballpoint/Fountain/Neon/Highlighter changes the selected strokes to that pen
  (`retoolSel`): width keeps its size relative to the pen, colour kept (highlighter or rainbow ↔ others take the pen's
  current colour); ballpoint/fountain get v2 only if the stroke's pressure varies (else old look). One undo step.
- Washi tape removed from the toolbar at her request (tape already placed still draws/erases/moves).
- She authorized deploying as soon as a change is done and tested (Nov 30, for this request).

## 2026-11-30 · Smooth ballpoint + fountain (one filled shape)
- Her question: why does neon look so much smoother? Neon/highlighter are one path; ballpoint/fountain were many
  stroked pieces (constant width each) → small steps at joints, worst on fountain curves.
- v2 strokes (ballpoint/fountain since this morning, incl. her few from today) now draw as one filled outline
  (`drawOutline`): same midpoint-quadratic centre line sampled every ~2.5 px, width as a quadratic along each piece,
  round tips, extra round blob at sharp turns (cos < 0.5) so folds never open.
- Live: finished pieces drawn once in chunks of ≥ 8 pieces; each event only clears the previous tip box, restores the
  chunks under it (clipped) and redraws pieces after the last chunk + newest/predicted point.
- Speed (slow test server, 3 × 250-point lines): realistic writing 1.4 ms/event vs 1.1 before, pen lift 21 ms vs 31;
  pathological zig-zag scribble 6 ms vs 1.8 (a full-redraw first try was 11 ms → rejected).

## Nov 30 2026: flashcards step 2 (cloud session, branch `flashcards`)
- Card store on the server outside db.json, like the ink: `server/cards.go`. Notes/cards journal (`items.jsonl`, a write
  only wins if its "u" is newer, so an offline phone can't undo the iPad), answers in `reviews.jsonl` (never rewritten,
  undo = an extra line), daily copies, Go tests.
- `app/cards.js` (FC): local copy in localStorage (`cs-fc-v1`) + outbox (`cs-fc-out-v1`) so studying works offline;
  "changes since" sync; queue (learning → due reviews weakest first → new up to 20/day); counts per class; migration.
- Bug caught in testing: an async "sending" flag cleared inside the function stuck when there was nothing to send.

## Nov 30 2026: flashcards step 3
- Cards tab replaces Week in the bottom bar (badge = cards due). Review screen: Show answer → Again/Hard/Good/Easy with
  the next interval on each button, undo, source link to the book page, learning cards come back in the same session,
  a new card every ~4 reviews. Coming up: "Flashcards" card with per-class counts; calendar has 3 weeks / Month / Week.
- Old cards: nothing moves until she taps "Bring over" (db.json snapshot first). The old reader card panel still makes
  old-style cards until step 4; re-running "Bring over" picks up new ones (idempotent).
- CSS class clashes found in testing: `.fc` (old review card) and `.month` (planner) → used `.fcb`, `.mcalm`, `.mcout`.

## Dec 1 2026: her 11 old cards deleted, DH150 Quiz 1 cards, class picked from Readings (server session)
- She asked to delete her 11 old cards (all AI "suggested" leftovers): removed from db.json (copy first:
  `backups/db-before-card-delete-20261201-012528.json`). Server stopped during the edit.
- 50 basic cards for DH150 Quiz 1 (Dec 1, L1–L6) written from her Canvas slides straight into `cards/items.jsonl`
  (ids `q1dh150_NN`, tags "Quiz 1" + lesson, `x` = slide source). New cards a day set to 50 so all show today.
- "Bring over" no longer asks which class: `FC.codeForBook(bookId, page)` = class whose reading covers that page
  (chapter range via `FC.chapterRange`, set by cards-ui.js, or her own page range), else the class that reads the most
  chapters of the book. She's only asked for books no reading uses.

## Dec 2 2026: PDF import progress + previews, 160 flashcards
- She imported Micro PDFs and only saw a short "Adding your PDF…" toast, then nothing until it opened later.
  Now `importPdf` (notes.js): upload by XHR with a % / MB counter in a tile in the class folder AND a bar at the
  bottom of every screen (`#impBar`), then "Making the preview…", then it opens (only if she's still on that
  screen; otherwise a toast). Failure → message + Try again. Several PDFs can be picked at once.
- The uploaded file goes straight into Cache "cs-files" so the notebook opens without downloading it again
  (test: first page 0.3 s after the upload finished).
- Previews: server `POST /api/thumb?blob=` (lectures.go `handleThumb`, pdftoppm page 1 → blob `<blob>t`),
  saved as `thumb` on the nb doc. Older imported PDFs get one the next time Notes is opened (`backfillThumbs`).
  Class folders on the Notes home now also show her own PDFs' previews.
- Flashcards: 20 per class that has started (DH110, DH133, DH150, EN101, GE120, HS120, HS121, SR134; Clinic,
  Histology and A&P haven't started). Ids `d2<code>_NN`, tags "Up to Dec 2" + lesson. Source: notes/cards/cards_dec2.py.
  From her Canvas slides (Micro: her own imported PDF). EN101 and SR134 have no slides on Canvas yet → written
  from the syllabus topics (said so on each card). DH150 cards avoid repeating the 50 Quiz 1 cards.

## Dec 2 (evening): Claude features, Sync now in Notes, duplicate cleanup, GitHub builds
- Claude (her API key, Opus 5.5): cards from a lecture with her notes + reading highlights, blank-page sessions with the
  slides beside her (she asked to see the PowerPoint: 120-slide decks are too much to recall cold), mock exams. See CLAUDE.md.
- Notes home + class folders: "↻ Sync now" (teachers post files mid-class).
- Removed her 6 imported PDFs that were byte-identical to the Canvas copies (Micro 1-2/2-1/3-1, Stats L1–3); her Stats L1
  writing was copied to `ink/cv1501361.jsonl` first. Backup: backups/db-before-dedupe-20261202-195414.json.
- Compiling the Anthropic Go SDK on the 1 GB droplet swapped for 30+ min and got sessions killed → server now builds on
  GitHub Actions (`.github/workflows/server.yml`, ~3 min) and `scripts/fetch-server.sh` installs it. Her preference.
- go.mod now Go 1.25 (SDK needs ≥1.24); local builds need `GOTOOLCHAIN=go1.25.5`.

## 2026-12-02 · Explanations ("Explain") in Notes
- Her ask: the HS120 instructor goes slowly and assumes high-school biology; she doesn't want to stop the class.
  She wants plain explanations next to each lecture in Notes, optional (not a forced pre-class step), app not
  overloaded, and no API spending (she doesn't want ~$25/month of API).
- Built: `explain/` folder (markdown + index.json) copied by deploy.sh to /vendor/explain/; "? Explain" chip on lecture
  cards + "Explanations" row in the class folder; reader in the sheet. No server change, nothing loaded until opened
  (only the small index). First one: HS120 Lecture 1 Basic Bacteriology.
- Tested: build + scripts parse; matching ("Lecture 1", "Lec01", "Basic_Bacteriology" yes; "Lecture 10", "Lecture 5
  Medical Bacteriology" no); rendering in Chromium. Not yet tried on her iPad.

## Dec 2 2026 (night): branches merged, auto-update from GitHub
- main fast-forwarded to `flashcards` (Claude features, cards, imports) + merged `claude/loving-newton-jpylk7` (Explain).
- Her ask: the server should check GitHub on an interval and pull changes itself. Built `scripts/auto-update.sh` +
  systemd timer (every 5 min, `scripts/install-auto-update.sh`). See CLAUDE.md "Everyday commands".
- Auto-update tested: a commit pushed from another clone was pulled by the timer.

## 2026-12-02 · Tutor: chat with Claude in the hub
- Her ask: a Claude "teacher" inside the hub with its own conversation history, so she doesn't have to send slides to a
  separate chat. She wanted it on her weekly subscription; explained that an app can't use the subscription (terms, risk
  to the shared account), so it uses her API key. Her choices: Sonnet 5.5, hard cap $5/month for the tutor.
- Built: server/tutor.go (streamed answers, saved chats, lecture + her handwriting as context, prompt caching, cap),
  app/tutor.js + tutor.css (side panel, history, example questions), "✦ Ask" in notebooks and "✦ Ask the tutor" in class
  folders. ai.go: error messages moved into aiErr() so both features share them.
- Estimated cost: first question of a lecture chat ~$0.03–0.05 (writes the lecture to the cache), follow-ups ~$0.01.

## 2026-12-07 · DH110 mock exams, Listen (ElevenLabs), card editing, picture cards
- DH110 Test 1 (Dec 7, 12 pm): two 25-question mocks from her LEC 1–3 notes + Ms. Nicole's Test #1 Review page. Shipped first (her priority).
- Her ask: study in the shower with sound. Her answers: pick cards each time; no effect on the schedule; hands-free with the
  phone locked; her ElevenLabs cloned voice (she has Pro this month); 8 s pause; make all audio now, then nightly;
  iPhone voice as backup. Built server/tts.go + app/listen.js (one joined mp3 per session for locked-phone playback).
- Her ask: edit cards (✎ while studying + list per class; edits keep the schedule).
- Her ask: picture cards for Dental Anatomy ("point to a place, which part is this?"). Her answers: from slides, book pages
  and photos; Claude makes them; arrow style; all labels hidden; straight into the deck; she picks which lectures.
- Tested here: Go tests (speech text, MP3 joining timings + constant bitrate, bbox parsing, picture build), real ffmpeg MP3s
  joined and decoded (pauses exactly 8 s / 2 s), Chromium phone run with a fake ElevenLabs (key → cloned voice picked,
  make audio, play, ⏭, answer reveal, edit, picture card front/back/editor). Not yet with the real APIs or on her iPhone.

## Dec 7 2026 (evening): Cards tab grouped by class
- She wanted: open Cards → all classes → tap one → everything for that class (flashcards, mocks), plus a way to study all at once.
- Her answers: all 11 classes as tiles; tile shows due/new + next test countdown; a Cram button per class that doesn't touch
  the schedule; "Study everything" = all due flashcards only; class page = cards, then mocks, then Claude tools; settings
  behind ⚙; "To sort" inside each class with a badge on the tile.
- Built in cards-ui.js (viewCards/viewCardsClass/viewCardsSet, cram), mock.js (filter by class), ai.js (aiSection(code),
  aiSettings, aiNeedLec), listen.js (lsnSection(set), data-lsncls), pic.js (picSheet(code)), plan.js router (#cards-CODE).
- Tested in Chromium (iPhone 13 size) on a test server: tiles, class page, cram (schedule unchanged), Listen per class, ⚙ page.

## Dec 7 2026 (late): whole-app look cleanup
- She asked to screenshot every tab and make the app feel like one thing again (features had been piling up).
- Found: 3 different class tiles, Books looking like another app, 3 list styles for dated things, 8 crowded tabs, iPhone
  sideways scroll in a Notes class folder, grey filler boxes in Readings, no links between a class's Info/Notes/Cards.
- Her answers: merge Exams + Deadlines into "Due"; Cards-style tiles everywhere; Info · Notes · Cards switcher; Coming up =
  next test, today, cards; Books restyled with picker + Review button removed; line icons instead of emojis; compact test rows.
- Tested: screenshots of every tab on iPhone 13 + iPad 7 sizes, Due interactions (tick without opening, expand, change date,
  filters, old links), Cards tests again. No page errors.


## Dec 8 2026: voice blank pages + cleaner notebook top bar
- She asked if talking a blank page still helps memory (yes: it's recall; writing is better for diagrams). Her blank pages take
  ~30 min, too long between classes.
- Her answers: both recording (ElevenLabs) and typing/keyboard mic; mix talking and handwriting freely, then tap Check with
  Claude herself; start from Coming up, the lecture notebook and the Cards class page; spoken text on its own "Said out loud"
  page (editable, in the PDF).
- Top bar: one Claude menu + bookmark icon by the page number (was Ask · Claude · Class ended). Stickers: only Exam.
  Neon pen: glow around the tip so it doesn't look like the ballpoint.
- Fixed while testing: pen input tried to make an ink layer on the said page (nbSurface now skips pages without .inkHost).
- Same day: her palm pinch-zoomed the whole website while writing. Her answers: block it on iPad + iPhone everywhere, keep
  pinch on notebook pages, add pinch zoom to book pages, leave the laptop alone. Done in extras.js + viewport meta.

## Dec 8 2026: DH150 syllabus edited Dec 7
- Prof posted a new syllabus (and a Dec 3 announcement: class cancelled, midterm moved to the new year).
- Changes: Dec 3 cancelled (L7 on Dec 8), Dec 10 class (L8 + L9 + midterm review), midterm Fri Jan 8 1–3 pm.
- Her answers: hub + Google Calendar; show Dec 3 as cancelled; move readings with the classes (checkmarks kept);
  midterm = L1–L9 per syllabus with a "confirm" note; "Assignment #2" goes in Still to find out.
- New: cancelled sessions (`x:1`) in sessions.json, struck through in Coming up / Week, skipped for class counts and "next class".
- Same day: she picked the wrong slides for a blank page and couldn't fix it. Her answers: chip in the top bar AND a confirm
  on Check with Claude; changing jumps the slides beside the page; rename the page; keep old Claude result (re-check by hand);
  bookmarks untouched.

## Dec 10 2026: WHMIS picture cards
- Her ask: the WHMIS symbol cards described the pictures in words; she wanted the real symbols. New pack `hs121-whmis`: 8 cards, picture on the front (cut from the prof's Canvas sheet "IPAC L1 WHMIS Symbols"), answer = class, one hazard, example (same as the sheet). Replaces cards d8hs121_035–038 (deleted by the pack's `drop` list). Tested in Chromium on a test server (101 → 105 cards, old 4 gone, images show).

## Dec 13 2026: Psych + Dental Anatomy test cards, Infection Control out of daily cards
- Her ask: cards for the rest of GE120 Lecture 1 (Test Mon Dec 14) and the same for DH133 (Test 1 Tue Dec 15); her HS121
  cards (mass-made for Quiz 1) made the daily cards too many, and the class ends Fri Dec 18.
- Packs `ge120-test-l1` (39) and `dh133-test1` (36: rest of Module 1 + Module 2 oral cavity). The cloud session couldn't
  reach the droplet, so no slide text: written from the course objectives + assigned chapters, checked against her Dec 2
  cards so nothing repeats. CARE principle skipped (acronym not confirmed).
- `settings.fcSkip` (default HS121): left out of Study everything / Coming up / badge / Listen today; still on its class page,
  checkbox "In my daily cards" there. Tested: node test of FC.queue, Chromium on a test server (packs added 39 + 36,
  hero says "all classes except Inf. Ctrl", toggle saves both ways, no page errors).
- Same evening: she asked to read the real slides through Canvas. Set up a personal cloud environment with her Canvas token
  (secure form, never in chat/repo) and downloaded GE120 L1 (Nov 30 version), DH133 Lec 1 + Lec 2, the numbering review
  answers and the Test 1 Review. Rewrote both packs from the slides (`*-slides`, 37 + 87 cards) and dropped the no-slides ones.
  Her ask: pictures in the Dental Anatomy cards → 26 picture cards from the slide images (labels covered by numbered boxes).
  Corrections vs the first try: mixed dentition ends ~13 (slides), circumvallate papillae 10–14 (slides), naming order = DAQT.
  Tested on a test server (Chromium, iPhone 13 + iPad sizes): old cards dropped, 37/87 added, pictures load, no errors.

- Dec 13 2026 (3rd round): she asked if all 70 slides of GE120 L1 were used. The Nov 30 file I used had 53; the first Canvas upload
  (file 1495361) has 68: slides 52–67 (basic communication model, communication process, Wilkins Table 3-1 barriers, physiologic/cultural/
  social/ethical barriers, groupthink, moral silence/deafness/blindness, bias in language, overcoming barriers, summary) were missing.
  New pack `ge120-test-l1-barriers` (20 cards incl. 1 picture card). Syllabus lists "barriers" under L1 and the test is L1 only.
- Dec 13 2026: 3 GE120 mock exams for the Dec 14 test (`ge120t1a|b|c`, 76 questions, all different), her ask "multiple choice, hard-ish".
  Followed the mock lessons: right option first, 4 lookalike choices (same shape, lists that differ by one item), scenarios.
  No GE120 past test exists yet in course-docs/past-tests/ to copy the prof's style from.
- Dec 14 2026: GE120 Test (open book, L1) postponed from Mon Dec 14 to Mon Jan 4 2027 (first class after the break), in person
  on campus, 14:30–16:30. Changed: COURSES grading def + a note, sessions.json (Dec 14 note, Jan 4 note + on campus), scope/GE120.md.
  Pack titles still say "Dec 14" (published pack files are never edited).
  Same day, later: the prof said the Jan 4 test will be ONLINE (not in person). Grading def fmt 'Online' + notes, sessions.json
  Jan 4 r "Virtual", scope/GE120.md updated.
  Google Calendar: the TEST event (it was still on Dec 14) moved to Jan 4 14:30–16:30, location Online, "log on at 2:30 PM";
  the Jan 4 Psych class event says the same.

## Dec 15 2026: cards by test
- Her ask: in Cards, open a class, tap "Test 1", study only that test's cards. New "By test" section on each class's Cards page
  (`app/cards-tests.js`): Study (schedule) + Cram all (no schedule change), her two choices; midterm/final include earlier tests'
  cards per the syllabus (her choice). Cards are matched by tags and by lecture (see CLAUDE.md "Cards by test"); she can fix a
  test's lecture list in its sheet. Checked with the real Canvas lecture names: DH133 Test 1 = Modules 1–2 + the 87-card pack,
  DH150 Quiz 1 = L2–L6, Quiz 2 = L7–L11, GE120 Test = L1. Weak spots: a few DH110 handouts match by words (e.g. the "Professional
  Image" article went to Test 2); HS131/HS132 tests have no known coverage yet.
- Future packs: tag every note with its test + lesson.
- Same day: 4 DH133 Test 1 mock exams (A–D, 28 q each) from the prof's Test 1 Review list; mock questions can now show a picture.
  Both changes shipped to main at her request ("put it live").

## Dec 16 2026: red "now" line in the Week grid
- Her ask: a red bar showing the current time in the schedule. Week grid (`weekBody`, also the Week view of Coming up's
  calendar) puts a `.nowline` in today's column; `nowLines()` places it after every render and every 30 s (hidden outside
  the grid's hours or on another week). Red line + dot, CSS in plan.css.

## Dec 17 2026: Infection Control final (Fri Dec 18)
- Her ask: check what the HS121 cards cover, remove irrelevant ones, 4 mock exams. The class ends with the final.
- Read the prof's Canvas files (IPAC Policies and Procedures 2026 slides, Hazardous Waste Management, Clinic Guidelines with
  Appendices A/B, CDHO IPAC Guidelines 2022). The final covers all lessons 1a–2b, and every card in the repo matched that material,
  so only a duplicate was removed (`d2hs121_17` waterlines = `d8hs121_091`). Cards she made in the app with ✦ Claude can't be seen
  from a cloud session (droplet not reachable), so they weren't checked.
- Pack `hs121-final`: 14 cards for the clinic-guideline rules the deck lacked. Mocks Final A–D (`hs121fa…fd`, 120 questions, lookalike
  choices, ~2/3 on 2a/2b since Quiz 1 mocks A–D already cover 1a–1b), shown first on the HS121 page.
- Tested on a local test server (Chromium): duplicate dropped, 14 added, all HS121 cards under "By test → Final", mock A opens, no errors.
