// Listen mode: flashcards read out loud with her ElevenLabs voice (Cards tab → 🎧 Listen).
//
// Files in /var/lib/chairside/tts/:
//
//	key            her ElevenLabs API key (0600, never sent back to the app)
//	config.json    {voice, voiceName, noAuto}
//	a/<hash>.mp3   one clip per spoken text (question or answer); hash = voice + model + format + text,
//	               so an edited card or a new voice simply gets a new clip
//	s/<id>.mp3     a listening session: question · pause · answer · gap, for every card, as ONE file
//	               (one file keeps playing on a locked iPhone; the lock-screen ⏭ jumps to the next card)
//
// Audio is made once per card ("Make audio for all cards", then every night at 3 am for new or edited cards).
// The clips stay on the server even after the ElevenLabs plan ends; cards without a clip are read by the
// iPhone voice in the app instead.
//
// API (behind the login):
//
//	GET    /api/tts/status           → {key, voice, voiceName, auto, cards, have, need, credits, making{…}, sub{…}}
//	POST   /api/tts/key {key}        → checks the key with ElevenLabs, saves it, picks her cloned voice if she has one
//	DELETE /api/tts/key
//	GET    /api/tts/voices           → {voices:[{id,name,category}]}
//	POST   /api/tts/voice {id,name}  · POST /api/tts/auto {on}
//	POST   /api/tts/make {ids?}      → starts making the missing clips (all cards when ids is empty)
//	POST   /api/listen/session {cards:[cardId], pause} → {url, dur, items:[{id,t0,ta,t1}], missing:[cardId]}
//	GET    /api/listen/s/<id>.mp3
package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	elModel  = "eleven_multilingual_v2"
	elFormat = "mp3_44100_64"
)

var (
	ttsMu     sync.Mutex
	ttsMaking = ttsJob{}
	ttsSubAt  time.Time
	ttsSub    map[string]any
	ttsIDRe   = regexp.MustCompile(`^[a-f0-9]{16,40}$`)
	clozeRe   = regexp.MustCompile(`(?s)\{\{c(\d+)::(.*?)(?:::(.*?))?\}\}`)
)

type ttsJob struct {
	Running bool   `json:"running"`
	Done    int    `json:"done"`
	Total   int    `json:"total"`
	Err     string `json:"err,omitempty"`
	EndedAt int64  `json:"endedAt,omitempty"`
}

type ttsConf struct {
	Voice     string `json:"voice"`
	VoiceName string `json:"voiceName"`
	NoAuto    bool   `json:"noAuto"`
}

func elBase() string {
	if b := os.Getenv("ELEVEN_BASE_URL"); b != "" {
		return strings.TrimRight(b, "/")
	}
	return "https://api.elevenlabs.io"
}
func ttsDir() string     { return filepath.Join(dataDir, "tts") }
func ttsKeyFile() string { return filepath.Join(ttsDir(), "key") }
func ttsKey() string {
	b, _ := os.ReadFile(ttsKeyFile())
	return strings.TrimSpace(string(b))
}
func ttsLoadConf() ttsConf {
	var c ttsConf
	b, _ := os.ReadFile(filepath.Join(ttsDir(), "config.json"))
	json.Unmarshal(b, &c)
	return c
}
func ttsSaveConf(c ttsConf) {
	os.MkdirAll(ttsDir(), 0o700)
	b, _ := json.MarshalIndent(c, "", "  ")
	tmp := filepath.Join(ttsDir(), "config.json.part")
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, filepath.Join(ttsDir(), "config.json"))
	}
}

/* ---------- what each card says ---------- */

type ttsCard struct {
	ID, Q, A string
}

// speakable: card text → something a voice reads well (symbols to words, line breaks to pauses).
var (
	spBullet = regexp.MustCompile(`(?m)^\s*(?:[-•·*]|\d+[).])\s*`)
	spSpaces = regexp.MustCompile(`[ \t]+`)
	spRepl   = strings.NewReplacer(" · ", ", ", "·", ", ", "→", ", then ", " = ", " is ", " + ", " and ", "&", " and ",
		" vs. ", " versus ", " vs ", " versus ", "e.g.", "for example", "i.e.", "that is", "≥", " at least ", "≤", " at most ",
		"~", "about ", "*", "", "#", "", "_", " ", "“", "\"", "”", "\"", "’", "'")
)

