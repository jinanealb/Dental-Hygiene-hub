package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTranscribe(t *testing.T) {
	var gotModel, gotKey, gotCT string
	var gotLen int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/speech-to-text" {
			http.NotFound(w, r)
			return
		}
		gotKey = r.Header.Get("xi-api-key")
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			t.Fatal(err)
		}
		gotModel = r.FormValue("model_id")
		f, fh, err := r.FormFile("file")
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(f)
		gotLen, gotCT = len(b), fh.Header.Get("Content-Type")
		json.NewEncoder(w).Encode(map[string]any{"text": "  Enamel is the hardest tissue.  ", "language_code": "eng"})
	}))
	defer srv.Close()
	t.Setenv("ELEVEN_BASE_URL", srv.URL)
	text, lang, err := elTranscribe("k123", []byte(strings.Repeat("a", 1000)), "audio/mp4")
	if err != nil {
		t.Fatal(err)
	}
	if text != "Enamel is the hardest tissue." || lang != "eng" || gotModel != "scribe_v1" || gotKey != "k123" || gotLen != 1000 || gotCT != "audio/mp4" {
		t.Fatalf("got %q %q model=%q key=%q len=%d ct=%q", text, lang, gotModel, gotKey, gotLen, gotCT)
	}
	// an error answer becomes a readable message
	srv2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(401)
		w.Write([]byte(`{"detail":{"status":"missing_permissions","message":"no"}}`))
	}))
	defer srv2.Close()
	t.Setenv("ELEVEN_BASE_URL", srv2.URL)
	if _, _, err := elTranscribe("k", []byte("x"), ""); err == nil || !strings.Contains(err.Error(), "Speech to Text") {
		t.Fatalf("want permission message, got %v", err)
	}
}
