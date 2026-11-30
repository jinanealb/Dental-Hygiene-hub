// Flashcards store (notes, cards, review history), outside db.json like the ink.
//
// Files in /var/lib/chairside/cards/:
//
//	items.jsonl    journal of note/card writes: {"k":"n"|"c","id":…,"v":{…}} or {"k":…,"id":…,"x":1} (deleted);
//	               replayed at start, compacted when it gets long.
//	reviews.jsonl  one line per answer, never rewritten: {"id":…,"c":card,"t":ms,"g":1-4,…}; an undo is a line {"id":…,"x":1}.
//
// Daily copies go to backups/cards-YYYY-MM-DD/ (30 kept).
//
// Every object value carries "u" (last change, ms). A write only replaces what's stored if its "u" is the same or newer,
// so a phone that was offline can't undo a newer answer made on the iPad.
//
// API (behind the login):
//
//	GET  /api/fc/sync?epoch=E&since=R  → {epoch, rev, full, notes:[{id,v}], cards:[{id,v}], gone:[{k,id}]}
//	POST /api/fc/put      {notes:[{id,v}], cards:[{id,v}], del:[{k,id}]}          → {rev, skipped}
//	POST /api/fc/review   {reviews:[{id,c,t,g,…}], cards:[{id,v}]}                 → {rev, added}
//	GET  /api/fc/reviews?since=ms      → {reviews:[…]} (undone answers removed)
//	POST /api/fc/snapshot              → copies db.json to backups/before-flashcards-<time>.json (before migrating)
package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type fcObj struct {
	v   json.RawMessage
	u   int64
	rev int64
	del bool
}

