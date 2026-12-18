// Chairside Study server: serves the app over HTTPS with a password, and keeps your data
// (data/db.json) and book files (data/blobs) on this server.
package main

import (
	"crypto/rand"
	"crypto/tls"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"html"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/acme/autocert"
	"golang.org/x/crypto/bcrypt"
	"golang.org/x/term"
)

//go:embed icon-180.png
var icon180 []byte

//go:embed icon-512.png
var icon512 []byte

var (
	appDir, dataDir, blobDir, domain string
	plainHTTP                        string
	mu                               sync.Mutex
	db                               = map[string]map[string]any{}
	ver                              int64
	cfgMu                            sync.Mutex
	cfg                              = struct {
		PassHash string           `json:"passHash"`
		Sessions map[string]int64 `json:"sessions"`
	}{Sessions: map[string]int64{}}
)

const cookieName = "cs_session"
const sessionDays = 400

func main() {
	flag.StringVar(&appDir, "app", "/opt/chairside", "folder with app.html")
	flag.StringVar(&dataDir, "data", "/var/lib/chairside", "folder for your data and book files")
	flag.StringVar(&domain, "domain", "", "web address for HTTPS, e.g. study.example.com")
	flag.StringVar(&plainHTTP, "http", "", "serve plain HTTP on this address instead (testing only), e.g. :8080")
	setPw := flag.Bool("set-password", false, "set the login password and exit")
	dry := flag.Bool("canvas-dry-run", false, "read Canvas once, print a summary, save nothing")
	aiPrev := flag.String("ai-preview", "", "notebook id: write what Claude would see (text + page pictures) into -ai-out, send nothing")
	aiOut := flag.String("ai-out", "", "folder for -ai-preview")
	aiReadsF := flag.String("ai-reads", "", `with -ai-preview: readings JSON, e.g. [{"book":"bm…","p1":10,"p2":20}]`)
	flag.Parse()
	blobDir = filepath.Join(dataDir, "blobs")
	if *aiPrev != "" {
		load()
		aiPreview(*aiPrev, *aiOut, *aiReadsF)
		return
	}
	must(os.MkdirAll(blobDir, 0o700))
	if *dry {
		canvasDryRun()
		return
	}
	loadCfg()
	if *setPw {
		setPassword()
		return
	}
	if cfg.PassHash == "" {
		log.Fatal("No password yet. Run: chairside -set-password")
	}
	load()
	loadCloudKey()
	backup()
	go func() {
		for range time.Tick(24 * time.Hour) {
			backup()
		}
	}()
	ver = time.Now().UnixMilli()
	canvasStart()
	aiStart()
	ttsStart()

	mux := http.NewServeMux()
	mux.HandleFunc("/login", handleLogin)
	mux.HandleFunc("/logout", handleLogout)
	mux.HandleFunc("/icon-180.png", func(w http.ResponseWriter, r *http.Request) { servePNG(w, icon180) })
	mux.HandleFunc("/icon-512.png", func(w http.ResponseWriter, r *http.Request) { servePNG(w, icon512) })
	mux.HandleFunc("/manifest.webmanifest", serveManifest)
	mux.Handle("/", auth(http.HandlerFunc(serveApp)))
	mux.Handle("/api/ver", readAuth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		v := ver
		mu.Unlock()
		writeJSON(w, map[string]any{"v": v, "fc": fcVer.Load()})
	})))
	mux.Handle("/api/doc", readAuth(http.HandlerFunc(handleDoc)))
	mux.Handle("/api/col", readAuth(http.HandlerFunc(handleCol)))
	mux.Handle("/api/canvas/sync", auth(http.HandlerFunc(handleCanvasSync)))
	mux.Handle("/api/assets", auth(http.HandlerFunc(handleAssets)))
	mux.Handle("/api/ink", readAuth(http.HandlerFunc(handleInk)))
	mux.Handle("/api/appver", auth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { writeJSON(w, map[string]any{"build": appBuild()}) })))
	mux.HandleFunc("/sw.js", serveSW)
	mux.Handle("/api/cloudkey", auth(http.HandlerFunc(handleCloudKey)))
	mux.Handle("/api/ink/list", readAuth(http.HandlerFunc(handleInkList)))
	mux.Handle("/api/notes/preview", readAuth(http.HandlerFunc(handleNotesPreview)))
	mux.Handle("/api/fc/", readAuth(http.HandlerFunc(handleFC)))
	mux.Handle("/api/lectures/search", readAuth(http.HandlerFunc(handleLectureSearch)))
	mux.Handle("/api/readstat", readAuth(http.HandlerFunc(handleReadStat)))
	mux.Handle("/api/thumb", auth(http.HandlerFunc(handleThumb)))
	mux.Handle("/api/ai/key", auth(http.HandlerFunc(handleAIKey)))
	mux.Handle("/api/ai/run", auth(http.HandlerFunc(handleAIRun)))
	mux.Handle("/api/tutor/ask", auth(http.HandlerFunc(handleTutorAsk)))
	mux.Handle("/api/tutor/status", auth(http.HandlerFunc(handleTutorStatus)))
	mux.Handle("/api/tts/status", auth(http.HandlerFunc(handleTTSStatus)))
	mux.Handle("/api/tts/key", auth(http.HandlerFunc(handleTTSKey)))
	mux.Handle("/api/tts/voices", auth(http.HandlerFunc(handleTTSVoices)))
	mux.Handle("/api/tts/voice", auth(http.HandlerFunc(handleTTSVoice)))
	mux.Handle("/api/tts/auto", auth(http.HandlerFunc(handleTTSAuto)))
	mux.Handle("/api/tts/make", auth(http.HandlerFunc(handleTTSMake)))
	mux.Handle("/api/tts/stt", auth(http.HandlerFunc(handleTTSSTT)))
	mux.Handle("/api/listen/session", auth(http.HandlerFunc(handleListenSession)))
	mux.Handle("/api/listen/s/", auth(http.HandlerFunc(serveListen)))
	mux.Handle("/api/listen/silence.mp3", auth(http.HandlerFunc(serveSilence)))
	mux.Handle("/api/assets/", auth(http.HandlerFunc(handleAssetDelete)))
	mux.Handle("/_blob/", readAuth(http.HandlerFunc(serveBlob)))
	mux.Handle("/vendor/", readAuth(http.StripPrefix("/vendor/", http.FileServer(http.Dir(filepath.Join(appDir, "vendor"))))))
	handler := secureHeaders(mux)

	if plainHTTP != "" {
		log.Printf("Chairside Study (testing, plain HTTP) on %s", plainHTTP)
		log.Fatal(http.ListenAndServe(plainHTTP, handler))
	}
	if domain == "" {
		log.Fatal("Set -domain (or -http for testing)")
	}
	m := &autocert.Manager{Prompt: autocert.AcceptTOS, HostPolicy: hostPolicy(domain, net.DefaultResolver.LookupHost), Cache: autocert.DirCache(filepath.Join(dataDir, "certs"))}
	go func() {
		log.Fatal(http.ListenAndServe(":80", m.HTTPHandler(nil)))
	}()
	srv := &http.Server{Addr: ":443", Handler: handler, TLSConfig: &tls.Config{GetCertificate: m.GetCertificate, MinVersion: tls.VersionTLS12},
		ReadHeaderTimeout: 20 * time.Second, IdleTimeout: 120 * time.Second}
	log.Printf("Chairside Study is running at https://%s", domain)
	log.Fatal(srv.ListenAndServeTLS("", ""))
}

