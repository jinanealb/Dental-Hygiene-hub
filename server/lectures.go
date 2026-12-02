// Lectures + notebook ink.
//
// Lectures: after each Canvas sync, list the files in each course's modules (and the Files tab where the course
// allows it), download PDFs into the blob store, and list Office files (PowerPoint/Word) for later conversion.
// Canvas is only read (GET). Result: document data/users/local/lectures (written only when something changed).
//
// Ink: notebook and book Pencil strokes live outside db.json, one append-only file per notebook
// (/var/lib/chairside/ink/<id>.jsonl), so a stroke costs one small append instead of rewriting the whole database.
package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const lecturesDoc = "data/users/local/lectures"

var errNotPDF = fmt.Errorf("not a PDF")

var (
	lecRun     sync.Mutex
	dlClient   = &http.Client{Timeout: 10 * time.Minute}
	inkMu      sync.Mutex
	inkIDRe    = regexp.MustCompile(`^[a-z0-9_-]{2,64}$`)
	pageKeyRe  = regexp.MustCompile(`^[a-z0-9_-]{1,40}$`)
	lecKindExt = map[string]string{".pdf": "pdf", ".pptx": "pptx", ".ppt": "ppt", ".docx": "docx", ".doc": "doc"}
)

type cvFile struct {
	ID          int64  `json:"id"`
	DisplayName string `json:"display_name"`
	Filename    string `json:"filename"`
	ContentType string `json:"content-type"`
	Size        int64  `json:"size"`
	UpdatedAt   string `json:"updated_at"`
	ModifiedAt  string `json:"modified_at"`
	URL         string `json:"url"`
	Locked      bool   `json:"locked_for_user"`
	FolderID    int64  `json:"folder_id"`
}
type cvPage struct {
	URL       string `json:"url"`
	Title     string `json:"title"`
	UpdatedAt string `json:"updated_at"`
	Locked    bool   `json:"locked_for_user"`
	Body      string `json:"body"`
}

var (
	lecPageMu     sync.Mutex
	lecPageCache  = map[string][]string{} // course/page@updated → linked file ids
	lecPageFileRe = regexp.MustCompile(`/courses/\d+/files/(\d+)`)
)

// lecPageFiles returns the ids of the files a Canvas page links to, in page order (asks Canvas only when the page changed).
func lecPageFiles(cid string, pg cvPage) []string {
	key := cid + "/" + pg.URL + "@" + pg.UpdatedAt
	lecPageMu.Lock()
	ids, ok := lecPageCache[key]
	lecPageMu.Unlock()
	if ok {
		return ids
	}
	var full cvPage
	if err := canvasGet("/api/v1/courses/"+cid+"/pages/"+pg.URL, &full); err != nil {
		return nil
	}
	seen := map[string]bool{}
	for _, m := range lecPageFileRe.FindAllStringSubmatch(full.Body, -1) {
		if !seen[m[1]] {
			seen[m[1]] = true
			ids = append(ids, m[1])
		}
	}
	lecPageMu.Lock()
	lecPageCache[key] = ids
	lecPageMu.Unlock()
	return ids
}

type cvModule struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Position int    `json:"position"`
	Items    []struct {
		Type      string `json:"type"`
		Title     string `json:"title"`
		ContentID int64  `json:"content_id"`
		Position  int    `json:"position"`
	} `json:"items"`
}

func lecKind(f cvFile) string {
	ext := strings.ToLower(filepath.Ext(f.DisplayName))
	if k, ok := lecKindExt[ext]; ok {
		return k
	}
	ext = strings.ToLower(filepath.Ext(f.Filename))
	if k, ok := lecKindExt[ext]; ok {
		return k
	}
	ct := strings.ToLower(f.ContentType)
	switch {
	case strings.Contains(ct, "pdf"):
		return "pdf"
	case strings.Contains(ct, "presentationml"):
		return "pptx"
	case strings.Contains(ct, "powerpoint"):
		return "ppt"
	case strings.Contains(ct, "wordprocessingml"):
		return "docx"
	case strings.Contains(ct, "msword"):
		return "doc"
	}
	return ""
}