func speakable(s string) string {
	s = strings.ReplaceAll(s, "\r", "")
	s = spBullet.ReplaceAllString(s, "")
	var parts []string
	for _, l := range strings.Split(s, "\n") {
		l = strings.TrimSpace(spRepl.Replace(l))
		if l == "" {
			continue
		}
		if !strings.ContainsAny(l[len(l)-1:], ".!?:;,") {
			l += "."
		}
		parts = append(parts, l)
	}
	return strings.TrimSpace(spSpaces.ReplaceAllString(strings.Join(parts, " "), " "))
}

// cardSpeech: the question and answer a card reads ("" when the card can't be heard: pictures).
func cardSpeech(note map[string]any, ord int) (q, a string) {
	f, b := anyStr(note["f"]), anyStr(note["b"])
	switch anyStr(note["type"]) {
	case "cloze":
		var ans []string
		q = clozeRe.ReplaceAllStringFunc(f, func(m string) string {
			p := clozeRe.FindStringSubmatch(m)
			n := 0
			fmt.Sscan(p[1], &n)
			if n != ord {
				return p[2]
			}
			ans = append(ans, p[2])
			if p[3] != "" {
				return " blank (" + p[3] + ") "
			}
			return " blank "
		})
		a = strings.Join(ans, ", ")
	case "basic", "":
		q, a = f, b
	default: // image / picture cards: nothing to say
		return "", ""
	}
	return speakable(q), speakable(a)
}

func truthy(v any) bool {
	switch x := v.(type) {
	case bool:
		return x
	case float64:
		return x != 0
	case string:
		return x != "" && x != "0"
	}
	return false
}

// ttsCards: the cards she can listen to (ids nil = every active card), in the order asked.
func ttsCards(ids []string) []ttsCard {
	fcMu.Lock()
	defer fcMu.Unlock()
	fcLoad()
	one := func(id string) (ttsCard, bool) {
		o := fcCards[id]
		if o == nil || o.del {
			return ttsCard{}, false
		}
		var c map[string]any
		if json.Unmarshal(o.v, &c) != nil || truthy(c["sus"]) {
			return ttsCard{}, false
		}
		no := fcNotes[anyStr(c["n"])]
		if no == nil || no.del {
			return ttsCard{}, false
		}
		var n map[string]any
		if json.Unmarshal(no.v, &n) != nil || anyStr(n["status"]) == "inbox" {
			return ttsCard{}, false
		}
		ord, _ := c["o"].(float64)
		q, a := cardSpeech(n, int(ord))
		if q == "" || a == "" {
			return ttsCard{}, false
		}
		return ttsCard{id, q, a}, true
	}
	var out []ttsCard
	if ids == nil {
		for id := range fcCards {
			ids = append(ids, id)
		}
		sort.Strings(ids)
	}
	for _, id := range ids {
		if c, ok := one(id); ok {
			out = append(out, c)
		}
	}
	return out
}

func clipHash(voice, text string) string {
	h := sha256.Sum256([]byte(voice + "|" + elModel + "|" + elFormat + "|" + text))
	return hex.EncodeToString(h[:12])
}
func clipPath(voice, text string) string {
	return filepath.Join(ttsDir(), "a", clipHash(voice, text)+".mp3")
}
func haveClip(voice, text string) bool {
	if voice == "" {
		return false
	}
	_, err := os.Stat(clipPath(voice, text))
	return err == nil
}

/* ---------- ElevenLabs ---------- */

var elHTTP = &http.Client{Timeout: 90 * time.Second}

type elError struct {
	status int
	msg    string
	fatal  bool // no point retrying (bad key, no credits, voice gone)
}

func (e *elError) Error() string { return e.msg }

func elDo(method, path string, key string, body any) (*http.Response, error) {
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, elBase()+path, rd)
	if err != nil {
		return nil, err
	}
	req.Header.Set("xi-api-key", key)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return elHTTP.Do(req)
}

