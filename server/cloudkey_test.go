package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestCloudKeyReadOnly(t *testing.T) {
	dataDir = t.TempDir()
	cfgMu.Lock()
	cfg.Sessions = map[string]int64{}
	tok := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	cfg.Sessions[tok] = 1 << 40
	cfgMu.Unlock()
	failMu.Lock()
	fails = map[string][]time.Time{}
	failMu.Unlock()

	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) })
	h := readAuth(ok)
	do := func(method, key string, cookie bool) int {
		r := httptest.NewRequest(method, "/api/doc?p=x", nil)
		if key != "" {
			r.Header.Set("Authorization", "Bearer "+key)
		}
		if cookie {
			r.AddCookie(&http.Cookie{Name: cookieName, Value: tok})
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}

	if c := do("GET", "cs_nope", false); c != 401 {
		t.Fatalf("no key set: got %d", c)
	}
	// make a key from a signed-in device
	r := httptest.NewRequest("POST", "/api/cloudkey", nil)
	w := httptest.NewRecorder()
	handleCloudKey(w, r)
	var out struct{ Key string }
	json.Unmarshal(w.Body.Bytes(), &out)
	if len(out.Key) < 20 {
		t.Fatalf("no key: %s", w.Body.String())
	}
	if c := do("GET", out.Key, false); c != 200 {
		t.Fatalf("GET with key: %d", c)
	}
	for _, m := range []string{"PUT", "POST", "DELETE", "PATCH"} {
		if c := do(m, out.Key, false); c != 401 {
			t.Fatalf("%s with key must be refused, got %d", m, c)
		}
	}
	if c := do("GET", "cs_wrong", false); c != 401 {
		t.Fatalf("wrong key: %d", c)
	}
	if c := do("PUT", "", true); c != 200 {
		t.Fatalf("signed-in device must still write: %d", c)
	}
	if c := do("GET", "", false); c != 401 {
		t.Fatalf("nothing: %d", c)
	}
	// survives a restart
	ckMu.Lock()
	ckHash = nil
	ckMu.Unlock()
	loadCloudKey()
	if c := do("GET", out.Key, false); c != 200 {
		t.Fatalf("after reload: %d", c)
	}
	// turn off
	handleCloudKey(httptest.NewRecorder(), httptest.NewRequest("DELETE", "/api/cloudkey", nil))
	if c := do("GET", out.Key, false); c != 401 {
		t.Fatalf("after turning off: %d", c)
	}
}

func TestHostPolicy(t *testing.T) {
	dns := map[string][]string{
		"137-184-175-96.sslip.io": {"137.184.175.96"},
		"chairside.duckdns.org":   {"137.184.175.96"},
		"other.duckdns.org":       {"1.2.3.4"},
		"evil.example.com":        {"137.184.175.96"},
	}
	look := func(ctx context.Context, h string) ([]string, error) {
		if a, ok := dns[h]; ok {
			return a, nil
		}
		return nil, errors.New("no such host")
	}
	p := hostPolicy("137-184-175-96.sslip.io", look)
	for h, want := range map[string]bool{
		"137-184-175-96.sslip.io": true,
		"chairside.duckdns.org":   true,
		"CHAIRSIDE.duckdns.org.":  true,
		"other.duckdns.org":       false,
		"evil.example.com":        false,
		"a.b.duckdns.org":         false,
		"missing.duckdns.org":     false,
	} {
		if got := p(context.Background(), h) == nil; got != want {
			t.Errorf("%s: got %v want %v", h, got, want)
		}
	}
}