// lecturesStart runs a lecture sync shortly after start and after every Canvas sync (see canvasSync).
func lecturesKick() {
	if canvasToken == "" {
		return
	}
	go func() {
		if !lecRun.TryLock() {
			return
		}
		defer lecRun.Unlock()
		if err := lecturesSync(); err != nil {
			log.Println("Lecture sync failed:", err)
		}
	}()
}

func lecturesSync() error {
	mu.Lock()
	cv := db[canvasDoc]
	prevDoc := db[lecturesDoc]
	mu.Unlock()
	if cv == nil {
		return nil
	}
	prev := map[string]any{}
	if prevDoc != nil {
		if m, ok := prevDoc["files"].(map[string]any); ok {
			prev = m
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	files := map[string]any{}
	for k, v := range prev { // keep what we had (her notebooks point at it), mark gone later
		files[k] = v
	}
	seen := map[string]bool{}
	for _, x := range asList(cv["courses"]) {
		c, _ := x.(map[string]any)
		code := str(c, "mapped")
		cid := str(c, "id")
		if code == "" || cid == "" {
			continue
		}
		add := func(f cvFile, module string, mpos, pos int) {
			kind := lecKind(f)
			if kind == "" || f.Locked {
				return
			}
			fid := strconv.FormatInt(f.ID, 10)
			if seen[fid] {
				return
			}
			seen[fid] = true
			upd := f.UpdatedAt
			if f.ModifiedAt != "" {
				upd = f.ModifiedAt
			}
			e := map[string]any{"id": fid, "cid": cid, "code": code, "name": f.DisplayName, "module": module, "mpos": mpos, "pos": pos,
				"kind": kind, "size": f.Size, "updatedAt": upd, "gone": false}
			old, _ := prev[fid].(map[string]any)
			if old != nil {
				e["firstSeen"] = old["firstSeen"]
				e["blob"] = old["blob"]
				e["status"] = old["status"]
				e["blobUpdatedAt"] = old["blobUpdatedAt"]
			} else {
				e["firstSeen"] = now
			}
			t, _ := time.Parse(time.RFC3339, upd)
			bid := "cv" + fid + "u" + strconv.FormatInt(t.Unix(), 10)
			if _, err := os.Stat(filepath.Join(blobDir, bid)); err == nil {
				e["blob"], e["status"], e["blobUpdatedAt"] = bid, "ok", upd
				if kind != "pdf" {
					e["conv"] = true
				}
			} else if f.URL == "" || f.Size >= 200<<20 {
				// nothing we can fetch
			} else if kind == "pdf" {
				err := lecDownload(f.URL, bid)
				if err == errNotPDF && !(old != nil && str(old, "convFailed") == upd) {
					// a PowerPoint/Word file saved with a .pdf name: convert it like the others
					if err = lecConvert(f.URL, bid, "pptx"); err != nil {
						e["convFailed"] = upd
					} else {
						e["conv"] = true
					}
				}
				if err != nil {
					log.Println("Lecture download failed:", fid, err)
					if e["blob"] == nil {
						e["status"] = "failed"
					}
				} else {
					e["blob"], e["status"], e["blobUpdatedAt"] = bid, "ok", upd
				}
			} else if old != nil && str(old, "convFailed") == upd {
				// conversion of this version already failed once: don't retry every sync
			} else if _, err := exec.LookPath("soffice"); err != nil {
				e["status"] = "convert"
			} else if err := lecConvert(f.URL, bid, kind); err != nil {
				log.Println("Lecture conversion failed:", fid, err)
				e["convFailed"] = upd
				if e["blob"] == nil {
					e["status"] = "convfailed"
				}
			} else {
				e["blob"], e["status"], e["blobUpdatedAt"], e["conv"] = bid, "ok", upd, true
			}
			if b, ok := e["blob"].(string); ok && b != "" {
				if t := b + "t"; fileExists(filepath.Join(blobDir, t)) || lecThumb(b, t) == nil {
					e["thumb"] = t
				}
				if t := b + "x"; fileExists(filepath.Join(blobDir, t)) || lecText(b, t) == nil {
					e["text"] = t
				}
			}
			files[fid] = e
		}
		var mods []cvModule
		if err := canvasGet("/api/v1/courses/"+cid+"/modules?include[]=items&per_page=100", &mods); err == nil {
			for _, m := range mods {
				for _, it := range m.Items {
					if it.Type != "File" || it.ContentID == 0 {
						continue
					}
					var f cvFile
					if err := canvasGet("/api/v1/courses/"+cid+"/files/"+strconv.FormatInt(it.ContentID, 10), &f); err != nil {
						continue
					}
					if it.Title != "" && lecKind(cvFile{DisplayName: it.Title}) != "" {
						f.DisplayName = it.Title
					}
					add(f, m.Name, m.Position, it.Position)
				}
			}
		} else if strings.Contains(err.Error(), "token") {
			return err
		}
		// Some teachers (Stats, Micro) post each lecture as a Canvas Page with the PDF linked inside it, and keep
		// Modules empty and the Files tab closed. Read those pages too (bodies cached until the page changes).
		var pages []cvPage
		if err := canvasGet("/api/v1/courses/"+cid+"/pages?per_page=100&sort=created_at&order=asc&published=true", &pages); err == nil {
			for pi, pg := range pages {
				if pg.Locked || pg.URL == "" {
					continue
				}
				ids := lecPageFiles(cid, pg)
				for i, id := range ids {
					var f cvFile
					if err := canvasGet("/api/v1/courses/"+cid+"/files/"+id, &f); err != nil {
						continue
					}
					add(f, pg.Title, 5000+pi, i)
				}
			}
		}
		var fl []cvFile
		if err := canvasGet("/api/v1/courses/"+cid+"/files?per_page=100&sort=created_at", &fl); err == nil {
			for i, f := range fl {
				add(f, "Course files", 9999, i)
			}
		}
	}
	for k, v := range files {
		if !seen[k] {
			if m, ok := v.(map[string]any); ok {
				m["gone"] = true
			}
		}
	}
	mu.Lock()
	defer mu.Unlock()
	old, _ := json.Marshal(prev)
	cur, _ := json.Marshal(files)
	if bytes.Equal(old, cur) && db[lecturesDoc] != nil {
		return nil
	}
	db[lecturesDoc] = map[string]any{"syncedAt": now, "files": files}
	ver++
	persist()
	return nil
}

func fileExists(p string) bool { _, err := os.Stat(p); return err == nil }

// lecThumb renders page 1 of a lecture PDF as a small JPEG (for the Notes shelf).
func lecThumb(bid, tid string) error {
	if _, err := exec.LookPath("pdftoppm"); err != nil {
		return err
	}
	work := filepath.Join(dataDir, "convert", tid)
	os.MkdirAll(filepath.Dir(work), 0o700)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	out := work + "-out"
	if err := exec.CommandContext(ctx, "pdftoppm", "-jpeg", "-jpegopt", "quality=80", "-f", "1", "-l", "1", "-scale-to", "420", "-singlefile", filepath.Join(blobDir, bid), out).Run(); err != nil {
		return err
	}
	defer os.Remove(out + ".jpg")
	b, err := os.ReadFile(out + ".jpg")
	if err != nil || len(b) == 0 {
		return fmt.Errorf("no thumbnail")
	}
	if err := os.WriteFile(filepath.Join(blobDir, tid+".part"), b, 0o600); err != nil {
		return err
	}
	os.WriteFile(filepath.Join(blobDir, tid+".type"), []byte("image/jpeg"), 0o600)
	return os.Rename(filepath.Join(blobDir, tid+".part"), filepath.Join(blobDir, tid))
}

// lecText saves the slide text of a lecture, one entry per page (for search).
func lecText(bid, tid string) error {
	if _, err := exec.LookPath("pdftotext"); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "pdftotext", "-enc", "UTF-8", filepath.Join(blobDir, bid), "-").Output()
	if err != nil {
		return err
	}
	pages := strings.Split(string(out), "\f")
	if n := len(pages); n > 1 && strings.TrimSpace(pages[n-1]) == "" {
		pages = pages[:n-1]
	}
	for i, p := range pages {
		pages[i] = strings.TrimSpace(spaceRe.ReplaceAllString(p, " "))
	}
	b, _ := json.Marshal(map[string]any{"pages": pages})
	if err := os.WriteFile(filepath.Join(blobDir, tid+".part"), b, 0o600); err != nil {
		return err
	}
	os.WriteFile(filepath.Join(blobDir, tid+".type"), []byte("application/json"), 0o600)
	return os.Rename(filepath.Join(blobDir, tid+".part"), filepath.Join(blobDir, tid))
}

var (
	textCache   = map[string][]string{} // text blob id -> lower-case pages
	textCacheMu sync.Mutex
)

func lecPages(tid string) ([]string, []string) {
	b, err := os.ReadFile(filepath.Join(blobDir, tid))
	if err != nil {
		return nil, nil
	}
	var j struct {
		Pages []string `json:"pages"`
	}
	json.Unmarshal(b, &j)
	textCacheMu.Lock()
	low, ok := textCache[tid]
	if !ok {
		low = make([]string, len(j.Pages))
		for i, p := range j.Pages {
			low[i] = strings.ToLower(p)
		}
		textCache[tid] = low
	}
	textCacheMu.Unlock()
	return j.Pages, low
}

// handleLectureSearch: GET /api/lectures/search?q=…&code=DH150&id=<fileId> -> matching slides with a snippet.
func handleLectureSearch(w http.ResponseWriter, r *http.Request) {
	q := strings.ToLower(strings.TrimSpace(spaceRe.ReplaceAllString(r.URL.Query().Get("q"), " ")))
	code, only := r.URL.Query().Get("code"), r.URL.Query().Get("id")
	if len([]rune(q)) < 2 {
		writeJSON(w, map[string]any{"results": []any{}})
		return
	}
	mu.Lock()
	var files map[string]any
	if d := db[lecturesDoc]; d != nil {
		files, _ = d["files"].(map[string]any)
	}
	type hit struct {
		f    map[string]any
		page int
		pos  int
	}
	var list []map[string]any
	for _, v := range files {
		if f, ok := v.(map[string]any); ok && f["gone"] != true && str(f, "text") != "" && (code == "" || str(f, "code") == code) && (only == "" || str(f, "id") == only) {
			list = append(list, f)
		}
	}
	mu.Unlock()
	results := []map[string]any{}
	total := 0
	for _, f := range list {
		pages, low := lecPages(str(f, "text"))
		for i, p := range low {
			at := strings.Index(p, q)
			if at < 0 {
				continue
			}
			total++
			if len(results) >= 80 {
				continue
			}
			orig := []rune(pages[i])
			ra := len([]rune(p[:at])) // rune index (lower-casing keeps rune counts for the text we have)
			a, b := ra-60, ra+len([]rune(q))+80
			if a < 0 {
				a = 0
			}
			if b > len(orig) {
				b = len(orig)
			}
			if a > len(orig) {
				a = len(orig)
			}
			results = append(results, map[string]any{"id": str(f, "id"), "code": str(f, "code"), "name": str(f, "name"), "module": str(f, "module"),
				"page": i + 1, "snip": string(orig[a:b]), "pre": a > 0, "post": b < len(orig), "thumb": str(f, "thumb")})
		}
	}
	sort.SliceStable(results, func(a, b int) bool {
		if results[a]["code"] != results[b]["code"] {
			return results[a]["code"].(string) < results[b]["code"].(string)
		}
		if results[a]["name"] != results[b]["name"] {
			return results[a]["name"].(string) < results[b]["name"].(string)
		}
		return results[a]["page"].(int) < results[b]["page"].(int)
	})
	writeJSON(w, map[string]any{"results": results, "total": total})
}

// lecConvert downloads a PowerPoint/Word file and turns it into a PDF with LibreOffice (headless, one at a time).
func lecConvert(u, bid, kind string) error {
	work := filepath.Join(dataDir, "convert")
	job := filepath.Join(work, bid)
	os.RemoveAll(job)
	if err := os.MkdirAll(job, 0o700); err != nil {
		return err
	}
	defer os.RemoveAll(job)
	os.MkdirAll(filepath.Join(work, "home"), 0o700)
	src := filepath.Join(job, "in."+kind)
	if err := lecFetch(u, src); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, "soffice", "--headless", "--norestore", "--nologo", "--nolockcheck", "--convert-to", "pdf", "--outdir", job, src)
	cmd.Env = append(os.Environ(), "HOME="+filepath.Join(work, "home"), "TMPDIR="+job)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("LibreOffice: %v %s", err, strings.TrimSpace(string(out)))
	}
	pdf := filepath.Join(job, "in.pdf")
	head := make([]byte, 5)
	if hf, err := os.Open(pdf); err == nil {
		hf.Read(head)
		hf.Close()
	}
	if string(head) != "%PDF-" {
		return fmt.Errorf("no PDF came out")
	}
	b, err := os.ReadFile(pdf)
	if err != nil {
		return err
	}
	tmp := filepath.Join(blobDir, bid+".part")
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	os.WriteFile(filepath.Join(blobDir, bid+".type"), []byte("application/pdf"), 0o600)
	return os.Rename(tmp, filepath.Join(blobDir, bid))
}

