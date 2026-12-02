// Canvas sync: reads her Canvas (read-only, GET requests only) every 30 minutes and stores a summary
// in the document data/users/local/canvas. The token comes from /etc/chairside/canvas.env and is never
// logged, stored in db.json, or sent to the browser.
package main

import (
	"encoding/json"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const canvasDoc = "data/users/local/canvas"

var (
	canvasBase, canvasToken string
	canvasRun               sync.Mutex // one sync at a time
	canvasClient            = &http.Client{Timeout: 20 * time.Second}
	linkNext                = regexp.MustCompile(`<([^>]+)>;\s*rel="next"`)
	tagRe                   = regexp.MustCompile(`(?s)<[^>]*>`)
	spaceRe                 = regexp.MustCompile(`\s+`)
)

func canvasInit() bool {
	canvasBase = strings.TrimRight(strings.TrimSpace(os.Getenv("CANVAS_BASE")), "/")
	canvasToken = strings.TrimSpace(os.Getenv("CANVAS_TOKEN"))
	if canvasBase == "" {
		canvasBase = "https://oxfordedu.instructure.com"
	}
	return canvasToken != ""
}

func canvasStart() {
	if !canvasInit() {
		log.Println("Canvas: no token, sync off")
		return
	}
	go func() {
		for {
			if _, err := canvasSync(); err != nil {
				log.Println("Canvas sync failed:", err)
			}
			time.Sleep(30 * time.Minute)
		}
	}()
}

// handleCanvasSync: POST /api/canvas/sync (behind login) runs a sync now.
func handleCanvasSync(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	if canvasToken == "" {
		writeJSON(w, map[string]any{"ok": false, "error": "not connected"})
		return
	}
	before := lecCount()
	res, err := canvasSync()
	if err != nil {
		writeJSON(w, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	// ?wait=1 (Notes "Sync now"): also wait for the lecture files to be listed and downloaded, then say how many are new
	if r.URL.Query().Get("wait") == "1" {
		lecRun.Lock()
		lerr := lecturesSync()
		lecRun.Unlock()
		out := map[string]any{"ok": true, "syncedAt": res["syncedAt"], "newFiles": lecCount() - before}
		if lerr != nil {
			out["lecError"] = lerr.Error()
		}
		writeJSON(w, out)
		return
	}
	writeJSON(w, map[string]any{"ok": true, "syncedAt": res["syncedAt"]})
}

// canvasGet fetches every page of a GET endpoint and appends the JSON arrays (or returns one object).
func canvasGet(path string, out any) error {
	next := canvasBase + path
	var all []json.RawMessage
	isArray := true
	for page := 0; next != "" && page < 30; page++ {
		req, _ := http.NewRequest(http.MethodGet, next, nil)
		req.Header.Set("Authorization", "Bearer "+canvasToken)
		req.Header.Set("Accept", "application/json")
		resp, err := canvasClient.Do(req)
		if err != nil {
			return fmt.Errorf("network error") // don't echo the URL/err, keep logs clean
		}
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 20<<20))
		resp.Body.Close()
		if resp.StatusCode == 401 {
			return fmt.Errorf("Canvas refused the token (expired or deleted?)")
		}
		if resp.StatusCode != 200 {
			return fmt.Errorf("Canvas answered %d for %s", resp.StatusCode, strings.SplitN(path, "?", 2)[0])
		}
		if rem, err := strconv.ParseFloat(resp.Header.Get("X-Rate-Limit-Remaining"), 64); err == nil && rem < 100 {
			time.Sleep(2 * time.Second)
		}
		var arr []json.RawMessage
		if err := json.Unmarshal(body, &arr); err != nil {
			isArray = false
			return json.Unmarshal(body, out)
		}
		all = append(all, arr...)
		next = ""
		if m := linkNext.FindStringSubmatch(resp.Header.Get("Link")); m != nil && strings.HasPrefix(m[1], canvasBase+"/") {
			next = m[1]
		}
	}
	if !isArray {
		return nil
	}
	b, _ := json.Marshal(all)
	return json.Unmarshal(b, out)
}

type cvCourse struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	CourseCode string `json:"course_code"`
	Term       *struct {
		Name string `json:"name"`
	} `json:"term"`
	Enrollments []struct {
		Type         string   `json:"type"`
		CurrentScore *float64 `json:"computed_current_score"`
		FinalScore   *float64 `json:"computed_final_score"`
	} `json:"enrollments"`
}
type cvSubmission struct {
	WorkflowState string   `json:"workflow_state"`
	SubmittedAt   *string  `json:"submitted_at"`
	Score         *float64 `json:"score"`
	Grade         *string  `json:"grade"`
	Late          bool     `json:"late"`
	Missing       bool     `json:"missing"`
	Excused       *bool    `json:"excused"`
	GradedAt      *string  `json:"graded_at"`
}
type cvAssignment struct {
	ID              int64         `json:"id"`
	Name            string        `json:"name"`
	DueAt           *string       `json:"due_at"`
	UnlockAt        *string       `json:"unlock_at"`
	LockAt          *string       `json:"lock_at"`
	Points          *float64      `json:"points_possible"`
	SubmissionTypes []string      `json:"submission_types"`
	HTMLURL         string        `json:"html_url"`
	IsQuiz          bool          `json:"is_quiz_assignment"`
	QuizID          int64         `json:"quiz_id"`
	GroupID         int64         `json:"assignment_group_id"`
	Published       *bool         `json:"published"`
	Submission      *cvSubmission `json:"submission"`
}
type cvQuiz struct {
	ID           int64    `json:"id"`
	Title        string   `json:"title"`
	DueAt        *string  `json:"due_at"`
	UnlockAt     *string  `json:"unlock_at"`
	LockAt       *string  `json:"lock_at"`
	TimeLimit    *float64 `json:"time_limit"`
	Lockdown     bool     `json:"require_lockdown_browser"`
	LockdownRes  bool     `json:"require_lockdown_browser_for_results"`
	AssignmentID int64    `json:"assignment_id"`
	HTMLURL      string   `json:"html_url"`
	Points       *float64 `json:"points_possible"`
}
type cvGroup struct {
	ID     int64   `json:"id"`
	Name   string  `json:"name"`
	Weight float64 `json:"group_weight"`
}
type cvAnnouncement struct {
	ID        int64   `json:"id"`
	Title     string  `json:"title"`
	Message   string  `json:"message"`
	PostedAt  *string `json:"posted_at"`
	CreatedAt *string `json:"created_at"`
	HTMLURL   string  `json:"html_url"`
	Context   string  `json:"context_code"`
	Author    *struct {
		Name string `json:"display_name"`
	} `json:"author"`
}

