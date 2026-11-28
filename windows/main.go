// Chairside Study: a tiny home server. Serves the app to this computer and to phones on the same Wi-Fi,
// and keeps your data (data/db.json) and book files (data/blobs) in the folder next to this program.
package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

const port = 8737

var (
	baseDir string
	dataDir string
	blobDir string
	mu      sync.Mutex
	db      = map[string]map[string]any{}
	ver     int64
)

func main() {
	exe, err := os.Executable()
	if err != nil {
		fail(err)
	}
	baseDir = filepath.Dir(exe)
	if len(os.Args) > 1 {
		baseDir = os.Args[1]
	}
	dataDir = filepath.Join(baseDir, "data")
	blobDir = filepath.Join(dataDir, "blobs")
	must(os.MkdirAll(blobDir, 0o755))
	load()
	backup()
	ver = time.Now().UnixMilli()

	mux := http.NewServeMux()
	mux.HandleFunc("/", serveApp)
	mux.HandleFunc("/api/ver", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		v := ver
		mu.Unlock()
		writeJSON(w, map[string]any{"v": v})
	})
	mux.HandleFunc("/api/doc", handleDoc)
	mux.HandleFunc("/api/col", handleCol)
	mux.HandleFunc("/api/assets", handleAssets)
	mux.HandleFunc("/api/assets/", handleAssetDelete)
	mux.HandleFunc("/_blob/", serveBlob)
	mux.Handle("/vendor/", http.StripPrefix("/vendor/", http.FileServer(http.Dir(filepath.Join(baseDir, "vendor")))))

	ln, err := net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", port))
	if err != nil {
		fmt.Println("\nChairside Study is probably already running (port", port, "is in use).")
		fmt.Println("Open http://localhost:" + fmt.Sprint(port) + " in your browser.")
		openBrowser(fmt.Sprintf("http://localhost:%d", port))
		pause()
		return
	}
	urls := lanURLs()
	fmt.Println("==============================================")
	fmt.Println("  Chairside Study is running. Keep this window open.")
	fmt.Println("==============================================")
	fmt.Printf("\n  On this computer:  http://localhost:%d\n", port)
	for _, u := range urls {
		fmt.Printf("  On your phone:     %s   (same Wi-Fi)\n", u)
	}
	fmt.Println("\n  Your data is saved in:", dataDir)
	fmt.Println("  Close this window to stop the app.")
	go func() { time.Sleep(600 * time.Millisecond); openBrowser(fmt.Sprintf("http://localhost:%d", port)) }()
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 20 * time.Second}
	fail(srv.Serve(ln))
}

func lanURLs() []string {
	var out []string
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		name := strings.ToLower(i.Name)
		if strings.Contains(name, "vethernet") || strings.Contains(name, "virtualbox") || strings.Contains(name, "vmware") || strings.Contains(name, "docker") || strings.Contains(name, "wsl") {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			ipn, ok := a.(*net.IPNet)
			if !ok || ipn.IP.To4() == nil {
				continue
			}
			ip := ipn.IP.To4()
			if ip[0] == 169 && ip[1] == 254 {
				continue
			}
			out = append(out, fmt.Sprintf("http://%s:%d", ip.String(), port))
		}
	}
	// prefer typical home-router ranges first
	sort.SliceStable(out, func(a, b int) bool { return strings.Contains(out[a], "//192.168.") && !strings.Contains(out[b], "//192.168.") })
	return out
}

func serveApp(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" && r.URL.Path != "/index.html" {
		http.NotFound(w, r)
		return
	}
	b, err := os.ReadFile(filepath.Join(baseDir, "app.html"))
	if err != nil {
		http.Error(w, "app.html is missing from the Chairside Study folder.", 500)
		return
	}
	info, _ := json.Marshal(map[string]any{"urls": lanURLs(), "port": port})
	inject := "<script>window.__LOCAL__=" + string(info) + "</script>"
	html := string(b)
	// use the copies of the PDF reader in the vendor folder, so books open even without internet
	for _, lib := range []string{"pdf.js/3.11.174/", "pdf-lib/1.17.1/", "jszip/3.10.1/"} {
		if _, err := os.Stat(filepath.Join(baseDir, "vendor", filepath.FromSlash(lib))); err == nil {
			html = strings.ReplaceAll(html, "https://cdnjs.cloudflare.com/ajax/libs/"+lib, "http://"+r.Host+"/vendor/"+lib)
		}
	}
	if i := strings.Index(strings.ToLower(html), "<head>"); i >= 0 {
		html = html[:i+6] + inject + html[i+6:]
	} else {
		html = inject + html
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	io.WriteString(w, html)
}

/* ---------- documents ---------- */
func load() {
	b, err := os.ReadFile(filepath.Join(dataDir, "db.json"))
	if err != nil {
		return
	}
	if err := json.Unmarshal(b, &db); err != nil {
		fmt.Println("Warning: data/db.json could not be read:", err)
		db = map[string]map[string]any{}
	}
}

func persist() {
	b, _ := json.Marshal(db)
	tmp := filepath.Join(dataDir, "db.json.tmp")
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		fmt.Println("Could not save:", err)
		return
	}
	if err := os.Rename(tmp, filepath.Join(dataDir, "db.json")); err != nil {
		fmt.Println("Could not save:", err)
	}
}

func backup() {
	src := filepath.Join(dataDir, "db.json")
	b, err := os.ReadFile(src)
	if err != nil {
		return
	}
	dir := filepath.Join(dataDir, "backups")
	os.MkdirAll(dir, 0o755)
	os.WriteFile(filepath.Join(dir, "db-"+time.Now().Format("2006-01-02")+".json"), b, 0o644)
	ents, _ := os.ReadDir(dir)
	var names []string
	for _, e := range ents {
		names = append(names, e.Name())
	}
	sort.Strings(names)
	for len(names) > 14 {
		os.Remove(filepath.Join(dir, names[0]))
		names = names[1:]
	}
}

func cleanPath(p string) (string, bool) {
	p = strings.Trim(p, "/")
	if p == "" || strings.Contains(p, "..") || strings.Contains(p, "//") {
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

/* ---------- files (books, covers, search indexes) ---------- */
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
		n, err := io.Copy(f, io.LimitReader(r.Body, 60<<20))
		f.Close()
		if err != nil {
			os.Remove(filepath.Join(blobDir, id))
			http.Error(w, err.Error(), 500)
			return
		}
		os.WriteFile(filepath.Join(blobDir, id+".type"), []byte(ct), 0o644)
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
		writeJSON(w, map[string]any{"assets": list, "usage": map[string]any{"bytes": total, "maxBytes": int64(200) << 30, "count": len(list)}})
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

func openBrowser(u string) {
	switch runtime.GOOS {
	case "windows":
		exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
	case "darwin":
		exec.Command("open", u).Start()
	default:
		exec.Command("xdg-open", u).Start()
	}
}

func must(err error) {
	if err != nil {
		fail(err)
	}
}

func fail(err error) {
	fmt.Println("\nSomething went wrong:", err)
	pause()
	os.Exit(1)
}

func pause() {
	fmt.Println("\nPress Enter to close this window.")
	fmt.Scanln()
}
