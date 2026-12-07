package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestCardSpeech(t *testing.T) {
	q, a := cardSpeech(map[string]any{"type": "basic", "f": "Inter vs intra?", "b": "Inter = different professions\nIntra = same · RDH + RDH"}, 0)
	if q != "Inter versus intra?" || a != "Inter is different professions. Intra is same, RDH and RDH." {
		t.Fatalf("basic: %q / %q", q, a)
	}
	q, a = cardSpeech(map[string]any{"type": "cloze", "f": "Self-regulated in {{c1::1994}}, self-initiation in {{c2::2007::year}}"}, 2)
	if q != "Self-regulated in 1994, self-initiation in blank (year)." || a != "2007." {
		t.Fatalf("cloze: %q / %q", q, a)
	}
	if q, _ := cardSpeech(map[string]any{"type": "occl", "f": "x"}, 1); q != "" {
		t.Fatal("picture cards are not spoken")
	}
}

// a fake ElevenLabs clip: ID3 tag + Xing frame + n frames of (silent) audio
func fakeClip(n int) []byte {
	s := newSilencer([]byte{0xFF, 0xFB, 0x50, 0xC4})
	var b bytes.Buffer
	b.Write([]byte{'I', 'D', '3', 4, 0, 0, 0, 0, 0, 3, 1, 2, 3})
	x := s.frames(0.03)[0]
	x = append([]byte{}, x...)
	copy(x[4+17:], "Xing")
	b.Write(x)
	for _, f := range s.frames(float64(n) * 1152 / 44100) {
		b.Write(f)
	}
	return b.Bytes()
}

func TestSession(t *testing.T) {
	dataDir = t.TempDir()
	os.MkdirAll(filepath.Join(ttsDir(), "a"), 0o700)
	if fr, err := mp3Frames(fakeClip(40)); err != nil || len(fr) != 40 {
		t.Fatalf("frames: %d %v", len(fr), err)
	}
	cards := []ttsCard{{"c1", "Q one.", "A one."}, {"c2", "Q two.", "A two."}, {"c3", "no clip", "x"}}
	for _, c := range cards[:2] {
		os.WriteFile(clipPath("v1", c.Q), fakeClip(100), 0o600)
		os.WriteFile(clipPath("v1", c.A), fakeClip(50), 0o600)
	}
	var out bytes.Buffer
	items, missing, dur, err := buildSession(cards, "v1", 8, &out)
	if err != nil || len(items) != 2 || len(missing) != 1 || missing[0] != "c3" {
		t.Fatalf("items %v missing %v err %v", items, missing, err)
	}
	fr, _ := mp3Frames(out.Bytes())
	got := float64(len(fr)) * 1152 / 44100
	if d := got - dur; d > 0.001 || d < -0.001 {
		t.Fatalf("duration %v vs frames %v", dur, got)
	}
	// constant bitrate: bytes per second must match 64 kbps closely (players map time to bytes this way)
	if bps := float64(out.Len()) / dur; bps < 7990 || bps > 8010 {
		t.Fatalf("bytes per second %v", bps)
	}
	if !(items[0].T0 > 0.5 && items[0].TA-items[0].T0 > 8 && items[1].T0 == items[0].T1) {
		t.Fatalf("timings %+v", items)
	}
}
