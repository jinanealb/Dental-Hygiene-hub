# Chairside Study: project memory

This file is read automatically by Claude Code. Keep it up to date: when something important changes
(a decision, a new feature, a fixed bug, a preference), add it here or to `notes/history.md`.

## Who this is for
- Jinane, Dental Hygiene student at Oxford College (Scarborough campus, Toronto), Semester 1: Nov 23 2026 – Apr 9 2027, Group A.
- Uses an iPhone, an iPad with Apple Pencil, and a Windows laptop (MSI, French keyboard layout).
  iPad = **7th generation** (A10, 3 GB RAM, 60 Hz), iPadOS 18.7, Scribble off, matte protector.
  Pen = **Metapen A12** (no pressure: Safari reports a flat 0.12; ink should get thickness from speed, not pressure).
  Old iPad: performance and canvas memory matter most for writing.
- Writes casually and briefly. Answer in plain, short English. No jargon unless asked. Don't make her wait on
  long explanations; do the work, then say what changed and anything she must check.
- Look she likes: light theme, **square-ish corners (2–4px), modern but professional**, compact text, colour per class,
  exams in red. Fonts: Inter / Inter Tight.

## What the app is
One web app, two halves, in a single file (`app/app.html`):
1. **Books ("Chairside Study")**: a PDF/EPUB textbook reader with highlights (4 colours: Key point / Definition /
   Exam likely / Clinical tip), notes, bookmarks, flashcards with spaced repetition, Apple Pencil ink (pen/marker/eraser).
2. **Semester planner**: Coming up (3-week calendar), Due (tests + assignments), Week grid, Readings
   (per week, per-chapter checkboxes, page counts, links into the books), Classes (grade tracker, rules, contacts).