// lecFetch saves a Canvas file to dst.
func lecFetch(u, dst string) error {
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	if strings.HasPrefix(u, canvasBase+"/") {
		req.Header.Set("Authorization", "Bearer "+canvasToken)
	}
	resp, err := dlClient.Do(req)
	if err != nil {
		return fmt.Errorf("network error")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	f, err := os.Create(dst)
	if err != nil {
		return err
	}
	n, err := io.Copy(f, io.LimitReader(resp.Body, 200<<20))
	f.Close()
	if err != nil || n == 0 {
		return fmt.Errorf("download cut off")
	}
	return nil
}

func lecDownload(u, bid string) error {
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	if strings.HasPrefix(u, canvasBase+"/") {
		req.Header.Set("Authorization", "Bearer "+canvasToken)
	}
	resp, err := dlClient.Do(req) // Go drops the Authorization header if Canvas redirects to its file host
	if err != nil {
		return fmt.Errorf("network error")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	tmp := filepath.Join(blobDir, bid+".part")
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	n, err := io.Copy(f, io.LimitReader(resp.Body, 200<<20))
	f.Close()
	if err != nil || n == 0 {
		os.Remove(tmp)
		return fmt.Errorf("download cut off")
	}
	head := make([]byte, 5)
	if hf, err := os.Open(tmp); err == nil {
		hf.Read(head)
		hf.Close()
	}
	if string(head) != "%PDF-" {
		os.Remove(tmp)
		return errNotPDF
	}
	os.WriteFile(filepath.Join(blobDir, bid+".type"), []byte("application/pdf"), 0o600)
	return os.Rename(tmp, filepath.Join(blobDir, bid))
}

/* ---------- ink ---------- */

func inkDir() string { return filepath.Join(dataDir, "ink") }

// inkRead returns page -> stroke id -> stroke, plus the number of lines in the file.
func inkRead(id string) (map[string]map[string]json.RawMessage, []string, int) {
	pages := map[string]map[string]json.RawMessage{}
	order := map[string][]string{}
	f, err := os.Open(filepath.Join(inkDir(), id+".jsonl"))
	if err != nil {
		return pages, nil, 0
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 16<<20)
	lines := 0
	for sc.Scan() {
		lines++
		var op struct {
			O  string          `json:"o"`
			P  string          `json:"p"`
			ID string          `json:"id"`
			S  json.RawMessage `json:"s"`
		}
		if json.Unmarshal(sc.Bytes(), &op) != nil {
			continue // a half-written last line after a crash: skip it
		}
		pg := pages[op.P]
		if pg == nil {
			pg = map[string]json.RawMessage{}
			pages[op.P] = pg
		}
		switch op.O {
		case "a":
			if _, ok := pg[op.ID]; !ok {
				order[op.P] = append(order[op.P], op.ID)
			}
			pg[op.ID] = op.S
		case "d":
			delete(pg, op.ID)
		case "x": // clear page
			pages[op.P] = map[string]json.RawMessage{}
			order[op.P] = nil
		}
	}
	keys := []string{}
	for p, ids := range order {
		for _, id := range ids {
			if _, ok := pages[p][id]; ok {
				keys = append(keys, p+"\x00"+id)
			}
		}
	}
	return pages, keys, lines
}

func handleInk(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("nb")
	if !inkIDRe.MatchString(id) {
		http.Error(w, "bad notebook id", 400)
		return
	}
	os.MkdirAll(inkDir(), 0o700)
	path := filepath.Join(inkDir(), id+".jsonl")
	switch r.Method {
	case http.MethodGet:
		inkMu.Lock()
		pages, keys, lines := inkRead(id)
		if lines > 400 && lines > 2*len(keys) { // compact: rewrite with only live strokes, in drawing order
			var buf bytes.Buffer
			for _, k := range keys {
				pi := strings.SplitN(k, "\x00", 2)
				b, _ := json.Marshal(map[string]any{"o": "a", "p": pi[0], "id": pi[1], "s": pages[pi[0]][pi[1]]})
				buf.Write(b)
				buf.WriteByte('\n')
			}
			tmp := path + ".tmp"
			if os.WriteFile(tmp, buf.Bytes(), 0o600) == nil {
				os.Rename(tmp, path)
			}
		}
		inkMu.Unlock()
		out := map[string][]json.RawMessage{}
		for _, k := range keys {
			pi := strings.SplitN(k, "\x00", 2)
			out[pi[0]] = append(out[pi[0]], pages[pi[0]][pi[1]])
		}
		writeJSON(w, map[string]any{"pages": out})
	case http.MethodPost:
		var body struct {
			Ops []struct {
				O  string          `json:"o"`
				P  string          `json:"p"`
				ID string          `json:"id"`
				S  json.RawMessage `json:"s"`
			} `json:"ops"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 16<<20)).Decode(&body); err != nil {
			http.Error(w, "bad json", 400)
			return
		}
		var buf bytes.Buffer
		for _, op := range body.Ops {
			if !pageKeyRe.MatchString(op.P) || (op.O != "x" && (op.ID == "" || len(op.ID) > 64)) {
				continue
			}
			var line []byte
			switch op.O {
			case "a":
				if len(op.S) == 0 || op.S[0] != '{' {
					continue
				}
				line, _ = json.Marshal(map[string]any{"o": "a", "p": op.P, "id": op.ID, "s": op.S})
			case "d":
				line, _ = json.Marshal(map[string]any{"o": "d", "p": op.P, "id": op.ID})
			case "x":
				line, _ = json.Marshal(map[string]any{"o": "x", "p": op.P})
			default:
				continue
			}
			buf.Write(line)
			buf.WriteByte('\n')
		}
		inkMu.Lock()
		f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
		if err == nil {
			_, err = f.Write(buf.Bytes())
			if err == nil {
				err = f.Sync()
			}
			f.Close()
		}
		inkMu.Unlock()
		if err != nil {
			http.Error(w, "could not save", 500)
			return
		}
		writeJSON(w, map[string]any{"ok": true, "n": len(body.Ops)})
	default:
		http.Error(w, "method", 405)
	}
}

// handleInkList: GET /api/ink/list -> which notebooks have ink (and when they last changed).
func handleInkList(w http.ResponseWriter, r *http.Request) {
	ents, _ := os.ReadDir(inkDir())
	out := map[string]any{}
	for _, e := range ents {
		if n := e.Name(); strings.HasSuffix(n, ".jsonl") {
			if fi, err := e.Info(); err == nil && fi.Size() > 0 {
				out[strings.TrimSuffix(n, ".jsonl")] = fi.ModTime().UnixMilli()
			}
		}
	}
	writeJSON(w, map[string]any{"notebooks": out})
}

// inkBackup copies the ink files into backups/ink-YYYY-MM-DD/ once a day and keeps 30 days.
func inkBackup() {
	ents, err := os.ReadDir(inkDir())
	if err != nil || len(ents) == 0 {
		return
	}
	root := filepath.Join(dataDir, "backups")
	dir := filepath.Join(root, "ink-"+time.Now().Format("2006-01-02"))
	os.MkdirAll(dir, 0o700)
	inkMu.Lock()
	for _, e := range ents {
		if !strings.HasSuffix(e.Name(), ".jsonl") {
			continue
		}
		if b, err := os.ReadFile(filepath.Join(inkDir(), e.Name())); err == nil {
			os.WriteFile(filepath.Join(dir, e.Name()), b, 0o600)
		}
	}
	inkMu.Unlock()
	all, _ := os.ReadDir(root)
	var names []string
	for _, e := range all {
		if e.IsDir() && strings.HasPrefix(e.Name(), "ink-") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for len(names) > 30 {
		os.RemoveAll(filepath.Join(root, names[0]))
		names = names[1:]
	}
}

// handleReadStat: GET /api/readstat?book=<id> -> {pages: {"12": 3, ...}}: how many highlights / notes / Pencil marks
// each page of a book has (text highlights and older Pencil marks from the marks docs, newer Pencil ink from the ink
// store). The Readings tab uses it to show how far into a reading she is.
func handleReadStat(w http.ResponseWriter, r *http.Request) {
	book := r.URL.Query().Get("book")
	if !inkIDRe.MatchString(book) {
		http.Error(w, "bad book id", 400)
		return
	}
	pages := map[string]int{}
	pre := "data/users/local/marks/" + book + "/"
	mu.Lock()
	for k, d := range db {
		if !strings.HasPrefix(k, pre) || d == nil {
			continue
		}
		t, _ := d["type"].(string)
		if t == "bm" { // bookmarks don't mean "read up to here"
			continue
		}
		if rects, ok := d["rects"].([]any); ok && len(rects) > 0 {
			for _, rc := range rects {
				if a, ok := rc.([]any); ok && len(a) > 0 {
					if p, ok := a[0].(float64); ok {
						pages[strconv.Itoa(int(p))]++
					}
				}
			}
			continue
		}
		if p, ok := d["page"].(float64); ok {
			pages[strconv.Itoa(int(p))]++
		}
	}
	mu.Unlock()
	inkMu.Lock()
	ink, _, _ := inkRead("bk" + book)
	inkMu.Unlock()
	for k, strokes := range ink {
		if len(strokes) > 0 && strings.HasPrefix(k, "p") {
			pages[strings.TrimPrefix(k, "p")] += len(strokes)
		}
	}
	writeJSON(w, map[string]any{"pages": pages})
}

// handleThumb makes (once) the first-page preview of an uploaded PDF and returns its blob id.
// POST /api/thumb?blob=<id> → {"id": "<id>t"}. Used for PDFs she imports into Notes.
func handleThumb(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	bid := r.URL.Query().Get("blob")
	if bid == "" || len(bid) > 80 || strings.Trim(bid, "abcdefghijklmnopqrstuvwxyz0123456789") != "" {
		http.Error(w, "bad blob", 400)
		return
	}
	if !fileExists(filepath.Join(blobDir, bid)) {
		http.Error(w, "no such file", 404)
		return
	}
	tid := bid + "t"
	if !fileExists(filepath.Join(blobDir, tid)) {
		thumbMu.Lock()
		err := error(nil)
		if !fileExists(filepath.Join(blobDir, tid)) {
			err = lecThumb(bid, tid)
		}
		thumbMu.Unlock()
		if err != nil {
			http.Error(w, "couldn't make a preview", 500)
			return
		}
	}
	writeJSON(w, map[string]any{"id": tid})
}

var thumbMu sync.Mutex
