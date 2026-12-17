package main

import (
	"net/http/httptest"
	"testing"

	"golang.org/x/crypto/bcrypt"
)

func TestValidKey(t *testing.T) {
	h, _ := bcrypt.GenerateFromPassword([]byte("right pw"), 4)
	cfgMu.Lock()
	old := cfg.PassHash
	cfg.PassHash = string(h)
	cfgMu.Unlock()
	defer func() { cfgMu.Lock(); cfg.PassHash = old; cfgMu.Unlock() }()
	req := func(method, key, ip string) bool {
		r := httptest.NewRequest(method, "/api/ink?nb=cv1", nil)
		r.RemoteAddr = ip + ":1234"
		if key != "" {
			r.Header.Set(keyHeader, key)
		}
		return validKey(r)
	}
	if !req("GET", "right pw", "10.0.0.1") || !req("GET", "right pw", "10.0.0.1") {
		t.Fatal("right password on GET should pass (twice: cached)")
	}
	if req("POST", "right pw", "10.0.0.1") || req("DELETE", "right pw", "10.0.0.1") {
		t.Fatal("the header must never allow changes")
	}
	if req("GET", "", "10.0.0.1") || req("GET", "wrong", "10.0.0.2") {
		t.Fatal("missing or wrong password must fail")
	}
	for i := 0; i < 8; i++ {
		req("GET", "wrong", "10.0.0.3")
	}
	if req("GET", "right pw", "10.0.0.3") {
		t.Fatal("after 8 wrong tries the right one waits too (lockout)")
	}
	if !req("GET", "right pw", "10.0.0.4") {
		t.Fatal("other addresses are not locked out")
	}
}
