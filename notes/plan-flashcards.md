# Plan: new flashcards (FSRS)

Status: **in progress on branch `flashcards`** (Claude in the cloud session codes; she deploys with
`git pull && ./deploy.sh`, plus a server rebuild for Go steps). The server Claude should **not** edit the app meanwhile.

## Her decisions (Nov 30)
- Cards UI in **English** (like the rest of the app). Rating buttons: Again / Hard / Good / Easy.
- **Cards replaces Week** in the bottom bar. Because Week goes away, the Coming up calendar must let her
  **scroll through the month / switch views** (e.g. 3 weeks · month · week grid).
- **20 new cards per day** by default (setting).
- **No Anki import/export** (she won't use it): dropped.

## Her decisions (Dec 2): daily study workflow
- Her day: classes → a **blank page after each lecture/reading** (writes everything she remembers) → Claude
  compares the blank page with the slides/reading and **makes cards from the gaps** → she reviews.
- **Number of cards per lecture depends on her gaps, not a fixed 10.** Card what she forgot, got wrong or mixed up
  on the blank page; don't card what she already recalled well. Roughly 5 cards for an easy lecture, 15 for a hard one.
- Her exams are mostly **multiple choice**: prefer cards that **contrast look-alike notions** ("X vs Y?"), since
  wrong options are usually close neighbours. Mock exams stay useful before tests.
- **Reviews before new cards**; keep the daily new-card cap (20/day) so reviews don't pile up on 3-class days.
- She grades strictly. Correct but hesitant = **Hard**; **Again** only when wrong (Again too often bloats reviews).

## Old system (what we're replacing)
- Cards per book: `data/users/<uid>/cards/<bookId>/<cardId>` {front, back, page, annId, status active|suggested, due,
  interval, ease, reps, lapses, createdAt}. Hand-tuned SM-2 (`schedule()` in chairside.html), no review history,
  text only, book-only, AI suggestions (gone on the server, leftovers may stay "suggested").
- Every answer rewrote db.json and made every device re-download the whole collection.

## Design
- **Algorithm:** `app/fsrs.js`, FSRS-5 (same maths as ts-fsrs 4.7.1; 0 differences on 10 000 random answers,
  `tests/crosscheck/ts-fsrs.cjs`). Steps: new Again 1 m / Hard 5 m / Good 10 m / Easy → review; (re)learning
  Again 5 m / Hard 10 m / Good → review. Day rolls over at 4 am local. Retention 0.9. Optional fuzz.
  Tests: `node --test tests/*.test.js`.
- **Notes → cards** (like Anki): a note holds content (type basic | cloze | image | occlusion, fields, course, week,
  tags, chapter, source {kind: book|slide|blank, ids, page}); each note makes 1+ cards (cloze c1/c2…, one per mask)
  with their own FSRS schedule. Review log: one line per answer (card, rating, time, ms taken, state before).
- **Storage:** server-side store outside db.json (like ink): `/var/lib/chairside/cards/` (notes + cards JSON, reviews
  append-only `.jsonl`), API `/api/fc/*` with "changes since" sync; daily copies in backups. Images = normal blobs.
- **Migration:** backup first; old card → basic note + card (FSRS state via `fromSM2`, same due date), source
  book/page/annId kept; course auto from the book when one course uses it, else a one-time "pick the class" screen;
  "suggested" → "To sort" inbox; old docs untouched until she confirms; idempotent (ids derived from old ids).

## Steps (one commit each)
1. ✅ FSRS module + tests.
2. ✅ Server store + API + migration (dry run first). `server/cards.go` (+ `cards_test.go`), `app/cards.js` (FC),
   `/api/ver` → `fc`. Tested in Chromium on a test server: dry run, migration with class picks, re-run adds nothing,
   answer + undo, second device, live update, cloze c1/c2 → 2 cards. The "bring over your old cards" screen comes in step 3.
3. ✅ Review screen, "Due today" on Coming up (per class), Cards tab (replaces Week) + Coming up calendar views.
   "Bring over your old cards" sheet (dry run → class picks for books used by several classes → move). Tested on an
   iPhone-size Chromium: migration, review, undo, end screen, month/week views, library box.
4. Create from books (selection bar + highlight/note sheet; basic + cloze), card editor.
5. Image cards + image occlusion.
6. From slides (lasso → image card, "card from this slide").
7. Blank-page session.
8. Exam mode (class + chapters/weeks/tags, exam date from the planner, weakest first, readiness %).
9. Stats (streak, success rate 7/30 days per class, mastered vs learning vs to-work, next 7 days).