/* ---------- password and sessions ---------- */
func cfgPath() string { return filepath.Join(dataDir, "config.json") }
func loadCfg() {
	if b, err := os.ReadFile(cfgPath()); err == nil {
		json.Unmarshal(b, &cfg)
	}
	if cfg.Sessions == nil {
		cfg.Sessions = map[string]int64{}
	}
}
func saveCfg() {
	b, _ := json.MarshalIndent(cfg, "", "  ")
	tmp := cfgPath() + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, cfgPath())
	}
}
func setPassword() {
	var a, b []byte
	if term.IsTerminal(int(os.Stdin.Fd())) {
		fmt.Print("New password for Chairside Study (at least 8 characters): ")
		a, _ = term.ReadPassword(int(os.Stdin.Fd()))
		fmt.Print("\nType it again: ")
		b, _ = term.ReadPassword(int(os.Stdin.Fd()))
		fmt.Println()
	} else { // piped in (used by the setup script)
		line, _ := io.ReadAll(io.LimitReader(os.Stdin, 200))
		a = []byte(strings.TrimRight(string(line), "\r\n"))
		b = a
	}
	if string(a) != string(b) {
		log.Fatal("The two passwords don't match. Nothing changed.")
	}
	if len(a) < 8 {
		log.Fatal("Too short. Use at least 8 characters.")
	}
	h, err := bcrypt.GenerateFromPassword(a, 12)
	must(err)
	cfg.PassHash = string(h)
	cfg.Sessions = map[string]int64{} // signs out every device
	saveCfg()
	fmt.Println("Password saved. Every device has been signed out.")
}
func validSession(r *http.Request) bool {
	c, err := r.Cookie(cookieName)
	if err != nil || len(c.Value) != 64 {
		return false
	}
	cfgMu.Lock()
	defer cfgMu.Unlock()
	exp, ok := cfg.Sessions[c.Value]
	return ok && exp > time.Now().Unix()
}
func auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if validSession(r) {
			next.ServeHTTP(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/_blob/") {
			http.Error(w, `{"error":"signed_out"}`, http.StatusUnauthorized)
			return
		}
		http.Redirect(w, r, "/login", http.StatusSeeOther)
	})
}

