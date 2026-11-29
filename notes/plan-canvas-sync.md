# Plan: Canvas sync (for Claude on the server)

Status: **built Nov 29 2026** (see CLAUDE.md "Canvas sync"). Original plan below. When Jinane says "fais la synchro Canvas" / "do the Canvas sync", build this.
Work in small steps, test each, deploy, commit. Explain progress to her in short plain French (she writes in French or English).

## Goal
Read her Canvas (https://oxfordedu.instructure.com) every 30 minutes and show it in the hub, **read-only**:
1. Due dates for assignments, quizzes and tests, filled into the planner automatically, with **change alerts** ("Micro Test 2 moved from Mar 3 to Mar 5").
2. Her **grades** flowing into each class's grade tracker (current average, and what she needs to finish at 70%).
3. **Submitted / not submitted** status on assignments; red warning when something is due within 24h and not submitted.
4. **Announcements** from all 11 courses in one list, newest first, with unread count.
5. **Quiz details**: availability window, time limit, Respondus LockDown Browser required or not.
6. A **"Today" card** on Coming up: due today/tomorrow, new grades, new announcements, date changes.

Out of scope for now: downloading slides (she imports slides into GoodNotes via the Canvas Student app), Google Calendar
(see "Later" below).

## Hard rules
- **Read-only.** Only `GET` requests to Canvas. Never POST/PUT/DELETE, never submit or change anything.
- **The token is a password.** Store it only in `/etc/chairside/canvas.env`, mode `640`, owner `root:chairside`.
  Never print it, log it, commit it, put it in db.json, or send it to the browser. Never ask her to paste it into the
  Claude chat: have her type it at a terminal prompt that doesn't echo (below).
- Never overwrite her own entries: a date she set by hand (`plan.dates[id]`) and a grade she typed (`plan.grades[id]`)
  **win** over Canvas. Canvas data lives in its own doc and is merged only for display.
- If there's no token, or Canvas fails, the hub must look and work exactly as now (feature quietly hidden, small
  "Canvas: not connected / last sync failed at …" line in Classes).
- Back up `/var/lib/chairside/db.json` before the first run.

## Step 1: token (with her)
She creates it in Canvas: **Account → Settings → + New Access Token**, purpose "Chairside hub", **expiry Apr 30 2027**.
Then she quits Claude (`/exit`) and runs this in the terminal. It asks for the token without showing it:
```
sudo install -d -m 750 -o root -g chairside /etc/chairside && sudo bash -c 'read -rsp "Canvas token: " T; echo; printf "CANVAS_BASE=https://oxfordedu.instructure.com\nCANVAS_TOKEN=%s\n" "$T" > /etc/chairside/canvas.env; chown root:chairside /etc/chairside/canvas.env; chmod 640 /etc/chairside/canvas.env; echo saved'
```
Add `EnvironmentFile=-/etc/chairside/canvas.env` to `[Service]` in `/etc/systemd/system/chairside.service`
(and to `server/setup.sh` so a reinstall keeps it), then `systemctl daemon-reload && systemctl restart chairside`.
Use **bash**, not sh: `sh` (dash) has no `read -s`, so the token isn't saved and she may paste it at the shell prompt
(happened once on 2026-11-29: that token was revoked). Check it's saved without printing it:
`sudo bash -c 'source /etc/chairside/canvas.env; echo "length: ${#CANVAS_TOKEN}"'` (expect ~60–70, not 0).
Verify with a call to `/api/v1/users/self/profile` from the server **without printing the token** (print only her name).

## Step 2: server side (Go, new file `server/canvas.go`)
- Needs Go: `apt-get install -y golang-go` (Ubuntu 24.04 ships 1.22; go.mod says 1.22).
- On start, if `CANVAS_TOKEN` is set: run a sync goroutine now and every 30 min. Also `POST /api/canvas/sync` (behind the
  existing login) to sync on demand. Sequential requests, 20 s timeout each, respect `X-Rate-Limit-Remaining`, follow
  pagination via the `Link: <…>; rel="next"` header, `per_page=100`.
