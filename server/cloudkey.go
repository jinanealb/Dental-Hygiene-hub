package main

// Read-only access for cloud Claude sessions (Dec 18 2026, her ask: "so you can always get into the server").
//
// 1. Web address: the cloud sessions' network refuses IP-style names like 137-184-175-96.sslip.io.
//    So besides -domain, the server also answers (and gets an HTTPS certificate) for any *.duckdns.org
//    name whose DNS points at this server (same IP as -domain). She makes the free name on duckdns.org;
//    nothing to change here.
// 2. Key: Cards → ⚙ → "Cloud access key" makes a random key, shown once (only a SHA-256 of it is kept, in
//    <data>/cloudkey). A request with "Authorization: Bearer <key>" (or X-Chairside-Key) may only READ, and
//    only on the routes wrapped in readAuth: no saving, uploading, deleting, Claude/ElevenLabs jobs or
//    settings. Wrong keys count toward the login page's 8-tries-per-15-minutes lockout. "Turn off" deletes it.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const keyHeader = "X-Chairside-Key"

var (
	ckMu   sync.Mutex
	ckHash []byte // sha256 of the key; nil = off
	ckAt   int64
	ckRead time.Time // last time a cloud session used it
)

func cloudKeyPath() string { return filepath.Join(dataDir, "cloudkey") }

func loadCloudKey() {
	b, err := os.ReadFile(cloudKeyPath())
	if err != nil {
		return
	}
	var f struct {
		Hash string `json:"hash"`
		At   int64  `json:"at"`
	}
	if json.Unmarshal(b, &f) == nil {
		if h, err := hex.DecodeString(f.Hash); err == nil && len(h) == 32 {
			ckMu.Lock()
			ckHash, ckAt = h, f.At
			ckMu.Unlock()
		}
	}
}

func headerKey(r *http.Request) string {
	k := r.Header.Get(keyHeader)
	if k == "" {
		k = r.Header.Get("Authorization")
	}
	k = strings.TrimSpace(k)
	if len(k) > 7 && strings.EqualFold(k[:7], "bearer ") {
		k = strings.TrimSpace(k[7:])
	}
	if len(k) > 200 {
		return ""
	}
	return k
}

func validCloudKey(r *http.Request) bool {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return false
	}
	k := headerKey(r)
	if k == "" {
		return false
	}
	ip := clientIP(r)
	if tooManyFails(ip) {
		return false
	}
	sum := sha256.Sum256([]byte(k))
	ckMu.Lock()
	ok := ckHash != nil && subtle.ConstantTimeCompare(sum[:], ckHash) == 1
	if ok {
		ckRead = time.Now()
	}
	ckMu.Unlock()
	if !ok {
		addFail(ip)
	}
	return ok
}

// readAuth: her signed-in devices (anything) or the cloud key (GET/HEAD only).
func readAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !validSession(r) && headerKey(r) != "" {
			if validCloudKey(r) {
				w.Header().Set("Cache-Control", "no-store")
				next.ServeHTTP(w, r)
				return
			}
			http.Error(w, `{"error":"bad_key_or_read_only"}`, http.StatusUnauthorized)
			return
		}
		auth(next).ServeHTTP(w, r)
	})
}

// /api/cloudkey (signed-in devices only): GET status · POST make a new key (returned once) · DELETE turn off.
func handleCloudKey(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		ckMu.Lock()
		on, at, used := ckHash != nil, ckAt, ckRead
		ckMu.Unlock()
		out := map[string]any{"on": on, "at": at}
		if !used.IsZero() {
			out["used"] = used.UnixMilli()
		}
		writeJSON(w, out)
	case http.MethodPost:
		buf := make([]byte, 24)
		if _, err := rand.Read(buf); err != nil {
			http.Error(w, "no randomness", 500)
			return
		}
		key := "cs_" + hex.EncodeToString(buf)
		sum := sha256.Sum256([]byte(key))
		at := time.Now().UnixMilli()
		b, _ := json.Marshal(map[string]any{"hash": hex.EncodeToString(sum[:]), "at": at})
		tmp := cloudKeyPath() + ".tmp"
		if os.WriteFile(tmp, b, 0o600) != nil || os.Rename(tmp, cloudKeyPath()) != nil {
			http.Error(w, "could not save", 500)
			return
		}
		ckMu.Lock()
		ckHash, ckAt, ckRead = sum[:], at, time.Time{}
		ckMu.Unlock()
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, map[string]any{"key": key, "at": at})
	case http.MethodDelete:
		os.Remove(cloudKeyPath())
		ckMu.Lock()
		ckHash, ckAt, ckRead = nil, 0, time.Time{}
		ckMu.Unlock()
		w.WriteHeader(204)
	default:
		http.Error(w, "method", 405)
	}
}

// hostPolicy: the -domain name, plus any *.duckdns.org name that resolves to the same IP as -domain.
func hostPolicy(main string, lookup func(ctx context.Context, host string) ([]string, error)) func(ctx context.Context, host string) error {
	return func(ctx context.Context, host string) error {
		host = strings.ToLower(strings.TrimSuffix(host, "."))
		if host == strings.ToLower(main) {
			return nil
		}
		if !strings.HasSuffix(host, ".duckdns.org") || strings.Count(host, ".") != 2 {
			return errors.New("host not allowed")
		}
		ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		want, err := lookup(ctx, main)
		if err != nil {
			return err
		}
		got, err := lookup(ctx, host)
		if err != nil {
			return err
		}
		for _, a := range got {
			for _, b := range want {
				if net.ParseIP(a).Equal(net.ParseIP(b)) {
					return nil
				}
			}
		}
		return errors.New("host does not point at this server")
	}
}