var (
	testRe = regexp.MustCompile(`(?i)\b(quiz|test|exam|midterm|final)\b`)
	lockRe = regexp.MustCompile(`(?i)lock\s?down`)
	codeRe = regexp.MustCompile(`(?i)[\[(]\s*([A-Z]{2})\s?(\d{3})\s*[\])]`)
)

// guessCode turns "Dental Hygiene Theory I [DH 150]_SCAR" into "DH150"; only her 11 semester courses count.
func guessCode(name, code string) string {
	known := " DH150 DH160 DH133 HS132 HS131 HS120 HS121 SR134 GE120 DH110 EN101 "
	for _, s := range []string{name, code} {
		if m := codeRe.FindStringSubmatch(s); m != nil {
			c := strings.ToUpper(m[1]) + m[2]
			if strings.Contains(known, " "+c+" ") {
				return c
			}
		}
	}
	return ""
}

func sv(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}
func plainText(h string) string {
	h = strings.NewReplacer("<br>", "\n", "<br/>", "\n", "<br />", "\n", "</p>", "\n", "</li>", "\n", "</div>", "\n").Replace(h)
	t := html.UnescapeString(tagRe.ReplaceAllString(h, " "))
	var lines []string
	for _, l := range strings.Split(t, "\n") {
		if l = strings.TrimSpace(spaceRe.ReplaceAllString(l, " ")); l != "" {
			lines = append(lines, l)
		}
	}
	t = strings.Join(lines, "\n")
	if r := []rune(t); len(r) > 4000 {
		t = string(r[:4000]) + "…"
	}
	return t
}

