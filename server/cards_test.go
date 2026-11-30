package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func fcReset(t *testing.T) {
	dataDir = t.TempDir()
	fcLoaded, fcRev, fcLines = false, 0, 0
	fcNotes, fcCards, fcReviews = map[string]*fcObj{}, map[string]*fcObj{}, map[string]bool{}
}

func fcCall(t *testing.T, method, path, body string) map[string]any {
	t.Helper()
	var r *http.Request
	if body == "" {
		r = httptest.NewRequest(method, path, nil)
	} else {
		r = httptest.NewRequest(method, path, strings.NewReader(body))
	}
	w := httptest.NewRecorder()
	handleFC(w, r)
	if w.Code != 200 {
		t.Fatalf("%s %s → %d %s", method, path, w.Code, w.Body.String())
	}
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return out
}

func TestFCStore(t *testing.T) {
	fcReset(t)
	full := fcCall(t, "GET", "/api/fc/sync", "")
	if full["full"] != true || len(full["cards"].([]any)) != 0 {
		t.Fatal("empty store should give an empty full sync", full)
	}
	epoch := int64(full["epoch"].(float64))
	ep := func() string { return "?epoch=" + jsonNum(epoch) }

	fcCall(t, "POST", "/api/fc/put", `{"notes":[{"id":"n1","v":{"u":10,"type":"basic","f":"Q"}}],"cards":[{"id":"n1.0","v":{"u":10,"n":"n1","due":5}}]}`)
	s := fcCall(t, "GET", "/api/fc/sync"+ep()+"&since=0", "")
	if s["full"] != false || len(s["notes"].([]any)) != 1 || len(s["cards"].([]any)) != 1 {
		t.Fatal("sync after put", s)
	}
	rev := s["rev"].(float64)

	// a stale write (older "u") is skipped; a newer one wins
	out := fcCall(t, "POST", "/api/fc/put", `{"cards":[{"id":"n1.0","v":{"u":5,"n":"n1","due":1}}]}`)
	if out["skipped"].(float64) != 1 {
		t.Fatal("stale write not skipped", out)
	}
	fcCall(t, "POST", "/api/fc/put", `{"cards":[{"id":"n1.0","v":{"u":20,"n":"n1","due":99}}]}`)
	s = fcCall(t, "GET", "/api/fc/sync"+ep()+"&since="+jsonNum(int64(rev)), "")
	cs := s["cards"].([]any)
	if len(cs) != 1 || cs[0].(map[string]any)["v"].(map[string]any)["due"].(float64) != 99 || len(s["notes"].([]any)) != 0 {
		t.Fatal("only the changed card should come back", s)
	}

	// bad ids are refused
	out = fcCall(t, "POST", "/api/fc/put", `{"cards":[{"id":"../x","v":{"u":1}}]}`)
	if out["skipped"].(float64) != 1 {
		t.Fatal("bad id accepted")
	}

	// reviews: retries don't duplicate, undo removes
	fcCall(t, "POST", "/api/fc/review", `{"reviews":[{"id":"r1","c":"n1.0","t":100,"g":3},{"id":"r2","c":"n1.0","t":200,"g":1}],"cards":[{"id":"n1.0","v":{"u":30,"n":"n1"}}]}`)
	out = fcCall(t, "POST", "/api/fc/review", `{"reviews":[{"id":"r1","c":"n1.0","t":100,"g":3}]}`)
	if out["added"].(float64) != 0 {
		t.Fatal("retry duplicated a review")
	}
	fcCall(t, "POST", "/api/fc/review", `{"reviews":[{"id":"r2","x":1}]}`)
	rv := fcCall(t, "GET", "/api/fc/reviews?since=0", "")["reviews"].([]any)
	if len(rv) != 1 || rv[0].(map[string]any)["id"] != "r1" {
		t.Fatal("reviews after undo", rv)
	}

	// delete, then everything survives a restart (journal replay)
	fcCall(t, "POST", "/api/fc/put", `{"del":[{"k":"n","id":"n1"}]}`)
	fcLoaded = false
	fcNotes, fcCards, fcReviews, fcRev, fcLines = map[string]*fcObj{}, map[string]*fcObj{}, map[string]bool{}, 0, 0
	s = fcCall(t, "GET", "/api/fc/sync", "")
	if len(s["notes"].([]any)) != 0 || len(s["cards"].([]any)) != 1 {
		t.Fatal("after restart", s)
	}
	if !fcReviews["r1"] || fcReviews["r2"] {
		t.Fatal("review ids after restart", fcReviews)
	}
}

func TestFCCompact(t *testing.T) {
	fcReset(t)
	for i := 0; i < 2100; i++ {
		fcCall(t, "POST", "/api/fc/put", `{"cards":[{"id":"c1","v":{"u":`+jsonNum(int64(i))+`,"due":`+jsonNum(int64(i))+`}}]}`)
	}
	if fcLines >= 2000 {
		t.Fatal("journal not compacted", fcLines)
	}
	fcLoaded = false
	fcCards, fcRev, fcLines = map[string]*fcObj{}, 0, 0
	s := fcCall(t, "GET", "/api/fc/sync", "")
	c := s["cards"].([]any)
	if len(c) != 1 || c[0].(map[string]any)["v"].(map[string]any)["due"].(float64) != 2099 {
		t.Fatal("compacted journal lost the latest version", s)
	}
}

func jsonNum(n int64) string { b, _ := json.Marshal(n); return string(b) }
