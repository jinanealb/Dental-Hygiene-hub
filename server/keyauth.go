package main

// Read-only sign-in for cloud Claude sessions (Dec 17 2026, her choice).
// A cloud session can't use the login page, but its network proxy can add a header to every request.
// The header X-Chairside-Key holds her app password; it lets GET requests through (reading only:
// nothing can be changed, uploaded or deleted this way). Wrong passwords count toward the same
// 8-tries-per-15-minutes lockout as the login page. Changing the password (chairside-password) ends it.

import (
	"archive/zip"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

const keyHeader = "X-Chairside-Key"

var (
	keyMu   sync.Mutex
	keyOK   [32]byte // sha256 of the last header that matched, so bcrypt doesn't run on every request
	keyHash string   // the password hash it matched against
	keyExp  time.Time
)

func validKey(r *http.Request) bool {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return false
	}
	k := r.Header.Get(keyHeader)
	if k == "" || len(k) > 200 {
		return false
	}
	k = strings.TrimSpace(strings.TrimPrefix(k, "Bearer "))
	cfgMu.Lock()
	ph := cfg.PassHash
	cfgMu.Unlock()
	if ph == "" {
		return false
	}
	ip := clientIP(r)
	if tooManyFails(ip) {
		return false
	}
	sum := sha256.Sum256([]byte(k))
	keyMu.Lock()
	hit := keyHash == ph && time.Now().Before(keyExp) && subtle.ConstantTimeCompare(sum[:], keyOK[:]) == 1
	keyMu.Unlock()
	if hit {
		return true
	}
	if bcrypt.CompareHashAndPassword([]byte(ph), []byte(k)) != nil {
		addFail(ip)
		return false
	}
	keyMu.Lock()
	keyOK, keyHash, keyExp = sum, ph, time.Now().Add(10*time.Minute)
	keyMu.Unlock()
	return true
}

// GET /api/notes/preview?nb=<notebook id>[&max=N] → zip: material.txt (all slide text, in order, with
// <<imgNN.jpg>> where a picture goes) + a JPEG of every page she wrote on, her ink and Exam stickers drawn in.
// Same material the Claude features use (addLecture), so a cloud session can read her notes on the slides.
func handleNotesPreview(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("nb")
	if !inkIDRe.MatchString(id) {
		http.Error(w, "bad notebook id", 400)
		return
	}
	max := 80
	if n, err := strconv.Atoi(r.URL.Query().Get("max")); err == nil && n > 0 && n <= 200 {
		max = n
	}
	m := &aiMat{}
	if _, _, err := addLecture(m, id, max); err != nil {
		http.Error(w, err.Error(), 404)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="`+id+`.zip"`)
	z := zip.NewWriter(w)
	var txt strings.Builder
	img := 0
	for _, b := range m.blocks {
		if b.OfText != nil {
			txt.WriteString(b.OfText.Text + "\n")
		} else if b.OfImage != nil && b.OfImage.Source.OfBase64 != nil {
			img++
			raw, err := base64.StdEncoding.DecodeString(b.OfImage.Source.OfBase64.Data)
			if err != nil {
				continue
			}
			name := fmt.Sprintf("img%02d.jpg", img)
			if f, err := z.Create(name); err == nil {
				f.Write(raw)
			}
			txt.WriteString("<<" + name + ">>\n")
		}
	}
	if f, err := z.Create("material.txt"); err == nil {
		f.Write([]byte(txt.String()))
	}
	z.Close()
}