// elErr turns an ElevenLabs error answer into a message for her.
func elErr(resp *http.Response) *elError {
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
	var x struct {
		Detail json.RawMessage `json:"detail"`
	}
	json.Unmarshal(b, &x)
	var d struct {
		Status  string `json:"status"`
		Message string `json:"message"`
	}
	if json.Unmarshal(x.Detail, &d) != nil {
		var s string
		json.Unmarshal(x.Detail, &s)
		d.Message = s
	}
	e := &elError{status: resp.StatusCode}
	switch {
	case d.Status == "quota_exceeded":
		e.msg, e.fatal = "Your ElevenLabs credits for this month are used up.", true
	case d.Status == "voice_not_found" || resp.StatusCode == 404:
		e.msg, e.fatal = "ElevenLabs can't find that voice anymore. Pick a voice again.", true
	case d.Status == "missing_permissions":
		e.msg, e.fatal = "This ElevenLabs key isn't allowed to do that. Make a key with Text to Speech and Voices (read) turned on.", true
	case resp.StatusCode == 401 || resp.StatusCode == 403:
		e.msg, e.fatal = "ElevenLabs didn't accept the key.", true
	case resp.StatusCode == 429:
		e.msg = "ElevenLabs is busy (too many requests)."
	case resp.StatusCode >= 500:
		e.msg = "ElevenLabs is having trouble right now."
	default:
		e.msg = "ElevenLabs answered " + resp.Status
		if d.Message != "" {
			e.msg += ": " + clip(d.Message, 200)
		}
		e.fatal = resp.StatusCode == 400 || resp.StatusCode == 422
	}
	return e
}

type elVoice struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Category string `json:"category"`
}