var (
	failMu sync.Mutex
	fails  = map[string][]time.Time{}
)

func clientIP(r *http.Request) string {
	h, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return h
}
func tooManyFails(ip string) bool {
	failMu.Lock()
	defer failMu.Unlock()
	cut := time.Now().Add(-15 * time.Minute)
	var keep []time.Time
	for _, t := range fails[ip] {
		if t.After(cut) {
			keep = append(keep, t)
		}
	}
	fails[ip] = keep
	return len(keep) >= 8
}
func addFail(ip string) {
	failMu.Lock()
	fails[ip] = append(fails[ip], time.Now())
	failMu.Unlock()
}

func handleLogin(w http.ResponseWriter, r *http.Request) {
	msg := ""
	if r.Method == http.MethodPost {
		ip := clientIP(r)
		if tooManyFails(ip) {
			msg = "Too many tries. Wait 15 minutes and try again."
		} else {
			pw := r.FormValue("password")
			if bcrypt.CompareHashAndPassword([]byte(cfg.PassHash), []byte(pw)) == nil {
				buf := make([]byte, 32)
				rand.Read(buf)
				tok := hex.EncodeToString(buf)
				cfgMu.Lock()
				now := time.Now().Unix()
				for k, v := range cfg.Sessions {
					if v < now {
						delete(cfg.Sessions, k)
					}
				}
				cfg.Sessions[tok] = time.Now().Add(sessionDays * 24 * time.Hour).Unix()
				saveCfg()
				cfgMu.Unlock()
				http.SetCookie(w, &http.Cookie{Name: cookieName, Value: tok, Path: "/", MaxAge: sessionDays * 86400, HttpOnly: true, Secure: plainHTTP == "", SameSite: http.SameSiteLaxMode})
				http.Redirect(w, r, "/", http.StatusSeeOther)
				return
			}
			addFail(ip)
			msg = "That password isn't right."
		}
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	io.WriteString(w, strings.Replace(loginPage, "{{MSG}}", html.EscapeString(msg), 1))
}
func handleLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(cookieName); err == nil {
		cfgMu.Lock()
		delete(cfg.Sessions, c.Value)
		saveCfg()
		cfgMu.Unlock()
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: "", Path: "/", MaxAge: -1})
	http.Redirect(w, r, "/login", http.StatusSeeOther)
}

const loginPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Chairside Study</title><link rel="apple-touch-icon" href="/icon-180.png"><link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Dental Hygiene"><meta name="theme-color" content="#7556DB">
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F5F5F8;font:15px -apple-system,"Segoe UI",system-ui,sans-serif;color:#1C1B24;padding:16px}
form{background:#fff;border:1px solid #E2E2EA;border-radius:6px;padding:24px;width:min(360px,100%);display:flex;flex-direction:column;gap:14px}
img{width:56px;height:56px;border-radius:12px}h1{font-size:20px;margin:0}p{margin:0;color:#636275;font-size:13px}
input{font-size:16px;padding:10px 12px;border:1px solid #E2E2EA;border-radius:4px;background:#F5F5F8}button{font-size:15px;font-weight:600;padding:10px;border:0;border-radius:4px;background:#7556DB;color:#fff;cursor:pointer}
.err{color:#B42318;font-size:13px;min-height:1em}</style></head><body>
<form method="post" action="/login"><img src="/icon-180.png" alt=""><h1>Chairside Study</h1><p>Dental Hygiene · Semester 1</p>
<input type="password" name="password" placeholder="Password" autocomplete="current-password" autofocus required>
<div class="err">{{MSG}}</div><button type="submit">Sign in</button><p>You stay signed in on this device.</p></form></body></html>`

func servePNG(w http.ResponseWriter, b []byte) {
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Write(b)
}
func serveManifest(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/manifest+json")
	io.WriteString(w, `{"name":"Chairside Study","short_name":"Dental Hygiene","start_url":"/","display":"standalone","background_color":"#F5F5F8","theme_color":"#7556DB",
"icons":[{"src":"/icon-180.png","sizes":"180x180","type":"image/png"},{"src":"/icon-512.png","sizes":"512x512","type":"image/png"}]}`)
}
func secureHeaders(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		if plainHTTP == "" {
			w.Header().Set("Strict-Transport-Security", "max-age=31536000")
		}
		h.ServeHTTP(w, r)
	})
}

/* ---------- the app page ---------- */
func serveApp(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" && r.URL.Path != "/index.html" {
		http.NotFound(w, r)
		return
	}
	b, err := os.ReadFile(filepath.Join(appDir, "app.html"))
	if err != nil {
		http.Error(w, "app.html is missing", 500)
		return
	}
	build := appBuild()
	scheme := "https"
	if plainHTTP != "" {
		scheme = "http"
	}
	info, _ := json.Marshal(map[string]any{"mode": "server", "urls": []string{scheme + "://" + r.Host}, "build": build})
	inject := `<script>window.__LOCAL__=` + string(info) + `</script><link rel="apple-touch-icon" href="/icon-180.png"><link rel="manifest" href="/manifest.webmanifest">` +
		`<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Dental Hygiene"><meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="theme-color" content="#FFFFFF">`
	page := string(b)
	for _, lib := range []string{"pdf.js/3.11.174/", "pdf-lib/1.17.1/", "jszip/3.10.1/"} {
		if _, err := os.Stat(filepath.Join(appDir, "vendor", filepath.FromSlash(lib))); err == nil {
			page = strings.ReplaceAll(page, "https://cdnjs.cloudflare.com/ajax/libs/"+lib, scheme+"://"+r.Host+"/vendor/"+lib)
		}
	}
	if i := strings.Index(strings.ToLower(page), "<head>"); i >= 0 {
		page = page[:i+6] + inject + page[i+6:]
	} else {
		page = inject + page
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	io.WriteString(w, page)
}

/* ---------- documents ---------- */
func load() {
	b, err := os.ReadFile(filepath.Join(dataDir, "db.json"))
	if err != nil {
		return
	}
	if err := json.Unmarshal(b, &db); err != nil {
		log.Fatal("data/db.json could not be read: ", err)
	}
}
func persist() {
	b, _ := json.Marshal(db)
	tmp := filepath.Join(dataDir, "db.json.tmp")
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		log.Println("could not save:", err)
		return
	}
	if err := os.Rename(tmp, filepath.Join(dataDir, "db.json")); err != nil {
		log.Println("could not save:", err)
	}
}
func backup() {
	mu.Lock()
	b, _ := json.Marshal(db)
	mu.Unlock()
	dir := filepath.Join(dataDir, "backups")
	os.MkdirAll(dir, 0o700)
	os.WriteFile(filepath.Join(dir, "db-"+time.Now().Format("2006-01-02")+".json"), b, 0o600)
	ents, _ := os.ReadDir(dir)
	var names []string
	for _, e := range ents {
		if n := e.Name(); strings.HasPrefix(n, "db-20") && !e.IsDir() { // only the daily copies; never other files or ink folders
			names = append(names, n)
		}
	}
	sort.Strings(names)
	for len(names) > 30 {
		os.Remove(filepath.Join(dir, names[0]))
		names = names[1:]
	}
	inkBackup()
	cardsBackup()
}
func cleanPath(p string) (string, bool) {
	p = strings.Trim(p, "/")
	if p == "" || strings.Contains(p, "..") || strings.Contains(p, "//") || len(p) > 600 {
		return "", false
	}
	return p, true
}
func handleDoc(w http.ResponseWriter, r *http.Request) {
	p, ok := cleanPath(r.URL.Query().Get("p"))
	if !ok {
		http.Error(w, "bad path", 400)
		return
	}
	switch r.Method {
	case http.MethodGet:
		mu.Lock()
		d := db[p]
		mu.Unlock()
		writeJSON(w, map[string]any{"data": d})
	case http.MethodPut, http.MethodPatch:
		var body map[string]any
		if err := json.NewDecoder(io.LimitReader(r.Body, 32<<20)).Decode(&body); err != nil {
			http.Error(w, "bad json", 400)
			return
		}
		mu.Lock()
		if r.Method == http.MethodPatch && db[p] != nil {
			for k, v := range body {
				db[p][k] = v
			}
		} else {
			db[p] = body
		}
		ver++
		persist()
		mu.Unlock()
		w.WriteHeader(204)
	case http.MethodDelete:
		mu.Lock()
		delete(db, p)
		ver++
		persist()
		mu.Unlock()
		w.WriteHeader(204)
	default:
		http.Error(w, "method", 405)
	}
}
func handleCol(w http.ResponseWriter, r *http.Request) {
	p, ok := cleanPath(r.URL.Query().Get("p"))
	if !ok {
		http.Error(w, "bad path", 400)
		return
	}
	pre := p + "/"
	type row struct {
		Path string         `json:"path"`
		Data map[string]any `json:"data"`
	}
	rows := []row{}
	mu.Lock()
	for k, v := range db {
		if strings.HasPrefix(k, pre) && !strings.Contains(k[len(pre):], "/") {
			rows = append(rows, row{k, v})
		}
	}
	mu.Unlock()
	sort.Slice(rows, func(a, b int) bool { return rows[a].Path < rows[b].Path })
	writeJSON(w, map[string]any{"docs": rows})
}

/* ---------- files ---------- */
func validID(id string) bool {
	if len(id) < 8 || len(id) > 64 {
		return false
	}
	for _, c := range id {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'z') {
			return false
		}
	}
	return true
}
func handleAssets(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		buf := make([]byte, 16)
		rand.Read(buf)
		id := hex.EncodeToString(buf)
		ct := r.Header.Get("Content-Type")
		if ct == "" {
			ct = "application/octet-stream"
		}
		f, err := os.Create(filepath.Join(blobDir, id))
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		n, err := io.Copy(f, io.LimitReader(r.Body, 200<<20))
		f.Close()
		if err != nil {
			os.Remove(filepath.Join(blobDir, id))
			http.Error(w, err.Error(), 500)
			return
		}
		os.WriteFile(filepath.Join(blobDir, id+".type"), []byte(ct), 0o600)
		writeJSON(w, map[string]any{"id": id, "url": "/_blob/" + id, "sizeBytes": n, "contentType": ct})
	case http.MethodGet:
		ents, _ := os.ReadDir(blobDir)
		var total int64
		list := []map[string]any{}
		for _, e := range ents {
			if strings.HasSuffix(e.Name(), ".type") {
				continue
			}
			if fi, err := e.Info(); err == nil {
				total += fi.Size()
				list = append(list, map[string]any{"id": e.Name(), "sizeBytes": fi.Size()})
			}
		}
		writeJSON(w, map[string]any{"assets": list, "usage": map[string]any{"bytes": total, "maxBytes": int64(20) << 30, "files": len(list)}})
	default:
		http.Error(w, "method", 405)
	}
}
func handleAssetDelete(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/assets/")
	if r.Method != http.MethodDelete || !validID(id) {
		http.Error(w, "bad request", 400)
		return
	}
	os.Remove(filepath.Join(blobDir, id))
	os.Remove(filepath.Join(blobDir, id+".type"))
	w.WriteHeader(204)
}
func serveBlob(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/_blob/")
	if !validID(id) {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(filepath.Join(blobDir, id))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	fi, _ := f.Stat()
	if ct, err := os.ReadFile(filepath.Join(blobDir, id+".type")); err == nil {
		w.Header().Set("Content-Type", string(ct))
	}
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	http.ServeContent(w, r, "", fi.ModTime(), f)
}

/* ---------- helpers ---------- */
func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(v)
}
func must(err error) {
	if err != nil {
		log.Fatal(err)
	}
}