var (
	fcMu      sync.Mutex
	fcLoaded  bool
	fcEpoch   int64
	fcRev     int64
	fcNotes   = map[string]*fcObj{}
	fcCards   = map[string]*fcObj{}
	fcLines   int
	fcReviews = map[string]bool{} // review ids already stored (retries don't duplicate)
	fcVer     atomic.Int64        // last card change (ms); /api/ver returns it as "fc" so other devices pull changes
	fcIDRe    = regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,80}$`)
)

func fcDir() string { return filepath.Join(dataDir, "cards") }

func fcTable(k string) map[string]*fcObj {
	if k == "n" {
		return fcNotes
	}
	if k == "c" {
		return fcCards
	}
	return nil
}

// "u" of a JSON object value (0 if missing).
func fcU(v json.RawMessage) int64 {
	var x struct {
		U float64 `json:"u"`
	}
	json.Unmarshal(v, &x)
	return int64(x.U)
}

// fcLoad replays the journal once. Caller holds fcMu.
func fcLoad() {
	if fcLoaded {
		return
	}
	fcLoaded = true
	fcEpoch = time.Now().UnixMilli()
	os.MkdirAll(fcDir(), 0o700)
	if f, err := os.Open(filepath.Join(fcDir(), "items.jsonl")); err == nil {
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 1<<20), 8<<20)
		for sc.Scan() {
			var l struct {
				K  string          `json:"k"`
				ID string          `json:"id"`
				V  json.RawMessage `json:"v"`
				X  int             `json:"x"`
			}
			if json.Unmarshal(sc.Bytes(), &l) != nil {
				continue
			}
			t := fcTable(l.K)
			if t == nil || l.ID == "" {
				continue
			}
			fcLines++
			fcRev++
			if l.X == 1 {
				t[l.ID] = &fcObj{del: true, rev: fcRev, u: fcU(l.V)}
			} else {
				t[l.ID] = &fcObj{v: l.V, u: fcU(l.V), rev: fcRev}
			}
		}
		f.Close()
	}
	if f, err := os.Open(filepath.Join(fcDir(), "reviews.jsonl")); err == nil {
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 1<<20), 1<<20)
		for sc.Scan() {
			var l struct {
				ID string `json:"id"`
				X  int    `json:"x"`
			}
			if json.Unmarshal(sc.Bytes(), &l) != nil || l.ID == "" {
				continue
			}
			if l.X == 1 {
				delete(fcReviews, l.ID) // undone
			} else {
				fcReviews[l.ID] = true
			}
		}
		f.Close()
	}
}

func fcAppend(name string, lines [][]byte) error {
	if len(lines) == 0 {
		return nil
	}
	f, err := os.OpenFile(filepath.Join(fcDir(), name), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	var buf bytes.Buffer
	for _, l := range lines {
		buf.Write(l)
		buf.WriteByte('\n')
	}
	if _, err := f.Write(buf.Bytes()); err != nil {
		return err
	}
	return f.Sync()
}

// fcCompact rewrites items.jsonl with only the current objects (drops old versions and deletions). Caller holds fcMu.
func fcCompact() {
	live := 0
	for _, t := range []map[string]*fcObj{fcNotes, fcCards} {
		for _, o := range t {
			if !o.del {
				live++
			}
		}
	}
	if fcLines < 2000 || fcLines < 3*live {
		return
	}
	var buf bytes.Buffer
	for _, k := range []string{"n", "c"} {
		t := fcTable(k)
		ids := make([]string, 0, len(t))
		for id, o := range t {
			if !o.del {
				ids = append(ids, id)
			}
		}
		sort.Strings(ids)
		for _, id := range ids {
			b, _ := json.Marshal(map[string]any{"k": k, "id": id, "v": t[id].v})
			buf.Write(b)
			buf.WriteByte('\n')
		}
	}
	p := filepath.Join(fcDir(), "items.jsonl")
	if os.WriteFile(p+".tmp", buf.Bytes(), 0o600) != nil || os.Rename(p+".tmp", p) != nil {
		return
	}
	// a new epoch makes every device do a full sync, since revisions restart
	for _, t := range []map[string]*fcObj{fcNotes, fcCards} {
		for id, o := range t {
			if o.del {
				delete(t, id)
			}
		}
	}
	fcLines, fcRev = live, 0
	for _, k := range []string{"n", "c"} {
		for _, o := range fcTable(k) {
			fcRev++
			o.rev = fcRev
		}
	}
	fcEpoch = time.Now().UnixMilli()
}

type fcItem struct {
	ID string          `json:"id"`
	V  json.RawMessage `json:"v"`
}
type fcDel struct {
	K  string `json:"k"`
	ID string `json:"id"`
}

// fcApply writes notes/cards/deletions (newest "u" wins). Caller holds fcMu. Returns how many were skipped as stale.
func fcApply(notes, cards []fcItem, del []fcDel) (int, error) {
	var lines [][]byte
	skipped := 0
	type ch struct {
		t  map[string]*fcObj
		id string
		o  *fcObj
	}
	var changes []ch
	put := func(k string, it fcItem) {
		t := fcTable(k)
		if !fcIDRe.MatchString(it.ID) || len(it.V) == 0 || it.V[0] != '{' || len(it.V) > 256<<10 {
			skipped++
			return
		}
		u := fcU(it.V)
		if old := t[it.ID]; old != nil && old.u > u {
			skipped++
			return
		}
		b, _ := json.Marshal(map[string]any{"k": k, "id": it.ID, "v": it.V})
		lines = append(lines, b)
		changes = append(changes, ch{t, it.ID, &fcObj{v: it.V, u: u}})
	}
	for _, it := range notes {
		put("n", it)
	}
	for _, it := range cards {
		put("c", it)
	}
	for _, d := range del {
		t := fcTable(d.K)
		if t == nil || !fcIDRe.MatchString(d.ID) {
			skipped++
			continue
		}
		u := time.Now().UnixMilli()
		b, _ := json.Marshal(map[string]any{"k": d.K, "id": d.ID, "x": 1, "v": map[string]any{"u": u}})
		lines = append(lines, b)
		changes = append(changes, ch{t, d.ID, &fcObj{del: true, u: u}})
	}
	if err := fcAppend("items.jsonl", lines); err != nil {
		return skipped, err
	}
	for _, c := range changes {
		fcRev++
		c.o.rev = fcRev
		c.t[c.id] = c.o
	}
	fcLines += len(lines)
	fcCompact()
	if len(lines) > 0 {
		fcVer.Store(time.Now().UnixMilli())
	}
	return skipped, nil
}

func handleFC(w http.ResponseWriter, r *http.Request) {
	fcMu.Lock()
	defer fcMu.Unlock()
	fcLoad()
	switch strings.TrimPrefix(r.URL.Path, "/api/fc/") {
	case "sync":
		epoch, _ := strconv.ParseInt(r.URL.Query().Get("epoch"), 10, 64)
		since, _ := strconv.ParseInt(r.URL.Query().Get("since"), 10, 64)
		full := epoch != fcEpoch
		if full {
			since = 0
		}
		notes, cards, gone := []fcItem{}, []fcItem{}, []fcDel{}
		for _, k := range []string{"n", "c"} {
			for id, o := range fcTable(k) {
				if o.rev <= since {
					continue
				}
				if o.del {
					if !full {
						gone = append(gone, fcDel{k, id})
					}
				} else if k == "n" {
					notes = append(notes, fcItem{id, o.v})
				} else {
					cards = append(cards, fcItem{id, o.v})
				}
			}
		}
		writeJSON(w, map[string]any{"epoch": fcEpoch, "rev": fcRev, "full": full, "notes": notes, "cards": cards, "gone": gone})
	case "put":
		if r.Method != http.MethodPost {
			http.Error(w, "method", 405)
			return
		}
		var body struct {
			Notes []fcItem `json:"notes"`
			Cards []fcItem `json:"cards"`
			Del   []fcDel  `json:"del"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 16<<20)).Decode(&body); err != nil {
			http.Error(w, "bad json", 400)
			return
		}
		skipped, err := fcApply(body.Notes, body.Cards, body.Del)
		if err != nil {
			http.Error(w, "could not save", 500)
			return
		}
		writeJSON(w, map[string]any{"rev": fcRev, "epoch": fcEpoch, "skipped": skipped})
	case "review":
		if r.Method != http.MethodPost {
			http.Error(w, "method", 405)
			return
		}
		var body struct {
			Reviews []json.RawMessage `json:"reviews"`
			Cards   []fcItem          `json:"cards"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(&body); err != nil {
			http.Error(w, "bad json", 400)
			return
		}
		var lines [][]byte
		added := 0
		for _, rv := range body.Reviews {
			var x struct {
				ID string `json:"id"`
				C  string `json:"c"`
				X  int    `json:"x"`
			}
			if json.Unmarshal(rv, &x) != nil || !fcIDRe.MatchString(x.ID) || len(rv) > 4096 {
				continue
			}
			if x.X == 1 { // undo of an earlier answer
				if fcReviews[x.ID] {
					delete(fcReviews, x.ID)
					b, _ := json.Marshal(map[string]any{"id": x.ID, "x": 1})
					lines = append(lines, b)
				}
				continue
			}
			if fcReviews[x.ID] || !fcIDRe.MatchString(x.C) {
				continue
			}
			var compact bytes.Buffer
			if json.Compact(&compact, rv) != nil {
				continue
			}
			fcReviews[x.ID] = true
			lines = append(lines, compact.Bytes())
			added++
		}
		if err := fcAppend("reviews.jsonl", lines); err != nil {
			http.Error(w, "could not save", 500)
			return
		}
		if _, err := fcApply(nil, body.Cards, nil); err != nil {
			http.Error(w, "could not save", 500)
			return
		}
		writeJSON(w, map[string]any{"rev": fcRev, "epoch": fcEpoch, "added": added})
	case "reviews":
		since, _ := strconv.ParseInt(r.URL.Query().Get("since"), 10, 64)
		out := []json.RawMessage{}
		undone := map[string]bool{}
		var all []json.RawMessage
		if f, err := os.Open(filepath.Join(fcDir(), "reviews.jsonl")); err == nil {
			sc := bufio.NewScanner(f)
			sc.Buffer(make([]byte, 1<<20), 1<<20)
			for sc.Scan() {
				var x struct {
					ID string  `json:"id"`
					T  float64 `json:"t"`
					X  int     `json:"x"`
				}
				line := append([]byte(nil), sc.Bytes()...)
				if json.Unmarshal(line, &x) != nil {
					continue
				}
				if x.X == 1 {
					undone[x.ID] = true
					continue
				}
				if int64(x.T) >= since {
					all = append(all, line)
				}
			}
			f.Close()
		}
		for _, l := range all {
			var x struct {
				ID string `json:"id"`
			}
			json.Unmarshal(l, &x)
			if !undone[x.ID] {
				out = append(out, l)
			}
		}
		writeJSON(w, map[string]any{"reviews": out})
	case "snapshot":
		if r.Method != http.MethodPost {
			http.Error(w, "method", 405)
			return
		}
		mu.Lock()
		b, _ := json.Marshal(db)
		mu.Unlock()
		name := "before-flashcards-" + time.Now().Format("2006-01-02-150405") + ".json"
		dir := filepath.Join(dataDir, "backups")
		os.MkdirAll(dir, 0o700)
		if err := os.WriteFile(filepath.Join(dir, name), b, 0o600); err != nil {
			http.Error(w, "could not save", 500)
			return
		}
		writeJSON(w, map[string]any{"ok": true, "file": name})
	default:
		http.NotFound(w, r)
	}
}

// cardsBackup copies the card files into backups/cards-YYYY-MM-DD/ once a day and keeps 30 days.
func cardsBackup() {
	root := filepath.Join(dataDir, "backups")
	dir := filepath.Join(root, "cards-"+time.Now().Format("2006-01-02"))
	fcMu.Lock()
	copied := false
	for _, n := range []string{"items.jsonl", "reviews.jsonl"} {
		if b, err := os.ReadFile(filepath.Join(fcDir(), n)); err == nil {
			os.MkdirAll(dir, 0o700)
			if os.WriteFile(filepath.Join(dir, n), b, 0o600) == nil {
				copied = true
			}
		}
	}
	fcMu.Unlock()
	if !copied {
		return
	}
	all, _ := os.ReadDir(root)
	var names []string
	for _, e := range all {
		if e.IsDir() && strings.HasPrefix(e.Name(), "cards-") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for len(names) > 30 {
		if err := os.RemoveAll(filepath.Join(root, names[0])); err != nil {
			log.Println("cards backup cleanup:", err)
		}
		names = names[1:]
	}
}