// canvasSync reads Canvas and stores the result. Returns the stored document.
func canvasSync() (map[string]any, error) {
	canvasRun.Lock()
	defer canvasRun.Unlock()
	now := time.Now().UTC()
	doc, err := canvasFetch(now)

	mu.Lock()
	prev := db[canvasDoc]
	mu.Unlock()
	if err != nil {
		// keep the last good data, just mark the failure
		out := map[string]any{}
		for k, v := range prev {
			out[k] = v
		}
		out["ok"] = false
		out["error"] = err.Error()
		out["failedAt"] = now.Format(time.RFC3339)
		mu.Lock()
		db[canvasDoc] = out
		ver++
		persist()
		mu.Unlock()
		return nil, err
	}
	doc["changes"] = canvasChanges(prev, doc, now)
	doc["firstSeen"] = canvasFirstSeen(prev, doc, now)
	mu.Lock()
	db[canvasDoc] = doc
	ver++
	persist()
	mu.Unlock()
	lecturesKick()
	return doc, nil
}

func canvasFetch(now time.Time) (map[string]any, error) {
	var courses []cvCourse
	if err := canvasGet("/api/v1/courses?enrollment_state=active&include[]=term&include[]=total_scores&per_page=100", &courses); err != nil {
		return nil, err
	}
	outCourses := []map[string]any{}
	items := []map[string]any{}
	scores := map[string]any{}
	groups := map[string]any{}
	var ctx []string
	for _, c := range courses {
		if c.Name == "" {
			continue // restricted / not yet open course
		}
		cid := strconv.FormatInt(c.ID, 10)
		term := ""
		if c.Term != nil {
			term = c.Term.Name
		}
		outCourses = append(outCourses, map[string]any{"id": cid, "name": c.Name, "code": c.CourseCode, "term": term, "mapped": guessCode(c.Name, c.CourseCode)})
		ctx = append(ctx, "course_"+cid)
		for _, e := range c.Enrollments {
			if e.Type == "student" && e.CurrentScore != nil {
				scores[cid] = *e.CurrentScore
			}
		}

		var gs []cvGroup
		if err := canvasGet("/api/v1/courses/"+cid+"/assignment_groups?per_page=100", &gs); err == nil {
			gl := []map[string]any{}
			for _, g := range gs {
				gl = append(gl, map[string]any{"id": strconv.FormatInt(g.ID, 10), "name": g.Name, "weight": g.Weight})
			}
			groups[cid] = gl
		}

		quizzes := map[int64]cvQuiz{}
		var qs []cvQuiz
		if err := canvasGet("/api/v1/courses/"+cid+"/quizzes?per_page=100", &qs); err == nil {
			for _, q := range qs {
				quizzes[q.ID] = q
			}
		} // quizzes tab may be hidden in a course: not an error

		var as []cvAssignment
		if err := canvasGet("/api/v1/courses/"+cid+"/assignments?include[]=submission&per_page=100&order_by=due_at", &as); err != nil {
			if strings.Contains(err.Error(), "token") {
				return nil, err
			}
			continue // e.g. assignments hidden in this course
		}
		seenQuiz := map[int64]bool{}
		for _, a := range as {
			if a.Published != nil && !*a.Published {
				continue
			}
			it := map[string]any{"cid": cid, "kind": "assignment", "id": "a" + strconv.FormatInt(a.ID, 10), "name": a.Name,
				"dueAt": sv(a.DueAt), "unlockAt": sv(a.UnlockAt), "lockAt": sv(a.LockAt), "url": a.HTMLURL,
				"group": strconv.FormatInt(a.GroupID, 10), "types": a.SubmissionTypes}
			if a.Points != nil {
				it["points"] = *a.Points
			}
			if testRe.MatchString(a.Name) {
				it["kind"] = "quiz"
			}
			if lockRe.MatchString(a.Name) {
				it["lockdown"] = true
			}
			if a.IsQuiz || a.QuizID != 0 {
				it["kind"] = "quiz"
				if q, ok := quizzes[a.QuizID]; ok {
					seenQuiz[q.ID] = true
					if q.TimeLimit != nil {
						it["timeLimit"] = *q.TimeLimit
					}
					if q.Lockdown {
						it["lockdown"] = true
					}
				}
			}
			if s := a.Submission; s != nil {
				submitted := s.SubmittedAt != nil || s.WorkflowState == "submitted" || s.WorkflowState == "pending_review"
				it["submitted"] = submitted
				it["submittedAt"] = sv(s.SubmittedAt)
				it["state"] = s.WorkflowState
				it["late"] = s.Late
				it["missing"] = s.Missing
				if s.Excused != nil && *s.Excused {
					it["excused"] = true
				}
				if s.Score != nil && s.WorkflowState == "graded" {
					it["score"] = *s.Score
					it["grade"] = sv(s.Grade)
					it["gradedAt"] = sv(s.GradedAt)
				}
			}
			items = append(items, it)
		}
		for _, q := range qs { // quizzes not tied to an assignment (practice / ungraded surveys)
			if seenQuiz[q.ID] || q.AssignmentID != 0 {
				continue
			}
			it := map[string]any{"cid": cid, "kind": "quiz", "id": "q" + strconv.FormatInt(q.ID, 10), "name": q.Title,
				"dueAt": sv(q.DueAt), "unlockAt": sv(q.UnlockAt), "lockAt": sv(q.LockAt), "url": q.HTMLURL, "lockdown": q.Lockdown, "ungraded": true}
			if q.TimeLimit != nil {
				it["timeLimit"] = *q.TimeLimit
			}
			items = append(items, it)
		}
	}

	anns := []map[string]any{}
	names := map[string]bool{}
	for i := 0; i < len(ctx); i += 10 { // a few courses per request
		j := i + 10
		if j > len(ctx) {
			j = len(ctx)
		}
		q := url.Values{}
		for _, c := range ctx[i:j] {
			q.Add("context_codes[]", c)
		}
		q.Set("start_date", now.AddDate(0, 0, -60).Format("2006-01-02"))
		q.Set("end_date", now.AddDate(0, 0, 1).Format("2006-01-02"))
		q.Set("per_page", "50")
		var as []cvAnnouncement
		if err := canvasGet("/api/v1/announcements?"+q.Encode(), &as); err != nil {
			continue
		}
		for _, a := range as {
			if names[strconv.FormatInt(a.ID, 10)] {
				continue
			}
			names[strconv.FormatInt(a.ID, 10)] = true
			if a.PostedAt == nil {
				a.PostedAt = a.CreatedAt
			}
			au := ""
			if a.Author != nil {
				au = a.Author.Name
			}
			anns = append(anns, map[string]any{"cid": strings.TrimPrefix(a.Context, "course_"), "id": strconv.FormatInt(a.ID, 10),
				"title": a.Title, "text": plainText(a.Message), "postedAt": sv(a.PostedAt), "url": a.HTMLURL, "author": au})
		}
	}
	sort.Slice(anns, func(a, b int) bool { return anns[a]["postedAt"].(string) > anns[b]["postedAt"].(string) })
	if len(anns) > 60 {
		anns = anns[:60]
	}

	return map[string]any{"syncedAt": now.Format(time.RFC3339), "ok": true, "base": canvasBase, "courses": outCourses,
		"items": items, "announcements": anns, "scores": scores, "groups": groups}, nil
}

