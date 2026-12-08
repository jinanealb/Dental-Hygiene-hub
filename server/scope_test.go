package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestClassScope(t *testing.T) {
	oldApp, oldData := appDir, dataDir
	defer func() { appDir, dataDir = oldApp, oldData }()
	appDir, dataDir = t.TempDir(), t.TempDir()
	os.MkdirAll(filepath.Join(appDir, "vendor", "scope"), 0o755)
	os.WriteFile(filepath.Join(appDir, "vendor", "scope", "HS120.md"), []byte("mode: focus\n# Micro\nLecture 1: prokaryotes\n"), 0o644)
	os.WriteFile(filepath.Join(appDir, "vendor", "scope", "DH150.md"), []byte("# Theory\nLecture 1: ethics\n"), 0o644)

	if txt, strict := classScope("HS120"); !strict || strings.Contains(txt, "mode:") || !strings.Contains(txt, "prokaryotes") {
		t.Errorf("HS120 = %q, %v", txt, strict)
	}
	if txt, strict := classScope("DH150"); strict || !strings.Contains(txt, "ethics") {
		t.Errorf("DH150 = %q, %v", txt, strict)
	}
	for _, c := range []string{"SR134", "../x", "hs120", ""} {
		if txt, _ := classScope(c); txt != "" {
			t.Errorf("%q should have no scope", c)
		}
	}
	m := &aiMat{}
	if r := addScope(m, "HS120", "cards"); !strings.Contains(r, "crossed out") || !strings.Contains(r, "Every slide still counts") || len(m.blocks) != 1 {
		t.Errorf("strict cards rule = %q (%d blocks)", r, len(m.blocks))
	}
	if r := addScope(m, "DH150", "cards"); !strings.Contains(r, "guide") {
		t.Errorf("guide rule = %q", r)
	}
	if r := addScope(&aiMat{}, "SR134", "mock"); r != "" {
		t.Errorf("no scope should give no rule, got %q", r)
	}

	// Exam stickers come back as red boxes; other stickers and ink don't
	os.MkdirAll(inkDir(), 0o755)
	os.WriteFile(filepath.Join(inkDir(), "cvtest.jsonl"), []byte(strings.Join([]string{
		`{"o":"a","p":"p3","id":"k1","s":{"t":"stk","c":"exam","w":0,"d":[100,100,50,900,100,50,900,400,50,100,400,50]}}`,
		`{"o":"a","p":"p3","id":"k2","s":{"t":"pen","c":"#000000","w":0.003,"d":[1,1,50,2,2,50]}}`,
		`{"o":"a","p":"p5","id":"k3","s":{"t":"stk","c":"star","w":0,"d":[100,100,50,900,100,50,900,400,50,100,400,50]}}`,
		`{"o":"a","p":"p7","id":"k4","s":{"t":"stk","c":"exam","w":0,"d":[100,100,50,900,100,50,900,400,50,100,400,50]}}`,
		`{"o":"d","p":"p7","id":"k4"}`,
	}, "\n")+"\n"), 0o644)
	st := pageExamStickers("cvtest")
	if len(st) != 1 || len(st["p3"]) != 1 || len(st["p3"][0].D) != 15 || st["p3"][0].T != "pen" {
		t.Errorf("stickers = %+v", st)
	}
}