func elVoices(key string) ([]elVoice, error) {
	resp, err := elDo("GET", "/v1/voices", key, nil)
	if err != nil {
		return nil, errors.New("Couldn't reach ElevenLabs from the server. Try again.")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, elErr(resp)
	}
	var x struct {
		Voices []struct {
			VoiceID  string `json:"voice_id"`
			Name     string `json:"name"`
			Category string `json:"category"`
		} `json:"voices"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&x); err != nil {
		return nil, errors.New("ElevenLabs sent something unexpected.")
	}
	out := []elVoice{}
	for _, v := range x.Voices {
		out = append(out, elVoice{v.VoiceID, v.Name, v.Category})
	}
	// her own voices first (cloned, then generated/professional), then the rest by name
	rank := func(c string) int {
		switch c {
		case "cloned":
			return 0
		case "professional", "generated":
			return 1
		}
		return 2
	}
	sort.SliceStable(out, func(i, j int) bool {
		if rank(out[i].Category) != rank(out[j].Category) {
			return rank(out[i].Category) < rank(out[j].Category)
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out, nil
}

// elSpeak makes one clip (retries when ElevenLabs is busy).
func elSpeak(key, voice, text string) ([]byte, error) {
	var last error
	for try := 0; try < 5; try++ {
		if try > 0 {
			time.Sleep(time.Duration(try*try) * 2 * time.Second)
		}
		resp, err := elDo("POST", "/v1/text-to-speech/"+voice+"?output_format="+elFormat, key,
			map[string]any{"text": text, "model_id": elModel})
		if err != nil {
			last = errors.New("Couldn't reach ElevenLabs from the server.")
			continue
		}
		if resp.StatusCode != 200 {
			e := elErr(resp)
			resp.Body.Close()
			if e.fatal {
				return nil, e
			}
			last = e
			continue
		}
		b, err := io.ReadAll(io.LimitReader(resp.Body, 20<<20))
		resp.Body.Close()
		if err != nil {
			last = errors.New("The audio download was cut off.")
			continue
		}
		if fr, _ := mp3Frames(b); len(fr) == 0 {
			return nil, &elError{msg: "ElevenLabs sent audio the server can't read.", fatal: true}
		}
		return b, nil
	}
	return nil, last
}

func elSubscription(key string) map[string]any {
	ttsMu.Lock()
	if time.Since(ttsSubAt) < 5*time.Minute && ttsSub != nil {
		s := ttsSub
		ttsMu.Unlock()
		return s
	}
	ttsMu.Unlock()
	resp, err := elDo("GET", "/v1/user/subscription", key, nil)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil
	}
	var x struct {
		Tier      string  `json:"tier"`
		Used      float64 `json:"character_count"`
		Limit     float64 `json:"character_limit"`
		ResetUnix float64 `json:"next_character_count_reset_unix"`
	}
	if json.NewDecoder(resp.Body).Decode(&x) != nil {
		return nil
	}
	s := map[string]any{"tier": x.Tier, "used": x.Used, "limit": x.Limit, "reset": int64(x.ResetUnix) * 1000}
	ttsMu.Lock()
	ttsSub, ttsSubAt = s, time.Now()
	ttsMu.Unlock()
	return s
}

/* ---------- making clips ---------- */

// ttsMake makes every missing clip for these cards (nil = all), 3 at a time. Only one run at once.
func ttsMake(ids []string) bool {
	key, conf := ttsKey(), ttsLoadConf()
	if key == "" || conf.Voice == "" {
		return false
	}
	ttsMu.Lock()
	if ttsMaking.Running {
		ttsMu.Unlock()
		return true
	}
	ttsMaking = ttsJob{Running: true}
	ttsMu.Unlock()
	go func() {
		todo := map[string]string{} // hash → text
		for _, c := range ttsCards(ids) {
			for _, t := range []string{c.Q, c.A} {
				if !haveClip(conf.Voice, t) {
					todo[clipHash(conf.Voice, t)] = t
				}
			}
		}
		texts := make([]string, 0, len(todo))
		for _, t := range todo {
			texts = append(texts, t)
		}
		ttsMu.Lock()
		ttsMaking.Total = len(texts)
		ttsMu.Unlock()
		os.MkdirAll(filepath.Join(ttsDir(), "a"), 0o700)
		ch := make(chan string)
		var wg sync.WaitGroup
		var stop sync.Once
		quit := make(chan struct{})
		for w := 0; w < 3; w++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for t := range ch {
					b, err := elSpeak(key, conf.Voice, t)
					if err != nil {
						ttsMu.Lock()
						ttsMaking.Err = err.Error()
						ttsMu.Unlock()
						var e *elError
						if errors.As(err, &e) && e.fatal {
							stop.Do(func() { close(quit) })
						}
						continue
					}
					p := clipPath(conf.Voice, t)
					if os.WriteFile(p+".part", b, 0o600) == nil {
						os.Rename(p+".part", p)
					}
					ttsMu.Lock()
					ttsMaking.Done++
					ttsMu.Unlock()
				}
			}()
		}
	feed:
		for _, t := range texts {
			select {
			case ch <- t:
			case <-quit:
				break feed
			}
		}
		close(ch)
		wg.Wait()
		ttsMu.Lock()
		ttsMaking.Running = false
		ttsMaking.EndedAt = time.Now().UnixMilli()
		ttsSubAt = time.Time{} // credits changed
		j := ttsMaking
		ttsMu.Unlock()
		log.Printf("TTS: made %d of %d clips %s", j.Done, j.Total, j.Err)
	}()
	return true
}

// ttsNightly: at 3 am (Toronto) make the clips of new or edited cards.
func ttsNightly() {
	loc, err := time.LoadLocation("America/Toronto")
	if err != nil {
		loc = time.FixedZone("EST", -5*3600)
	}
	last := ""
	for range time.Tick(20 * time.Minute) {
		now := time.Now().In(loc)
		day := now.Format("2006-01-02")
		if now.Hour() != 3 || day == last {
			continue
		}
		last = day
		if c := ttsLoadConf(); !c.NoAuto {
			ttsMake(nil)
		}
	}
}

func ttsStart() {
	os.MkdirAll(filepath.Join(ttsDir(), "a"), 0o700)
	os.MkdirAll(filepath.Join(ttsDir(), "s"), 0o700)
	go ttsNightly()
}

/* ---------- MP3 frames (enough to join clips and add silence) ---------- */

type mp3Info struct {
	size, samples, rate int
}

var (
	mp3BR1 = [16]int{0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0}
	mp3BR2 = [16]int{0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0}
	mp3SR  = [4][3]int{{11025, 12000, 8000}, {}, {22050, 24000, 16000}, {44100, 48000, 32000}}
)

// mp3Header reads a Layer III frame header (ok=false for anything else).
func mp3Header(h []byte) (mp3Info, bool) {
	if len(h) < 4 || h[0] != 0xFF || h[1]&0xE0 != 0xE0 {
		return mp3Info{}, false
	}
	ver, layer := (h[1]>>3)&3, (h[1]>>1)&3
	bri, sri, pad := h[2]>>4, (h[2]>>2)&3, int((h[2]>>1)&1)
	if ver == 1 || layer != 1 || bri == 0 || bri == 15 || sri == 3 {
		return mp3Info{}, false
	}
	sr := mp3SR[ver][sri]
	if ver == 3 {
		return mp3Info{144*mp3BR1[bri]*1000/sr + pad, 1152, sr}, true
	}
	return mp3Info{72*mp3BR2[bri]*1000/sr + pad, 576, sr}, true
}

// mp3Frames splits an MP3 file into its audio frames (ID3 tags and the Xing/Info header frame dropped).
func mp3Frames(b []byte) ([][]byte, error) {
	i := 0
	if len(b) >= 10 && string(b[:3]) == "ID3" {
		sz := int(b[6]&0x7f)<<21 | int(b[7]&0x7f)<<14 | int(b[8]&0x7f)<<7 | int(b[9]&0x7f)
		i = 10 + sz
		if b[5]&0x10 != 0 {
			i += 10
		}
	}
	var out [][]byte
	for i+4 <= len(b) {
		if len(b)-i == 128 && string(b[i:i+3]) == "TAG" { // ID3v1 tag at the end
			break
		}
		inf, ok := mp3Header(b[i:])
		if !ok {
			i++ // not a frame: look for the next sync
			continue
		}
		if i+inf.size > len(b) { // cut-off last frame
			break
		}
		fr := b[i : i+inf.size]
		if len(out) == 0 && isXing(fr) {
			i += inf.size
			continue
		}
		out = append(out, fr)
		i += inf.size
	}
	if len(out) == 0 {
		return nil, errors.New("no audio frames")
	}
	return out, nil
}

func isXing(fr []byte) bool {
	for _, off := range []int{4 + 9, 4 + 17, 4 + 32} {
		if off+4 <= len(fr) {
			s := string(fr[off : off+4])
			if s == "Xing" || s == "Info" {
				return true
			}
		}
	}
	return len(fr) >= 40 && string(fr[36:40]) == "VBRI"
}

// silence: frames of silence in the same format as ref (all-zero side info = nothing to decode).
// Padding is spread like an encoder does, so the bytes per second match the bitrate exactly.
type silencer struct {
	hdr  [4]byte
	base int // frame size without padding
	rem  int // (bitrate*coef*1000) % rate
	rate int
	acc  int
	spf  int
}

func newSilencer(ref []byte) silencer {
	var s silencer
	copy(s.hdr[:], ref[:4])
	s.hdr[1] |= 1         // no CRC
	s.hdr[2] &^= 0x02 | 1 // padding off, private bit off
	inf, _ := mp3Header(s.hdr[:])
	ver, bri := (s.hdr[1]>>3)&3, s.hdr[2]>>4
	coef, br := 144, mp3BR1[bri]
	if ver != 3 {
		coef, br = 72, mp3BR2[bri]
	}
	s.base, s.rate, s.spf = inf.size, inf.rate, inf.samples
	s.rem = (coef * br * 1000) % inf.rate
	return s
}

func (s *silencer) frames(sec float64) [][]byte {
	n := int(sec*float64(s.rate)/float64(s.spf) + 0.5)
	out := make([][]byte, 0, n)
	for k := 0; k < n; k++ {
		s.acc += s.rem
		size, h := s.base, s.hdr
		if s.acc >= s.rate {
			s.acc -= s.rate
			size++
			h[2] |= 0x02
		}
		fr := make([]byte, size)
		copy(fr, h[:])
		out = append(out, fr)
	}
	return out
}

/* ---------- listening sessions ---------- */

type listenItem struct {
	ID string  `json:"id"`
	T0 float64 `json:"t0"` // question starts
	TA float64 `json:"ta"` // answer starts
	T1 float64 `json:"t1"` // next card starts
}

// buildSession joins the clips: 0.6 s lead-in, then per card: question · pause · answer · 2 s.
// Cards without both clips are returned as missing.
func buildSession(cards []ttsCard, voice string, pause float64, w io.Writer) (items []listenItem, missing []string, dur float64, err error) {
	var sil *silencer
	frames, samples, rate := 0, 0, 0
	t := func() float64 {
		if rate == 0 {
			return 0
		}
		return float64(samples) / float64(rate)
	}
	put := func(frs [][]byte) error {
		for _, f := range frs {
			if _, err := w.Write(f); err != nil {
				return err
			}
			inf, _ := mp3Header(f)
			samples += inf.samples
			frames++
		}
		return nil
	}
	load := func(text string) [][]byte {
		if voice == "" {
			return nil
		}
		b, err := os.ReadFile(clipPath(voice, text))
		if err != nil {
			return nil
		}
		fr, _ := mp3Frames(b)
		return fr
	}
	for _, c := range cards {
		q, a := load(c.Q), load(c.A)
		if q == nil || a == nil {
			missing = append(missing, c.ID)
			continue
		}
		if sil == nil {
			s := newSilencer(q[0])
			sil, rate = &s, s.rate
			if err = put(sil.frames(0.6)); err != nil {
				return
			}
		}
		it := listenItem{ID: c.ID, T0: t()}
		if err = put(q); err != nil {
			return
		}
		if err = put(sil.frames(pause)); err != nil {
			return
		}
		it.TA = t()
		if err = put(a); err != nil {
			return
		}
		if err = put(sil.frames(2)); err != nil {
			return
		}
		it.T1 = t()
		items = append(items, it)
	}
	return items, missing, t(), nil
}

/* ---------- HTTP ---------- */

func handleTTSStatus(w http.ResponseWriter, r *http.Request) {
	key, conf := ttsKey(), ttsLoadConf()
	cards := ttsCards(nil)
	have, credits := 0, 0
	seen := map[string]bool{}
	for _, c := range cards {
		ok := true
		for _, t := range []string{c.Q, c.A} {
			if !haveClip(conf.Voice, t) {
				ok = false
				if h := clipHash(conf.Voice, t); !seen[h] {
					seen[h] = true
					credits += len([]rune(t))
				}
			}
		}
		if ok {
			have++
		}
	}
	ttsMu.Lock()
	j := ttsMaking
	ttsMu.Unlock()
	out := map[string]any{"key": key != "", "voice": conf.Voice, "voiceName": conf.VoiceName, "auto": !conf.NoAuto,
		"cards": len(cards), "have": have, "need": len(cards) - have, "credits": credits, "making": j, "model": elModel}
	if key != "" && r.URL.Query().Get("sub") == "1" {
		out["sub"] = elSubscription(key)
	}
	writeJSON(w, out)
}

func handleTTSKey(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		var body struct {
			Key string `json:"key"`
		}
		json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body)
		k := strings.TrimSpace(body.Key)
		if len(k) < 20 || len(k) > 200 || strings.ContainsAny(k, " \n\t\"") {
			writeJSON(w, map[string]any{"ok": false, "error": "That doesn't look like an ElevenLabs API key (it usually starts with sk_)."})
			return
		}
		vs, err := elVoices(k)
		if err != nil {
			writeJSON(w, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		os.MkdirAll(ttsDir(), 0o700)
		if os.WriteFile(ttsKeyFile()+".part", []byte(k+"\n"), 0o600) != nil || os.Rename(ttsKeyFile()+".part", ttsKeyFile()) != nil {
			writeJSON(w, map[string]any{"ok": false, "error": "Couldn't save the key on the server."})
			return
		}
		conf := ttsLoadConf()
		if conf.Voice == "" { // her cloned voice, if she has exactly one
			var cl []elVoice
			for _, v := range vs {
				if v.Category == "cloned" {
					cl = append(cl, v)
				}
			}
			if len(cl) == 1 {
				conf.Voice, conf.VoiceName = cl[0].ID, cl[0].Name
				ttsSaveConf(conf)
			}
		}
		ttsMu.Lock()
		ttsSubAt = time.Time{}
		ttsMu.Unlock()
		log.Println("TTS: key saved")
		writeJSON(w, map[string]any{"ok": true, "voices": vs, "voice": conf.Voice, "voiceName": conf.VoiceName})
	case http.MethodDelete:
		os.Remove(ttsKeyFile())
		log.Println("TTS: key removed")
		writeJSON(w, map[string]any{"ok": true})
	default:
		http.Error(w, "method", 405)
	}
}

func handleTTSVoices(w http.ResponseWriter, r *http.Request) {
	key := ttsKey()
	if key == "" {
		writeJSON(w, map[string]any{"ok": false, "error": "Add your ElevenLabs key first."})
		return
	}
	vs, err := elVoices(key)
	if err != nil {
		writeJSON(w, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "voices": vs})
}

func handleTTSVoice(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	var body struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body)
	if !regexp.MustCompile(`^[A-Za-z0-9]{8,40}$`).MatchString(body.ID) {
		http.Error(w, "bad voice", 400)
		return
	}
	c := ttsLoadConf()
	c.Voice, c.VoiceName = body.ID, clip(body.Name, 80)
	ttsSaveConf(c)
	writeJSON(w, map[string]any{"ok": true})
}

func handleTTSAuto(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	var body struct {
		On bool `json:"on"`
	}
	json.NewDecoder(io.LimitReader(r.Body, 512)).Decode(&body)
	c := ttsLoadConf()
	c.NoAuto = !body.On
	ttsSaveConf(c)
	writeJSON(w, map[string]any{"ok": true})
}

func readIDs(r *http.Request) ([]string, map[string]any, error) {
	var body map[string]any
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		return nil, nil, err
	}
	var ids []string
	for _, v := range listOf(body["cards"]) {
		if s := anyStr(v); fcIDRe.MatchString(s) {
			ids = append(ids, s)
		}
	}
	return ids, body, nil
}

func handleTTSMake(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	ids, _, err := readIDs(r)
	if err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	if len(ids) == 0 {
		ids = nil
	}
	if ttsKey() == "" || ttsLoadConf().Voice == "" {
		writeJSON(w, map[string]any{"ok": false, "error": "Add your ElevenLabs key and pick a voice first."})
		return
	}
	ttsMake(ids)
	writeJSON(w, map[string]any{"ok": true})
}

func handleListenSession(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	ids, body, err := readIDs(r)
	if err != nil || len(ids) == 0 {
		http.Error(w, "no cards", 400)
		return
	}
	if len(ids) > 200 {
		ids = ids[:200]
	}
	pause, _ := body["pause"].(float64)
	if pause < 2 || pause > 20 {
		pause = 8
	}
	cards := ttsCards(ids)
	dir := filepath.Join(ttsDir(), "s")
	os.MkdirAll(dir, 0o700)
	buf := make([]byte, 8)
	rand.Read(buf)
	id := hex.EncodeToString(buf)
	f, err := os.Create(filepath.Join(dir, id+".mp3.part"))
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	items, missing, dur, err := buildSession(cards, ttsLoadConf().Voice, pause, f)
	f.Close()
	if err != nil {
		os.Remove(f.Name())
		http.Error(w, err.Error(), 500)
		return
	}
	// cards that can't be heard at all (pictures) are neither played nor missing
	speak := map[string][2]string{}
	for _, c := range cards {
		speak[c.ID] = [2]string{c.Q, c.A}
	}
	miss := []map[string]string{}
	for _, m := range missing {
		miss = append(miss, map[string]string{"id": m, "q": speak[m][0], "a": speak[m][1]})
	}
	if len(items) == 0 {
		os.Remove(f.Name())
		writeJSON(w, map[string]any{"ok": true, "items": []listenItem{}, "missing": miss})
		return
	}
	os.Rename(f.Name(), filepath.Join(dir, id+".mp3"))
	ttsPruneSessions(dir)
	writeJSON(w, map[string]any{"ok": true, "url": "/api/listen/s/" + id + ".mp3", "dur": dur, "items": items, "missing": miss})
}

// keep the 6 newest sessions
func ttsPruneSessions(dir string) {
	ents, _ := os.ReadDir(dir)
	type fi struct {
		name string
		t    time.Time
	}
	var l []fi
	for _, e := range ents {
		if inf, err := e.Info(); err == nil {
			l = append(l, fi{e.Name(), inf.ModTime()})
		}
	}
	sort.Slice(l, func(i, j int) bool { return l[i].t.After(l[j].t) })
	for k := 6; k < len(l); k++ {
		os.Remove(filepath.Join(dir, l[k].name))
	}
}

func serveListen(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/listen/s/"), ".mp3")
	if !ttsIDRe.MatchString(name) {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(filepath.Join(ttsDir(), "s", name+".mp3"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	fi, _ := f.Stat()
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeContent(w, r, "", fi.ModTime(), f)
}

// silence.mp3: one second of silence, played on the first tap so the iPhone lets the page play audio later.
func serveSilence(w http.ResponseWriter, r *http.Request) {
	s := newSilencer([]byte{0xFF, 0xFB, 0x50, 0xC4}) // MPEG-1 Layer III, 64 kbps, 44.1 kHz, mono
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Cache-Control", "private, max-age=31536000")
	for _, f := range s.frames(1) {
		w.Write(f)
	}
}