func asList(v any) []any {
	switch t := v.(type) {
	case []any:
		return t
	case []map[string]any:
		out := make([]any, len(t))
		for i := range t {
			out[i] = t[i]
		}
		return out
	}
	return nil
}
func str(m map[string]any, k string) string { s, _ := m[k].(string); return s }

// canvasChanges compares due dates with the previous sync and keeps the last 30 changes.
func canvasChanges(prev, cur map[string]any, now time.Time) []any {
	var keep []any
	if prev != nil {
		keep = asList(prev["changes"])
	}
	if prev != nil && prev["items"] != nil {
		old := map[string]map[string]any{}
		for _, x := range asList(prev["items"]) {
			if m, ok := x.(map[string]any); ok {
				old[str(m, "cid")+"/"+str(m, "id")] = m
			}
		}
		for _, x := range asList(cur["items"]) {
			m := x.(map[string]any)
			o, ok := old[str(m, "cid")+"/"+str(m, "id")]
			if ok && str(o, "dueAt") != str(m, "dueAt") {
				keep = append(keep, map[string]any{"cid": str(m, "cid"), "id": str(m, "id"), "name": str(m, "name"),
					"from": str(o, "dueAt"), "to": str(m, "dueAt"), "at": now.Format(time.RFC3339)})
			}
		}
	}
	if len(keep) > 30 {
		keep = keep[len(keep)-30:]
	}
	if keep == nil {
		keep = []any{}
	}
	return keep
}