- Endpoints (all GET, `Authorization: Bearer $CANVAS_TOKEN`):
  - `/api/v1/courses?enrollment_state=active&include[]=term&per_page=100`
  - `/api/v1/courses/:id/assignments?include[]=submission&per_page=100` (name, due_at, unlock_at, lock_at,
    points_possible, submission_types, html_url, is_quiz_assignment, quiz_id, submission{workflow_state, submitted_at, score, grade, late, missing})
  - `/api/v1/courses/:id/quizzes?per_page=100` (title, due_at, unlock_at, lock_at, time_limit, require_lockdown_browser…)
  - `/api/v1/courses/:id/assignment_groups?include[]=assignments` (weights, to map to her grading items)
  - `/api/v1/courses/:id/enrollments?user_id=self` (computed current score)
  - `/api/v1/announcements?context_codes[]=course_:id&start_date=<60 days ago>&per_page=50` (title, posted_at, message HTML → plain text, html_url)
- Store the result in **its own document** `data/users/local/canvas` through the same db the app uses (lock `mu`, bump `ver`,
  `persist()`), shape:
  ```
  { syncedAt, ok, error?, courses:[{id,name,code,mapped}], items:[{cid,kind:"assignment"|"quiz",id,name,dueAt,unlockAt,lockAt,
    points,url,submitted,submittedAt,score,grade,missing,late,timeLimit,lockdown}], announcements:[{cid,id,title,text,postedAt,url}],
    scores:{<cid>:currentScore}, changes:[{cid,id,name,from,to,seenAt?}] }
  ```
  Keep `changes` by comparing with the previous `items` (dueAt differs) and keep the last 30 changes.
- Times from Canvas are UTC ISO-8601; the app shows Toronto time (`America/Toronto`).
- Add a `-canvas-dry-run` flag that syncs once and prints a summary (counts, course names, next 5 due items). No token in output.

## Step 3: matching Canvas to the planner
- **Courses:** her Canvas course names may be generic (one showed "DH_NOV 2026_SCARB" with title "Infection Control").
  Guess each course's code (DH150, HS121, …) from name/course_code keywords (theory, clinic, anatomy+dental → DH133,
  histology, physiology → HS131, microbiology, infection, statistics/research, psychology, professionalism, english).
  Save the mapping in `data/users/local/canvasMap` and let her fix wrong guesses in the UI (small dropdown in Classes).
- **Items:** match Canvas assignments/quizzes to grading items in `semester.template.html` (`COURSES[].grading[].label`)
  with simple word overlap on lowercased names (ignore "assignment", numbers, punctuation; "quiz"≈"test").
  Only accept a clear best match. Matched → Canvas due date fills the item's date (unless she set one by hand).
  Unmatched Canvas items → show as extra items tagged **"Canvas"** in Exams (quizzes/tests) or Deadlines (assignments).
- **Grades:** score/points_possible×100 → shown in the grade table next to her own column; if she typed a grade, hers wins.
  Show Canvas's overall current score for the course too.
- **Done:** a submitted/graded Canvas assignment shows as done (don't write into `plan.done`; derive it in the UI).

## Step 4: app side (`app/plan.js`, `app/plan.css`)
- Subscribe once to `data/users/local/canvas` and `.../canvasMap` (same pattern as the planner's `plan` doc), rebuild items when they change.
- Coming up: **"Aujourd'hui / Today" card** at the top: due today/tomorrow (red if not submitted), new grades since last visit,
  new announcements count, date changes (each with a ✕ to dismiss, store dismissals in `plan`).
- Exams / Deadlines: Canvas dates, "Submitted ✓" pill, "Not submitted" in red when due < 24h, "Canvas" tag on extra items,
  link "Open in Canvas" (html_url).
- Classes → class page: "Announcements" section, Canvas score, mapping dropdown. Classes list: small sync status line +
  "Sync now" button.
- Keep her style: square corners, compact, Inter, exams red. Phone-first (iPhone/iPad).

## Step 5: test, ship, remember
- Dry run first, show her the summary, then deploy (`./deploy.sh`; server changes: build + `systemctl restart chairside`).
- Check on her iPad that nothing broke when Canvas is off (temporarily rename the env file, restart).
- Update `CLAUDE.md` (Canvas section: where the token lives, how to rotate it, what's read) and `notes/history.md`. Commit and push.

## Later (ideas)
- **Google Calendar auto-update:** the server could publish a private calendar feed (`/cal/<long-random-secret>.ics`, no login,
  secret in config) with all dates; she subscribes once in Google Calendar ("From URL"). Google refreshes it on its own
  (every few hours). Would replace hand-adding events from claude.ai chats.
- Slides inbox for GoodNotes, if importing from the Canvas Student app ever gets annoying.