Live at **https://137-184-175-96.sslip.io** (DigitalOcean droplet, Toronto, Ubuntu 24.04, password login).
An older copy exists as a claude.ai artifact (https://claude.ai/artifact/1u16Yy71LutFZSgm2nwPRs). It is **no longer the
source of truth**; this repo is. Don't edit both.

## Layout
```
chairside.html            base of the Books half (reader, library, flashcards); the build patches it
semester.template.html    planner DATA: COURSES (grading, dates, lessons, notes, missing), GLOBAL_MISSING, PREP, RULES, CONTACTS, RB
sessions.json             every class/exam session from the official schedule: {d,c,s,e,k:'class'|'midterm'|'final'|'event', r?, n?} + breaks
app/build.py              builds app/app.html from the pieces below (string patches with exact-count asserts)
app/plan.js               planner code (views, router, state, add/edit forms, readings checklist)
app/plan.css              app shell + planner styles + Pencil toolbar
app/local.js              stand-in for the artifact runtime (claude.use db/assets/user) → talks to this server's REST API
app/extras.js             backup/restore, phone QR (Windows app), findChapter, steadier PDF text selection
app/ipad_patch.py         patches into chairside.html: Pencil button, iPad scroll tuning, restore → "needs file" flow
app/page_patch.py         book pages: whole-part download fallback when streaming fails; shows why a page failed
app/ink.js                ink engine (canvas, instant live layer, pens, eraser, lasso, undo, offline outbox) + Books Pencil glue
app/notes.js / notes.css  Notes tab (lecture shelves per class) + notebook screen (inlined into the planner script)
server/                   Go server for this droplet (HTTPS via autocert, password login, REST API, files) + setup.sh
windows/                  older Windows home-server version (no login; for the .exe package)
vendor/                   pdf.js 3.11.174, pdf-lib 1.17.1, jszip 3.10.1 (served locally so books open offline)
course-docs/              text extracted from her syllabuses, outlines, handbook, official schedule, calendar exports
notes/history.md          what was built and why, decisions, known issues
```

## Everyday commands
- Build + put live: `./deploy.sh` (builds, keeps the previous live file as `/opt/chairside/app.html.prev`, copies the new one).
  Refreshing the app shows changes; no restart needed for app changes.
- Undo the last deploy fast: `cp /opt/chairside/app.html.prev /opt/chairside/app.html`
- Server program changes (server/*.go): **build on GitHub, not on the droplet** (her preference for bigger changes, Dec 2):
  the droplet has 1 GB RAM and compiling the Anthropic SDK there swaps for 30+ min and starves the live server.
  Commit + push → workflow `.github/workflows/server.yml` (vet, test, build) → `scripts/fetch-server.sh` downloads that
  build for the current commit, keeps `/opt/chairside/chairside.prev`, installs and restarts (`--no-install` = just
  save `server/chairside` for testing). Small edits that don't touch the SDK can still build locally with
  `GOTOOLCHAIN=go1.25.5 go build -p 1 -o chairside .` (go.mod needs Go ≥ 1.25; the system Go is 1.22).
- **Auto-update (Dec 2 2026): pushing to `main` on GitHub = live within ~5 min.** Timer `chairside-update.timer` runs
  `scripts/auto-update.sh`: fast-forwards this repo to origin/main, then `fetch-server.sh` if server/ changed and
  `./deploy.sh` if app files changed (app/, chairside.html, semester.template.html, sessions.json, vendor/, explain/).
  Docs-only commits deploy nothing. It skips (and logs why) if the repo here is not on main, has uncommitted edits, or has
  unpushed commits, so work in progress on the droplet is never overwritten. What's live: `.git/chairside-live-app|server`
  (a failed step retries next run). Log: `journalctl -u chairside-update -n 50` · Pause: `systemctl stop chairside-update.timer`
  · Reinstall/change interval: `scripts/install-auto-update.sh`. Cloud sessions: work on a branch, merge to main to ship.
- Logs: `journalctl -u chairside -f` · Status: `systemctl status chairside` · Password: `sudo chairside-password`
- Commit every working change with a clear message. Push if a remote is set.

## Data: never lose it
- Lives in `/var/lib/chairside` (owned by user `chairside`): `db.json` (all notes, progress, planner), `blobs/` (book files,
  covers, chapter lists, search text), `backups/` (daily db copies, 30 kept), `config.json` (password hash + sessions), `certs/`.
- **Never delete or rewrite files there** unless she explicitly asks. Before any change to stored data, copy `db.json` first.
- Document paths (the app sees uid `local`): `data/users/local/shelf/books/<bookId>`, `.../marks/<bookId>/<annId>`,
  `.../cards/<bookId>/<cardId>`, `.../settings`, `.../plan` (planner: done, read, grades, dates, custom{items,readings}, tomb).
- Checkmarks merge by timestamp with tombstones (`tomb.read`, `tomb.done`) so devices don't undo each other.

## How the build works (read before editing)
- `build.py` reads `chairside.html`, applies `rep(old,new)` patches that must match **exactly once**, then inlines
  `local.js` (script 0), `extras.js` + `ink.js` (end of script 1, before `boot()`), and `plan.js` with planner data (script 2).
  If you change text in chairside.html that a patch targets, update the patch too, or the build stops with "expected 1 of …".
- Planner data changes (new test date, readings, notes) usually go in `semester.template.html` (COURSES) and the
  readings list `const RD = [...]` inside `chairside.html` (JSON; each item {d,e,c,n,col,t,s:[[label,bookKey,chapters,optional,pageRange?]],g:[tags],pre}).
  Reading checkbox ids come from course code + title hash: renaming a reading's title resets its checkmark.
- Book keys for readings: DW (Darby & Walsh), FPI (Gehrig, "Dental Hygiene Fundamentals" on her shelf), WILK (Wilkins),
  BI (Brand & Isselhard, "Orofacial Anatomy", its PDF chapter list has no page numbers), FEHR (Fehrenbach & Popowics),
  HER (Herlihy), SAM (Samaranayake), DL (Davies & Logan), CDHO (Registrants' Handbook), IPAC (CDHO IPAC Guidelines).
  IPAC page ranges are PDF pages = printed page + 1.
- Books whose chapter list has no page numbers (BI "Orofacial Anatomy"): chapfix.js `chapFillPages` finds them from the
  text ("CHAPTER N" running headers, unit title pages, ".e2" answer pages, then section titles inside each chapter) and
  saves `chapP` (one page per outline entry, in order) on the shelf doc. findChapter prefers real chapters over workbook copies.
- Reading progress: `/api/readstat?book=` = marked pages (highlights, notes, old + new Pencil ink); a reading line shows
  a bar (furthest marked page or lastPage in the chapter range) and "Continue p. N"; pages-left totals subtract it.
- Test changes before deploying: at least run the build; if Node is installed (`apt-get install -y nodejs`), check scripts parse:
  `node -e "const h=require('fs').readFileSync('app/app.html','utf8');for(const m of h.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(m[1]);console.log('ok')"`

## Things that don't exist on this server
- Automatic book naming (it used the artifact's built-in Claude).

## Claude features (built Dec 2 2026, her own Anthropic API key, model claude-opus-5-5)
- Server `server/ai.go`: key in `/var/lib/chairside/ai/key` (0600; set from the app: Cards tab → ✦ Claude → Add API key;
  `GET/POST/DELETE /api/ai/key`, never sent back). Spend log `ai/usage.jsonl` ($4/$20 per M tokens), month total in the app.
- `POST /api/ai/run {kind:cards|blank|mock}` → job doc `data/users/local/ai/<id>` {status waiting/running/done/failed, step,
  result, usd}; one job at a time (streamed, structured JSON output, server-side refusal fallback). Long inputs (her card
  fronts, readings) stay in memory, not db.json. A restart marks running jobs failed.
- What Claude sees: slide text (pdftotext / `<blob>x`) + a JPEG of every page she wrote on (pdftoppm page + her ink drawn
  in Go, `drawInk`), her blank pages, and for readings (`reads` = book page ranges of the class's readings up to today,
  computed in the app by `aiReads`) her highlights/notes text + book pages with her Pencil marks (rendered from the
  book's part PDFs). Check offline without sending: `chairside -data … -ai-preview <nbId> -ai-out <dir> [-ai-reads JSON]`.
- App `app/ai.js` + `ai.css`: Cards tab "✦ Claude" (cards from a lecture, mock exam builder, blank page, recent jobs),
  bottom bar while a job runs, ✦ Claude button in lecture notebooks, blank-page notebooks (`doc.bp={lec}`) open with the
  slides beside them and have "✦ Check with Claude"; feedback sheet (score, missed → slide, mixed up, cards to add).
  Coming up shows "Blank pages to do" (lectures opened in the last 14 days with no blank page; Skip = `bpSkip`).
  Claude mock exams appear in Mock exams (`aiMocks()`, ids `ai<jobId>`). Added cards get tag `claude`.
- Class bookmarks (Dec 3 2026: a lecture often runs over 2–3 classes). "🔖 Class ended" in a lecture notebook toggles a
  bookmark on the current slide: lecture doc `stops:[{p,at}]`, purple "Class ended here" tab on the slide (tap = remove).
  Parts = slides 1–s1, s1+1–s2, …, then "the rest". Starting a blank page always asks which part (parts / whole / "slides
  a to b"); blank page doc `bp={lec,from,to}` (to 0 = to the end) or `{lec,whole:1}`. Older pages with neither are asked on
  "Check with Claude". Server `addLectureRange` sends Claude only those slides (+ her inserted pages among them) and the
  prompt says to score only them. Cards from a lecture with bookmarks ask which part (`from/to`). Mock exams use slides
  1–last bookmark per lecture (`ranges:{lecId:[from,to]}`; a bookmark on the final slide = whole lecture). New (never
  studied) cards whose `src` is a slide after the last bookmark wait (`FC.held`, set in ai.js) until that part is taught.
  "Blank pages to do" lists a lecture again when a part ending at a bookmark has no blank page.
  Dec 3: 166 of her ~220 earlier cards were linked to the bookmarked lecture file (`src.id`), slide = best text match to
  that file's slides (some came from another copy of the deck). Backup: `/var/lib/chairside/cards.pre-link-20261203-003455`.
  15 new ones now wait (DH150 L6 Explorers after slide 8, SR134 L1 after slide 10). Not linked: HS121 IPAC 1a (no lecture
  slides: the prof doesn't post them; cards come from the IPAC policies doc) and DH110 L3 (no bookmark yet).
  Her 20 EN101 cards were deleted at her request (backup `/var/lib/chairside/cards.pre-en101-delete-20261203-010924`).
  Dec 3 (catching up before midnight): 94 never-studied cards were merged into 42 bigger ones (same facts, ids `mg_<first old id>`,
  src/tags/ca from the first old card; studied cards untouched). Backup `/var/lib/chairside/cards.pre-merge-20261203-012934`.
- Automatic book naming is still off (old artifact feature).
- Her Google Calendar ("Dental Hygiene Sem 1") is managed from claude.ai chats with the Google Calendar connector, not from here.
  Colours there: exams red (11); Theory 9, Clinic & IC 7, Dental Anatomy 3, Histology 1, Micro 10, Stats 5, Psych 4,
  English 2, Professionalism & A&P 6, admin/closures 8. Exams have reminders 1 week + 1 day before.

## Listen, card editing, picture cards (built Dec 7 2026)
- **🎧 Listen** (Cards tab): cards read out loud with her **ElevenLabs cloned voice**. Server `server/tts.go`: key in
  `/var/lib/chairside/tts/key` (0600, set in the app), `config.json` {voice, voiceName, noAuto}; one clip per spoken text in
  `tts/a/<hash>.mp3` (hash = voice+model+format+text, so edits/new voice = new clip), model `eleven_multilingual_v2`,
  `mp3_44100_64`. "Make audio for N cards" once (her Pro month), then **3 am Toronto nightly** for new/edited cards.
  A session = ONE mp3 built on the server (0.6 s, then question · pause (default 8 s, 3–15) · answer · 2 s per card) in
  `tts/s/` (6 kept): keeps playing on a locked iPhone; lock-screen/AirPods ⏮ ⏭ = previous/next card (Media Session).
  Cards without a clip play after, with the iPhone voice (screen on, Wake Lock). Listening never changes the FSRS schedule.
  Picture cards are skipped. App `app/listen.js` + `listen.css`. Test with a fake server: `ELEVEN_BASE_URL=http://127.0.0.1:8098`.
- **Editing** (`app/cards-edit.js`): ✎ in the review screen (key E), "Cards" button per class (search, edit, delete),
  ✎ in "To sort". Saving keeps the schedule; "Start over" = `FC.resetNote` (new card, history kept).
- **Picture cards** (`server/pic.go`, `app/pic.js`): Claude job kind `pic` (her Claude key, Opus). Sources: lecture slides
  (Claude first picks ≤12 diagram slides from 480 px previews, or she types slide numbers), book pages, photos (shrunk to
  1600 px, uploaded as an asset). Printed labels come from `pdftotext -bbox-layout` (exact covers); Claude names each part
  and gives the arrow tip (end of the leader line). Note `{type:'occl', img, ar, hide:[[x0,y0,x1,y1]], masks:[{o,a,p:[x,y],l}]}`
  (0–1), one card per mask, ids `pic_<jobId>_<n>`; **all labels covered** while asking, the answer uncovers its own.
  They go **straight into the deck** (her choice). Editor: move arrow, rename, add/delete spots, remove/draw covers.
  Entry: Cards → ✦ Claude → 🖼 Picture cards, or ✦ Claude in a lecture notebook (current slide pre-filled).
  Not yet tried with the real ElevenLabs/Claude APIs or on her iPhone.

## Card packs (Dec 8 2026): cards written in a cloud Claude session reach her deck without the server console
- Put the notes in `packs/<id>.json` (`{id,title,notes:[{id,f,b,x,code,tags,ch,ca}]}`, FIXED note ids) and add
  `{id,file}` to `FC_PACKS` in `app/cards-ui.js`; push to `main`. deploy.sh copies packs to `/opt/chairside/vendor/packs/`.
- On load (`planStoreReady` → `fcPacks()`), each pack not in doc `data/users/<uid>/packs` is added with `FC.saveNote`
  (ids already present are skipped), then recorded there, so a card she deletes never comes back. Toast "N new flashcards added".
- `/vendor/` is cache-first in the service worker: never edit a published pack file; more cards = a new pack id/file.
- Picture cards in a pack (Dec 10): note `type:'image'`, `img:'/vendor/packs/img/<file>.png'` (shown above the question;
  Listen skips them). Images live in `packs/img/`, deploy.sh copies them. A pack's `drop:[ids]` deletes older cards it replaces, once.
  `hs121-whmis` = 8 WHMIS 1988 symbols (A–F, D1–D3) cut from the prof's Canvas sheet "IPAC L1 WHMIS Symbols", ids `d10whmis_<class>`;
  it dropped the 4 word-description symbol cards `d8hs121_035…038`.
- Dec 13 packs (from the real slides, read from Canvas in a cloud session): `ge120-test-l1-slides` = 37 GE120 cards (Test Mon Dec 14,
  L1 slides 7–52 that her Dec 2 cards didn't cover), ids `d13s_ge120_*`; `dh133-test1-slides` = 87 DH133 cards for Test 1 (Tue Dec 15):
  Lec 1 Dentition/Numbering + Lec 2 Oral Cavity + the numbering review answers + Test 1 Review ("which landmarks are more anterior"),
  ids `d13s_dh133_*`, 26 of them PICTURE cards (`packs/img/dh133-*.jpg`: slide pictures with each printed label covered by a
  numbered box, made with a PIL script; clinical photos for Fordyce, tori, exostoses, diastema…). Both packs `drop` the first
  Dec 13 packs (`d13ge120_*`, `d13dh133_*`, written without slides; their files were deleted). Picture cards now show big
  (`#fcRev .fcimg` up to 52vh; WHMIS symbols keep 170 px).
- GE120 Lecture 1 has 3 files on Canvas: the first upload (Nov 22, file 1495361, **68 slides**, the full deck) and the Nov 23/Nov 30
  versions (Nov 30 = 53 slides, cut off at "Last slide Nov 30"). Pack `ge120-test-l1-barriers` (Dec 13, 20 cards, ids `d13b_ge120_*`)
  covers full-deck slides 52–67 (communication model + Table 3-1 barriers, groupthink, moral silence, bias in language), with picture
  card `packs/img/ge120-commmodel.jpg`. Check for an older/fuller file before saying a lecture is covered.
- Cloud sessions can read her Canvas (GET only): personal environment "Dental-Hygiene-hub" has her Canvas token as a network
  secret for oxfordedu.instructure.com; file downloads redirect to per-file hosts (`a22304-<fileId>.cluster263.canvas-user-content.com`)
  and `inst-fs-yul-prod.inscloudgate.net` / `cdn.inst-fs-yul-prod.inscloudgate.net`, which must be on the allowlist (no wildcards).
- Dec 16: **from a class video** (her 1h46 Zoom "Test 1 Review" for SR134, shared from Google Drive): transcript with faster-whisper
  `small.en` (CPU, ~25 min; env needs huggingface.co + us.aws.cdn.hf.co, `HF_HUB_DISABLE_XET=1`), last frame of each slide = all his
  yellow highlights. Pack `sr134-test1-review` = 68 cards (ids `d16v_sr134_*`, tags `["Test 1","Day N"]`), 4 table pictures
  `packs/img/sr134-*.jpg` (2×2 cohort / case-control tables, stratified + blocked randomization). What he said is in `scope/SR134.md`;
  his real question in `course-docs/past-tests/SR134-test1-sample-2026-12-16.md`. Ask her to share long videos shrunk to 1 fps first.
- Dec 17: HS121 **final** (Fri Dec 18, 45%, all lessons 1a–2b). Checked every HS121 card against the prof's Canvas files (IPAC slides,
  waste slides, Clinic Guidelines + Appendices A/B, CDHO IPAC 2022): none off-topic (the final covers everything), so nothing was cut but
  one duplicate. Pack `hs121-final` = 14 cards (ids `d17hs121_*`, tags `["Final exam",lesson]`) for Oxford clinic-guideline rules the deck
  lacked (over gloves, leaving the unit, unit set-up/clean-up, Appendix B sterilizer monitoring/failure/recall, Appendix A, impressions),
  `drop:["d2hs121_17"]` (waterline card repeated by d8hs121_091). Mocks `hs121fa|fb|fc|fd` (30 q each, lookalike, heavy on 2a/2b), listed
  before the Quiz 1 mocks. Note: CDHO printed page N = PDF page N+2; Canvas file 1485267 is the full 63-page CDHO doc.
- Dec 17: `dh150-quiz2-slides` = 123 DH150 cards for Quiz 2 (Fri Dec 18, L7–L11), from the Canvas slides (Lec 7 strokes, Lec 8 sickles,
  Lec 9 universal curets, Lec 10 Graceys incl. picture-only slides: traditional pairing G11/G14 facial, G12/G13 lingual; L11 vital signs incl.
  Korotkoff phase chart), ids `d17_dh150_*`, tags `["Quiz 2","L7".."L11"]`. Mocks `dh150q2a|b|c` (30/30/29 q, lookalike, 1 pick-all each).
  Her ink on those slides was not read (cloud sessions can't reach the server: the proxy refuses `*.sslip.io` as an IP-style
  name, for allowed hosts AND network secrets). A read-only header sign-in + `/api/notes/preview` was written and tested
  (commit 409fd78, reverted in the next commit); it needs a real domain name for the droplet first.
- First pack: `hs121-quiz1` = 101 HS121 cards for Quiz 1 (Fri Dec 11), Modules 1a–2b (CDHO IPAC pg 4–57, waste, WHMIS,
  reprocessing, monitoring, environment), ids `d8hs121_001…101`, tags "Quiz 1" + module; none repeat her 20 Dec 2 HS121 cards.

## Cloud sessions can read the hub (Dec 18 2026, her ask: "so you can always get into the server")
- The cloud proxy refuses `*.sslip.io` (IP-style name). She made the free **DuckDNS** name `dentalhygiene.duckdns.org` pointing at
  137.184.175.96 (works through the cloud proxy, tested Dec 18). Environment "memory" allows it and holds the key as a network secret. `server/cloudkey.go` `hostPolicy`: besides `-domain`, the server answers and gets
  certificates for any `*.duckdns.org` name resolving to the same IP as `-domain` (no droplet change needed).
- **Cloud access key**: Cards → ⚙ → "Cloud access key" → Make a key (shown once; server keeps only a SHA-256 in
  `/var/lib/chairside/cloudkey`; Turn off deletes it). Requests with `Authorization: Bearer <key>` (or `X-Chairside-Key`)
  may only GET/HEAD, and only on `readAuth` routes: /api/ver, doc, col, ink, ink/list, notes/preview, fc/ (sync, reviews),
  lectures/search, readstat, /_blob/, /vendor/. Wrong keys count toward the login lockout.
- In a cloud session: add the DuckDNS host to the environment's allowed hosts and save the key as a network secret for it
  (request_credential, bearer); the proxy then adds the header. `/api/notes/preview?nb=<id>` = zip of slide text + pictures
  of the slides she wrote on (back from the reverted 409fd78).

## Cards tab by class (Dec 7 2026, her choices)
- `#cards` = ⚙ (→ `#cards-set`: new cards/day, 🎧 voice/pause/nightly, ✦ Claude key + spend + recent jobs), "Study everything"
  (all due + today's new, all classes), then one tile per class (all 11 + "No class" if any): due · new, next test with
  countdown (red ≤ 7 days, `fcNextTest`), "N to sort" badge. Tile → `#cards-CODE` (`#cards--` = no class).
- Class page (`viewCardsClass`): Flashcards (Study · **Cram** · 🎧 Listen · See/edit) → To sort for that class → that class's
  mock exams (`mkSection(code)`) → ✦ Claude for this class (`aiSection(code)`: cards from a lecture, picture cards, blank page,
  new mock; class picker skipped; its recent jobs).
- **Cram** (`fcCramSheet`/`fcCram`, RV.cram): all the class's cards or one lecture's, shuffled; Missed it (back in ~4 cards) /
  Got it (keys 1 / 2–4); never calls FC.answer, so the schedule doesn't change. Ends with "X of N right the first time".
- Route checks use `route().startsWith('cards')`.
- **Classes left out of the daily cards** (Dec 13, her ask: the 105 HS121 cards made the daily pile too big; HS121 ends with
  the final Fri Dec 18): `S.settings.fcSkip` (never set = `['HS121']`), `FC.skip(code)`. `FC.queue({})` (no class filter)
  leaves those classes out of learn/review/new and doesn't count their new cards toward the 20/day, so Study everything,
  Coming up's Flashcards card (no chip), the tab badge and Listen "today" skip them. The class page still studies them and has
  an "In my daily cards" checkbox; the Cards tile shows "Not in daily".

## Cards by test (Dec 15 2026, her ask): Cards → class → "By test" → Study / Cram one test
- `app/cards-tests.js` (inlined after cards-edit.js): class page section "By test" lists every test/midterm/final of the class
  (upcoming first, past ones grey) with card counts; tap → sheet: **Study** (due + new of that test, keeps the schedule, via
  `FC.list/queue({nids})`) and **Cram all** (no schedule change). Her choices: both buttons; midterm/final also hold the earlier
  tests' cards when the syllabus says they cover those lessons.
- How a card finds its test (no manual sorting): **tags** naming a test ("Test 1", "Quiz 1", "Midterm", "Final"; quiz = test) or a
  lesson ("L1", "Module 2", "M5", "1a", "Day 3") → COURSES `lessons[].on`; its **lecture** (`src.id`): "Lec 2"/"L2" in the file name →
  words of the name vs lesson titles → Canvas module number → that lesson's tests; a lecture named "Test 1 Review" → Test 1.
  Sheet → "Which lectures are on this test?" lets her fix the lecture list: `S.settings.fcTestLecs {"CODE:key":[lecIds]}`.
- **Every card pack written in Claude Code must tag each note with the test it's for AND its lesson**, e.g.
  `tags:["Test 1","Module 2"]` (DH133), `["Quiz 2","L8"]` (DH150), `["Midterm","M3"]` (HS132). Use the grading label from COURSES.
- HS131/HS132 Test 1/2 coverage isn't known (no lessons marked `on:['t1']`), so only tagged cards or lectures she ticks count there.
  When she learns what a test covers, add the key to those lessons' `on` in semester.template.html.

## One look for the whole app (Dec 7 2026, after a screenshot review of every tab; her choices)
- **7 tabs**: Coming up · **Due** · Cards · Readings · Classes · Notes · Books. Due (`viewDue`, plan.js) replaced Exams +
  Deadlines: one row style `dueRow` for tests/assignments/clinic checks (date block, chip, red title for tests, checkbox only
  for things you hand in; tap = expand: topics for tests, Change date, Class page). Filters: All / Tests / Assignments / Done
  (`dueKind`) + class chips (`dlClass`). Old `#exams` / `#deadlines` / `#todo` links still work (→ `#due` with Tests/Assignments).
- **Coming up order**: Next test → Today (today's classes + Canvas due/marks/news) → Blank pages to do → Flashcards → tiles →
  calendar → "Still to find out" (TBA dates + missing info merged).
- **One class tile** `ctile(code,href,body,side)` + `.ctiles` grid in Classes, Notes and Cards. **Class header** `classHead(code,
  'class'|'notes'|'cards',sub,acts)` with the Info · Notes · Cards switcher on all three class pages.
- **Line icons, no emojis in buttons**: `<i class="ic ic-spark|phones|pic|bm|gear">` (CSS masks in plan.css; inside an SVG
  data URL never use "#", it breaks the image). In `h()` code: `h('i',{class:'ic ic-spark'})`.
- **Books** restyled in plan.css (`#libView …`): colour picker and old "Review cards" hidden, theme always purple (build.py patch).

## Voice blank pages + notebook top bar (Dec 8 2026, her choices)
- Why: a written blank page takes ~30 min, too long for a break between classes. Saying it out loud is still retrieval practice.
- **Talk** (`app/voice.js`): in a blank-page notebook, "Talk" records with MediaRecorder (mp4 on Safari, webm elsewhere; Wake Lock;
  20 min max) → `POST /api/tts/stt` (`server/stt.go`) → ElevenLabs Speech to Text (`scribe_v1`, env `ELEVEN_STT_MODEL`), **same
  ElevenLabs key as Listen**, which must have the *Speech to Text* permission. Text lands on its own **"Said out loud"** page
  (page key `v1`, at the top; HTML page, no ink) as editable boxes; "Type instead (or use the keyboard mic)" adds typed text
  (open by default when there's no key). Doc field `said:[{id,at,t,src:'rec'|'typed',sec}]`. A failed upload keeps the recording
  ("Try sending again"). Leaving the notebook stops a recording. Included in Save as PDF (`saidPdf`, Helvetica text pages).
- She can mix talking and handwriting; nothing is sent until she taps **Check with Claude**. `aiBlankInput` (ai.go) adds the
  said text as its own block ("ignore transcription slips… may mix English and French"); it counts as having written something.
- Start points: Coming up "Blank pages to do" (Talk / Write buttons; `aiStartBlank(lec,{voice:1})` → pages `['v1','b1']`),
  ✦ Claude → "Blank page (write or talk)" in a lecture notebook, and the class page in Cards. Talk works on older blank pages too
  (adds `v1`).
- **Top bar** of a lecture notebook: one **✦ Claude** menu (Ask the tutor · Blank page (write or talk) · Cards from this lecture ·
  Picture cards), and "Class ended" is now a bookmark icon next to the page number (filled purple on a bookmarked slide,
  `bpStopSync`). Blank-page notebooks show Talk + Check with Claude (no tutor there).
- **Change a blank page's slides after making it** (Dec 8, her ask): top-bar chip "Slides 5–12 ▾" (`bpChip`) → Show these slides
  (opens/jumps the side pane) or Change slides (`bpChange` → `bpPickPart(...,cur)` with the current range marked/prefilled →
  `bpSetRange`: saves `bp` + renames the title suffix, moves the side pane, never touches bookmarks). **Check with Claude now
  always confirms first** ("Claude will compare your page with slides 5–12 of …" · Change slides · Check). An old Claude result
  stays; she re-checks when she wants.
- **No whole-page zoom** (Dec 8, her palm pinched the website while writing): viewport `maximum-scale=1,user-scalable=no` +
  document-level `gesturestart/change/end` preventDefault (extras.js; Safari-only events, so the laptop keeps Ctrl+zoom).
  Pinch still zooms the notebook pages (notes.js) and now the **book pages** too (`#scroller` → CSS preview, then `setZoom`).
- **No text selection on the UI** (Dec 14, her palm selected "Stabilize 40%"): end of plan.css sets `user-select:none` +
  `-webkit-touch-callout:none` on html/body; still selectable: inputs/textareas/contenteditable, book text (`.textLayer`,
  `#secBody`), flashcard text (`.fccard`), tutor answers + explanations (`.xplBody`). New copyable text needs `user-select:text`.
- **Stickers**: only Exam in the picker (`STK_ORDER=["exam"]`); old stickers still draw. **Neon pen** icon has a glow + rays at the tip.
- Tested: Go test with a fake STT; Chromium with a fake mic + fake ElevenLabs (record → text → saved doc, typed entry, bookmark,
  menu, `-ai-preview` shows the said text). Not yet tried with the real ElevenLabs STT or on her iPhone/iPad mic.

## Exam scope per class (Dec 8 2026, her ask)
- `scope/<CODE>.md` = what that class's exams cover (syllabus topics per lecture + exam dates + "What he said in class").
  Server `classScope`/`addScope` (ai.go) adds it to Claude's material for cards, mock exams, blank-page checks, and the tutor.
  Line 1 `mode: focus` = priority order (Exam stickers + her marks → syllabus topics → other slides, fewer cards) and
  slides she **crossed out/scribbled over** are left out; unmarked slides still count (her choice Dec 8: "not too strict").
  No mode line = a guide (slides stay the main source). deploy.sh copies to `/opt/chairside/vendor/scope/`; auto-update watches `scope/`.
- **HS120 is focus mode**: the prof uses the same slides for other programs and says "only this point" in class. When she
  tells you what he said is (or isn't) on the exam, add it under "What he said in class" in `scope/HS120.md`.
  The other 10 classes have guide-mode files (from COURSES in semester.template.html, Dec 8). When a class's
  exam dates/coverage change, update its scope file too.
- Her **Exam sticker** on a slide now reaches Claude (red box in the slide picture + a text line), so she can mark
  "he said this is on the exam" in class.

## Study sessions are saved in the repo (Dec 18 2026, her ask)
- She wants study sessions (voice calls + chats) kept on GitHub, not only in the chat: `notes/study-sessions/<date>-<class>-<test>.md`
  = where she stood (hub data), what she missed (mocks + oral quiz) with the right answers, explanations that worked, how she
  likes to study, and the result once she has it. Write one at the end of every study session. Read the class's earlier ones before
  quizzing her: they show her repeat mistakes.
- Quizzing her: English for course material, her own cards/slides (not general knowledge), slow down and explain when she's unsure.

## Real past tests = style guide for mocks and cards
- `course-docs/past-tests/`: her real test questions (copied from photos after she wrote them), no answer keys.
  First one: DH110 Test 1 (Dec 7 2026). **Before writing mock exams or flashcards for a class, read that class's file
  there** and match the prof's style (question types, lookalike distractors, wording). Add new tests there as she sends them.


## Courses (codes used everywhere)
DH150 Theory I · DH160 Clinic I (pass/fail, on campus) · DH133 Dental Anatomy · HS132 Histology & Embryology ·
HS131 Anatomy & Physiology · HS120 Microbiology · HS121 Infection Control · SR134 Statistics & Research ·
GE120 Psychology · DH110 Professionalism · EN101 College English & Computers. Passing grade is 70% in every theory course.

## Canvas sync (built Nov 29 2026)
- `server/canvas.go`: every 30 min (and "Sync now" in Classes, and in Notes → `POST /api/canvas/sync?wait=1`, which also waits for lecture files and returns `newFiles`) reads her Canvas, **GET only**,
  and saves it to doc `data/users/local/canvas` (courses, items, announcements, scores, changes, firstSeen).
- Token: `/etc/chairside/canvas.env` (root:chairside, 640), loaded by systemd `EnvironmentFile`. Never print/log/commit it.
  Expires Apr 30 2027. To rotate: new token in Canvas, rerun the `read -rsp` command in `notes/plan-canvas-sync.md`, restart.
  Check without saving anything: `sudo -u chairside sh -c 'set -a; . /etc/chairside/canvas.env; /opt/chairside/chairside -canvas-dry-run'`.
- Courses map by the code in the Canvas name ("[DH 150]" → DH150). DH100 (entrance exam) is ignored.
- App (`plan.js`, "Canvas" block): Canvas items are matched to COURSES grading items by words (quiz≈test, numbers must agree,
  one to one). Matched → Canvas date replaces the planner's default (pill "Moved · was …"); her own date (`plan.dates`) wins
  (pill "Canvas says …"). Unmatched dated items appear as "From Canvas"; undated ones only on the class page.
  Submitted/graded on Canvas = shown done. Canvas mark fills the grade table in grey; her typed mark wins.
  Coming up has a "Today" card (due today/tomorrow, new marks, moved dates, new announcements). `#news` = all announcements.
  Seen/dismissed state lives in `plan.cv` {seen, news, dis}.
- Mapping dropdown from the plan was skipped: Canvas names carry exact codes.
- Previous server binary kept as `/opt/chairside/chairside.prev`.

## Notes / notebooks (built Nov 29 2026, step 1 of 3; plan + her questionnaire answers: notes/plan-notebooks.md)
- Server `server/lectures.go`: after each Canvas sync, lists module File items (+ Files tab where allowed), downloads PDFs
  into blobs as `cv<fileId>u<unixUpdated>`, lists PowerPoint/Word as status "convert" (step 2). Doc `data/users/local/lectures`.
- Ink store: `/var/lib/chairside/ink/<notebookId>.jsonl` (append-only ops a/d/x, compacted on read), API `/api/ink?nb=`,
  `/api/ink/list`; daily copy to `backups/ink-YYYY-MM-DD/` (30 kept). NOT in db.json. Books' new Pencil ink: notebook `bk<bookId>`, page `p<n>`.
  Older book Pencil marks (marks docs type "ink") are still drawn and erasable through the engine (legacyStrokes).
- Notebook docs `data/users/local/nb/<id>` (lecture id `cv<fileId>`): title, code, blob, pages (null = PDF pages), blank{}, sizes, lastKey.
  `nbseen` doc = "New" badge state. Engine keeps unsent ink in IndexedDB "chairside-ink" (outbox), lecture files in Cache "cs-files".
- Server has a 2 GB swap file (/swapfile) since Nov 29 (headless browser tests + future PowerPoint conversion).
- Testing: Playwright + Chromium in the scratchpad against a test server (`-data <copy> -http 127.0.0.1:8099`) with a fake session.
- Step 2 (Nov 29): PowerPoint/Word → PDF with LibreOffice headless (`lecConvert`, HOME/TMPDIR under /var/lib/chairside/convert,
  one at a time, 4 min cap; a failed version is not retried: `convFailed`). Pens: + glitter (seeded sparkles), washi tape
  (straight strip, 6 patterns, t:"washi", c = pattern), stickers (t:"stk", c = key, d = 4 corners; SVGs in STICKERS), hold
  the Pencil still ~0.65 s → line / oval / rectangle (recognizeShape). Paper styles for new pages: lined, grid, dots, plain.
- Offline start: `/sw.js` (server/offline.go): app page network-first with an offline copy, /vendor cached, lecture files
  from Cache "cs-files". Notes lists cached in localStorage `cs-notes-cache`.
- Auto-update: page gets `__LOCAL__.build` (app.html mtime); on return to the app it asks `/api/appver` and reloads
  (or offers Refresh while a book/notebook/sheet is open). Before this, the iPad home-screen app kept old versions.
- Step 3 (Nov 29): Save as PDF (pdf-lib; slides copied in one go + ink as PNG overlay per page; iPad share sheet),
  slide search (server: pdftotext → blob `<pdf blob>x`, `/api/lectures/search?q=&code=&id=`; Notes home + class folder
  search box; "Find in this lecture" in the notebook), page grid ("All pages", tiles drawn one at a time).
- Notes home = class folders; each folder (#notes-CODE) has "My notebooks" (own blank notebooks/PDFs + New notebook tile)
  above "Lectures from Canvas" by week, with first-page previews (pdftoppm → blob `<pdf blob>t`).
- Server is 1 GB RAM + 2 GB swap: headless-browser tests can get reaped; run small tests one at a time.
- Side by side (Nov 29): notebook screen holds panes NBV (main, in the address) and NB2 ("Side by side" → picker sheet).
  Pane functions take V; toolbar/zoom/find/pages/PDF act on ACT() = last touched pane (purple bar). Left/right when the
  iPad is sideways, stacked when upright; divider drag saves the split in localStorage `cs-split`.

## Flashcards (merged into main Dec 2; plan + her decisions: notes/plan-flashcards.md)
- `app/fsrs.js` FSRS-5 scheduler (tests: `node --test tests/*.test.js`), `app/cards.js` = `FC` data layer (both inlined
  in script 1 after chapfix.js). UI in English; Cards tab will replace Week; 20 new cards/day; no Anki import/export.
- Server `server/cards.go`: store in `/var/lib/chairside/cards/` (`items.jsonl` journal of notes/cards, newest "u" wins,
  compacted; `reviews.jsonl` append-only answers), `/api/fc/sync|put|review|reviews|snapshot`, daily copy
  `backups/cards-YYYY-MM-DD/` (30 kept). `/api/ver` returns `fc` so devices pull card changes. Go tests: `cd server && go test ./...`.
- UI `app/cards-ui.js` + `app/cards.css` (inlined into the planner script after notes.js): Cards tab `#cards` (replaced
  Week in the bottom bar; `#week` still works and is the "Week" view of the Coming up calendar), review screen `#fcRev`
  (Space = show, 1–4 = grade, Z = undo, Esc = close), "Flashcards" card on Coming up (per class), library due box and
  old "Review" buttons now open the new review. New cards/day = `S.settings.fcNew` (default 20).
- Mock exams (Dec 1, for DH150 Quiz 1): `app/mock-data.js` (MOCKS: questions with the right option FIRST; the screen
  shuffles) + `app/mock.js` (Cards tab "Mock exams" section, screen `#mkx`: answer → right/wrong + why, results, retry missed).
  In-progress run per device in localStorage `cs-mock-v1`; finished scores in doc `data/users/local/mock` {hist}.
  New exam = add an entry to MOCKS. Not part of the FSRS deck.
  HS121 Quiz 1 mocks A–C (Dec 10, `hs121q1a|b|c`, 94 questions): Lessons 1a–1b only, from the prof's Canvas files (IPAC Policies
  and Procedures 2026 slides, Hazardous Waste Management, Clinic Guidelines, CDHO IPAC pg 4–26, WHMIS sheet). Oxford rules
  win where they differ from the CDHO (e.g. prescription glasses OK with side shields), questions say which source.
  HS121 quiz is all multiple choice: 4 options, no true/false.
  Mock D (`hs121q1d`, 36 q) = lookalike choices (her ask: on real tests the answer doesn't stand out): same length and
  shape, close numbers, lists that differ by one item. Write all future mocks that way.
  GE120 Test mocks A–C (Dec 13, `ge120t1a|b|c`, 25/25/26 q): all of Lecture 1 from the full 68-slide deck + the prof's
  typed class notes in the Nov 30 file; same lookalike style, many client scenarios ("which technique/barrier is this?").
  DH133 Test 1 mocks A–D (Dec 15, `dh133t1a|b|c|d`, 28 q each like the real test: MCQ + 2 T/F): from the prof's "Test 1 Review"
  (Canvas module "Reminder Test 1 Dec 15") + Lec 1/Lec 2 slides + numbering review answers; numbering answers checked by script;
  SR134 Test 1 mocks A–C (Dec 16, `sr134t1a|b|c`, 25 q each like the real test): from his Zoom review; A starts with his real question.
  **"Pick all that apply"** (his tests have 2–4 per test, 5 options): question field `m:N` = the first N options are right; tap to tick →
  Check; right only if exactly those (mock.js `mkM/mkCheck`, ticks in `MK.sel`, checked picks in `MK.pick`).
  D = lookalike choices. Mock questions can show a picture: `img:'/vendor/packs/img/<file>'` (mock.js `.mkimg`), used for
  "identify from a picture" with the numbered slide pictures from the dh133 pack.
- Coming up calendar: 3 weeks / Month / Week (`cs-calmode` in localStorage), ‹ › to move, "Back to today".
- Old per-book cards (`.../cards/<bookId>/<cardId>`) are copied by `FC.migrate({dry})` (snapshot of db.json first,
  ids `L<bookId>_<cardId>`, class from the readings when one class uses the book, "suggested" → inbox). Old docs stay.

## Tutor ("✦ Ask", built Dec 2 2026): chat with Claude about a class or a lecture
- Her choices: **Sonnet 5.5** (`claude-sonnet-5-5`, $2/$10 per M, cache reads $0.10, writes $2.50), **hard cap $5 per calendar
  month for the tutor only** (`tutorCap` in `server/tutor.go`; usage lines `kind:"tutor"` in ai/usage.jsonl; other Claude
  features don't count toward it; one answer can go a few cents over). It uses her API key: her Claude subscription
  can't power the app (she asked; tools that reuse subscription logins break Anthropic's terms and risk the shared account).
- Server `server/tutor.go`: `POST /api/tutor/ask {id?,code,cname,lec?,q}` streams NDJSON ({id} → {d} pieces → {done,usd,month}
  or {error}); finishes and saves even if the app leaves. `GET /api/tutor/status` {key,month,cap,model}. One answer at a time
  per chat. Context = `addLecture(lec, 14 pictures)` (slides + pages she wrote on) cached with a breakpoint, plus the chat so far
  (last 16 messages, top-level auto cache). Effort low, max 8000 tokens, server-side refusal fallback. Errors via `aiErr` (ai.go).
- Docs `data/users/local/tutor/<id>` {code,cname,lec,lecTitle,title,msgs:[{r:u|a,t,at,usd}],usd,err,createdAt,updatedAt}.
- App `app/tutor.js` + `tutor.css`: right-side panel `#tutor` (History / New / ✕, month spend, example questions, answers in
  `mdLite`). Entry points: "✦ Ask" in lecture notebooks (`tutorNbButton`, blank pages use their lecture), "✦ Ask the tutor" in a
  class folder, "Tutor chats" row in the folder (`tutorClassBlock`).
- Tested here with a fake Anthropic server (ANTHROPIC_BASE_URL): streaming, follow-up history, caching breakpoints, cap,
  panel in folder + notebook (Chromium). Not yet tried with the real API or on her iPad.

## Explanations ("Explain" in Notes, built Dec 2 2026)
- Why: she finds some lectures (HS120 Micro) assume biology she did 3 years ago. Claude writes a plain-language
  "from zero" explanation per lecture. **Optional, on request only** (no automatic pre-class step), keep the app light,
  and **no API key**: explanations are written in Claude chats (her subscription), never generated by the server.
- Files: `explain/<CODE>-lecture-<n>-<slug>.md` + `explain/index.json` entries `{code,title,file,match}`
  (`match` = case-insensitive regex tested on the Canvas lecture name; keep it from matching other lecture numbers).
  `deploy.sh` copies them to `/opt/chairside/vendor/explain/`; the app fetches `/vendor/explain/...?b=<build>`
  (the `?b=` is needed: /vendor is cache-first in the service worker).
- App (`notes.js`): "? Explain" chip on matching lecture cards, an "Explanations" row at the top of the class folder
  (shown only if the class has some; works even if `match` misses), reader in the sheet (`mdLite`: headings, lists,
  one indent level, **bold**, *italic*, > box). Index cached in localStorage `cs-xpl`.
- Writing one: read the lecture's slide text first (on the server: `pdftotext` of the lecture blob, or the `<blob>x`
  search text), plus the syllabus line in `course-docs/`. Order: what the lecture is about → "the biology he assumes you
  remember" → each topic in plain words with dental/clinic examples → "Easy-to-mix pairs" → "Blank page" questions.
  Then her usual workflow: blank page → Claude compares with the slides → flashcards on the gaps.
- Done: HS120 Lecture 1 Basic Bacteriology (Days 1-2), written from the syllabus + Samaranayake ch. 2-3, not yet
  checked against the instructor's slides (do that when the slides are readable).

## Planned work
- Smoother Pencil writing (option B): `notes/plan-smooth-ink.md` (speed meter, no scroll/loading while writing,
  memory diet, new pen-like ink). Steps 1–4 live Nov 30 (details + her meter results in notes/history.md);
  her runs: docs `data/users/local/inkstats/*`. ~7% slow frames looks like the Safari/iPad 7 floor. Left: step 5 (optional).
- Maybe later: Google Calendar feed (.ics) from the server; see "Later" in `notes/plan-canvas-sync.md`.

## Open questions / still missing (ask her or update when known)
- Test start times for Stats, Micro, Infection Control (set to class times for now).
- Due dates: Stats Research Paper Critique, Micro pathogenic bacteria assignment, Histology & A&P assignments/tests, English items.
- Clinic I skill-evaluation dates. Where each exam is held.
- DH150 syllabus edited Dec 7 (`course-docs/DH150-theory1-syllabus-edited-2026-12-07.txt`): Dec 3 class cancelled (L7 → Dec 8;
  sessions.json `x:1` + `n` = cancelled, drawn struck through), Dec 10 = class (L8, L9, midterm review), **midterm Fri Jan 8 1–3 pm**
  (after L12 9–12). Syllabus still says midterm = L1–L9: confirm. "Assignment #2" next to L13 but marks list one assignment: ask.
  Hub + Google Calendar updated.
- Updated Sem I schedule (Nov 30) beats older sources, but confirm with profs:
  DH133 final = Tue Mar 16 2:30–4:30 (prof's Important Dates said Mon Mar 8). Hub + Google Calendar both follow the schedule.