// canvasFirstSeen remembers when each item/grade/announcement first appeared, so the app can show "new".
func canvasFirstSeen(prev, cur map[string]any, now time.Time) map[string]any {
	seen := map[string]any{}
	var old map[string]any
	if prev != nil {
		old, _ = prev["firstSeen"].(map[string]any)
	}
	stamp := now.Format(time.RFC3339)
	if old == nil { // first ever sync: everything counts as already seen
		stamp = "initial"
	}
	mark := func(k string) {
		if v, ok := old[k]; ok {
			seen[k] = v
		} else {
			seen[k] = stamp
		}
	}
	for _, x := range asList(cur["items"]) {
		m := x.(map[string]any)
		if _, ok := m["score"]; ok {
			mark("g:" + str(m, "cid") + "/" + str(m, "id"))
		}
	}
	for _, x := range asList(cur["announcements"]) {
		mark("n:" + str(x.(map[string]any), "id"))
	}
	return seen
}

// canvasDryRun syncs once without saving and prints a summary (no token in the output).
func canvasDryRun() {
	if !canvasInit() {
		fmt.Println("No CANVAS_TOKEN set.")
		os.Exit(1)
	}
	d, err := canvasFetch(time.Now().UTC())
	if err != nil {
		fmt.Println("Sync failed:", err)
		os.Exit(1)
	}
	cs := d["courses"].([]map[string]any)
	items := d["items"].([]map[string]any)
	anns := d["announcements"].([]map[string]any)
	fmt.Printf("Courses: %d · items: %d · announcements: %d · course scores: %d\n", len(cs), len(items), len(anns), len(d["scores"].(map[string]any)))
	cname := map[string]string{}
	for _, c := range cs {
		cname[c["id"].(string)] = c["name"].(string)
		n := 0
		for _, it := range items {
			if it["cid"] == c["id"] {
				n++
			}
		}
		fmt.Printf("  %-6s %-6s %-55q items=%d\n", c["id"], c["mapped"], c["name"], n)
	}
	tz, _ := time.LoadLocation("America/Toronto")
	var up []map[string]any
	for _, it := range items {
		if t, err := time.Parse(time.RFC3339, str(it, "dueAt")); err == nil && t.After(time.Now()) {
			up = append(up, it)
		}
	}
	sort.Slice(up, func(a, b int) bool { return str(up[a], "dueAt") < str(up[b], "dueAt") })
	fmt.Println("Next due:")
	for i, it := range up {
		if i >= 8 {
			break
		}
		t, _ := time.Parse(time.RFC3339, str(it, "dueAt"))
		fmt.Printf("  %s  %-10s %s · %s  submitted=%v lockdown=%v\n", t.In(tz).Format("Mon Jan 2 15:04"), it["kind"], cname[str(it, "cid")], it["name"], it["submitted"], it["lockdown"])
	}
	fmt.Println("Undated items:")
	for _, it := range items {
		if str(it, "dueAt") == "" {
			fmt.Printf("  %-10s %s · %s\n", it["kind"], cname[str(it, "cid")], it["name"])
		}
	}
	fmt.Println("Latest announcements:")
	for i, a := range anns {
		if i >= 5 {
			break
		}
		fmt.Printf("  %s  %s · %s\n", str(a, "postedAt"), cname[str(a, "cid")], a["title"])
	}
}

// lecCount: lecture files listed (and not gone) right now.
func lecCount() int {
	mu.Lock()
	defer mu.Unlock()
	fs, _ := db[lecturesDoc]["files"].(map[string]any)
	n := 0
	for _, v := range fs {
		if f, ok := v.(map[string]any); ok && f["gone"] != true {
			n++
		}
	}
	return n
}
