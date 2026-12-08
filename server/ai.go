// ai.go: Claude features (Anthropic API, her own key).
//   - cards: flashcards from one lecture + everything she wrote on it + her reading highlights
//   - blank: checks a blank-page session (her handwriting) against the lecture, lists what she missed, proposes cards
//   - mock:  a multiple-choice mock exam from chosen lectures + readings, in the same shape as app/mock-data.js
//
// Her handwriting is sent as pictures: each page she wrote on is drawn (slide or book page + her ink) as a JPEG.
// Jobs run one at a time in the background; each job is a doc data/users/local/ai/<id> the app watches.
// The key lives in <data>/ai/key (0600) and is never sent back to the app or logged.
package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

const (
	aiModel    = "claude-opus-5-5"
	aiPriceIn  = 4.0  // $ per million input tokens (Opus 5.5)
	aiPriceOut = 20.0 // $ per million output tokens
	aiDocPre   = "data/users/local/ai/"
)

var (
	aiMu     sync.Mutex
	aiQueue  = make(chan string, 50)
	aiParams = map[string]map[string]any{} // job id -> what the app sent (kept out of db.json: it can be long)
	nbIDRe   = regexp.MustCompile(`^[A-Za-z0-9]{3,40}$`)
)

func aiDir() string     { return filepath.Join(dataDir, "ai") }
func aiKeyFile() string { return filepath.Join(aiDir(), "key") }
func aiKey() string {
	b, _ := os.ReadFile(aiKeyFile())
	return strings.TrimSpace(string(b))
}
func aiClient(key string) anthropic.Client {
	return anthropic.NewClient(option.WithAPIKey(key), option.WithMaxRetries(3))
}

func aiStart() {
	os.MkdirAll(aiDir(), 0o700)
	// jobs cut off by a restart are marked failed so the app doesn't wait forever
	mu.Lock()
	for k, v := range db {
		if strings.HasPrefix(k, aiDocPre) && (v["status"] == "running" || v["status"] == "waiting") {
			v["status"] = "failed"
			v["error"] = "The server restarted. Try again."
		}
	}
	ver++
	persist()
	mu.Unlock()
	go func() {
		for id := range aiQueue {
			aiRun(id)
		}
	}()
}

/* ---------- small db helpers ---------- */
func docGet(p string) map[string]any {
	mu.Lock()
	defer mu.Unlock()
	d := db[p]
	if d == nil {
		return nil
	}
	c := make(map[string]any, len(d))
	for k, v := range d {
		c[k] = v
	}
	return c
}
func docPatch(p string, patch map[string]any) {
	mu.Lock()
	d := db[p]
	if d == nil {
		d = map[string]any{}
		db[p] = d
	}
	for k, v := range patch {
		d[k] = v
	}
	ver++
	persist()
	mu.Unlock()
}
func anyStr(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	}
	return ""
}

/* ---------- HTTP ---------- */

// GET /api/ai/status → {key, model, month:{usd,runs}}; POST {key} saves a key (checked first); DELETE removes it.
func handleAIKey(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		usd, runs := aiMonth()
		writeJSON(w, map[string]any{"key": aiKey() != "", "model": aiModel, "month": map[string]any{"usd": usd, "runs": runs}})
	case http.MethodPost:
		var body struct {
			Key string `json:"key"`
		}
		json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body)
		k := strings.TrimSpace(body.Key)
		if !strings.HasPrefix(k, "sk-ant-") || len(k) < 30 || strings.ContainsAny(k, " \n\t") {
			writeJSON(w, map[string]any{"ok": false, "error": "That doesn’t look like an API key (it starts with sk-ant-)."})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
		defer cancel()
		c := aiClient(k)
		if _, err := c.Models.Get(ctx, aiModel, anthropic.ModelGetParams{}); err != nil {
			msg := "Anthropic didn’t accept this key."
			var ae *anthropic.Error
			if errorsAs(err, &ae) && ae.StatusCode >= 500 {
				msg = "Anthropic is having trouble right now. Try again in a minute."
			} else if !errorsAs(err, &ae) {
				msg = "Couldn’t reach Anthropic from the server. Try again."
			}
			writeJSON(w, map[string]any{"ok": false, "error": msg})
			return
		}
		os.MkdirAll(aiDir(), 0o700)
		if err := os.WriteFile(aiKeyFile()+".part", []byte(k+"\n"), 0o600); err != nil || os.Rename(aiKeyFile()+".part", aiKeyFile()) != nil {
			writeJSON(w, map[string]any{"ok": false, "error": "Couldn’t save the key on the server."})
			return
		}
		log.Println("AI: key saved")
		writeJSON(w, map[string]any{"ok": true})
	case http.MethodDelete:
		os.Remove(aiKeyFile())
		log.Println("AI: key removed")
		writeJSON(w, map[string]any{"ok": true})
	default:
		http.Error(w, "method", 405)
	}
}

// POST /api/ai/run {kind:"cards"|"blank"|"mock", ...} → {id}. The job doc data/users/local/ai/<id> carries progress and the result.
func handleAIRun(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	if aiKey() == "" {
		writeJSON(w, map[string]any{"ok": false, "error": "Add your Claude API key in Settings first."})
		return
	}
	var p map[string]any
	if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&p); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	kind := anyStr(p["kind"])
	if kind != "cards" && kind != "blank" && kind != "mock" && kind != "pic" {
		http.Error(w, "bad kind", 400)
		return
	}
	id := strings.ToLower(strconv.FormatInt(time.Now().UnixMilli(), 36) + strconv.FormatInt(int64(time.Now().Nanosecond()%46656), 36))
	doc := map[string]any{"kind": kind, "status": "waiting", "step": "Waiting for the job before it…", "createdAt": time.Now().UnixMilli(),
		"p": map[string]any{"nb": p["nb"], "lec": p["lec"], "bp": p["bp"], "lecs": p["lecs"], "n": p["n"]}}
	for _, k := range []string{"code", "nb", "bp", "title"} {
		if v, ok := p[k]; ok {
			doc[k] = v
		}
	}
	mu.Lock()
	aiParams[id] = p
	db[aiDocPre+id] = doc
	ver++
	persist()
	mu.Unlock()
	select {
	case aiQueue <- id:
	default:
		docPatch(aiDocPre+id, map[string]any{"status": "failed", "error": "Too many jobs waiting. Try again later."})
	}
	writeJSON(w, map[string]any{"ok": true, "id": id})
}

/* ---------- running a job ---------- */

func aiRun(id string) {
	path := aiDocPre + id
	d := docGet(path)
	if d == nil {
		return
	}
	step := func(s string) { docPatch(path, map[string]any{"status": "running", "step": s}) }
	fail := func(msg string) {
		log.Printf("AI job %s failed: %s", id, msg)
		docPatch(path, map[string]any{"status": "failed", "error": msg, "endedAt": time.Now().UnixMilli()})
	}
	defer func() {
		if e := recover(); e != nil {
			fail(fmt.Sprint("Something broke on the server: ", e))
		}
	}()
	mu.Lock()
	p := aiParams[id]
	delete(aiParams, id)
	mu.Unlock()
	if p == nil {
		fail("Lost the job details. Try again.")
		return
	}
	kind := anyStr(d["kind"])
	step("Gathering your slides and notes…")
	if kind == "pic" {
		out, cost, err := aiPicRun(p, step)
		if err != nil {
			fail(err.Error())
			return
		}
		docPatch(path, map[string]any{"status": "done", "result": out, "usd": math.Round(cost*1000) / 1000, "endedAt": time.Now().UnixMilli(), "step": ""})
		log.Printf("AI job %s (pic) done, $%.3f", id, cost)
		return
	}
	var (
		blocks []anthropic.BetaContentBlockParamUnion
		sys    string
		schema string
		effort anthropic.BetaOutputConfigEffort
		err    error
	)
	switch kind {
	case "cards":
		blocks, sys, schema, err = aiCardsInput(p)
		effort = anthropic.BetaOutputConfigEffortMedium
	case "blank":
		blocks, sys, schema, err = aiBlankInput(p)
		effort = anthropic.BetaOutputConfigEffortHigh
	case "mock":
		blocks, sys, schema, err = aiMockInput(p)
		effort = anthropic.BetaOutputConfigEffortHigh
	}
	if err != nil {
		fail(err.Error())
		return
	}
	step("Claude is reading your notes and writing…")
	out, cost, err := aiCall(sys, blocks, schema, effort, func(n int) {
		if n > 0 {
			docPatch(path, map[string]any{"step": fmt.Sprintf("Claude is writing… (%d characters so far)", n)})
		}
	})
	if err != nil {
		fail(err.Error())
		return
	}
	docPatch(path, map[string]any{"status": "done", "result": out, "usd": math.Round(cost*1000) / 1000, "endedAt": time.Now().UnixMilli(), "step": ""})
	log.Printf("AI job %s (%s) done, $%.3f", id, kind, cost)
}

// aiCall sends one request (streamed, so long answers don't time out) and returns the parsed JSON answer and its cost.
func aiCall(sys string, blocks []anthropic.BetaContentBlockParamUnion, schema string, effort anthropic.BetaOutputConfigEffort, progress func(int)) (any, float64, error) {
	key := aiKey()
	if key == "" {
		return nil, 0, fmt.Errorf("No Claude API key on the server. Add it in Settings.")
	}
	aiMu.Lock()
	defer aiMu.Unlock()
	c := aiClient(key)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	defer cancel()
	params := anthropic.BetaMessageNewParams{
		Model:     aiModel,
		MaxTokens: 48000,
		System:    []anthropic.BetaTextBlockParam{{Text: sys}},
		Messages:  []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(blocks...)},
		OutputConfig: anthropic.BetaOutputConfigParam{
			Effort: effort,
			Format: anthropic.BetaJSONOutputFormatParam{Schema: json.RawMessage(schema)},
		},
		// if a safety check declines the request, Anthropic retries it on another model inside the same call
		Fallbacks: anthropic.BetaFallbacksParamOfDefault(),
		Betas:     []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
	}
	stream := c.Beta.Messages.NewStreaming(ctx, params)
	msg := anthropic.BetaMessage{}
	chars, last := 0, time.Now()
	for stream.Next() {
		ev := stream.Current()
		msg.Accumulate(ev)
		if ev.Type == "content_block_delta" && ev.Delta.Type == "text_delta" {
			chars += len(ev.Delta.Text)
			if time.Since(last) > 8*time.Second {
				last = time.Now()
				progress(chars)
			}
		}
	}
	if err := stream.Err(); err != nil {
		return nil, 0, aiErr(err)
	}
	u := msg.Usage
	in := u.InputTokens + u.CacheCreationInputTokens + u.CacheReadInputTokens
	cost := float64(in)*aiPriceIn/1e6 + float64(u.OutputTokens)*aiPriceOut/1e6
	aiLogUsage(string(msg.Model), in, u.OutputTokens, cost)
	switch msg.StopReason {
	case "refusal":
		return nil, cost, fmt.Errorf("Claude declined this request. Try different material.")
	case "max_tokens":
		return nil, cost, fmt.Errorf("Claude's answer was too long and got cut off. Try fewer lectures or questions.")
	}
	var text strings.Builder
	for _, b := range msg.Content {
		if b.Type == "text" {
			text.WriteString(b.Text)
		}
	}
	var out any
	if err := json.Unmarshal([]byte(text.String()), &out); err != nil {
		return nil, cost, fmt.Errorf("Claude's answer came back garbled. Try again.")
	}
	return out, cost, nil
}

// aiErr turns an Anthropic error into a short sentence for her.
func aiErr(err error) error {
	var ae *anthropic.Error
	if errorsAs(err, &ae) {
		switch {
		case ae.StatusCode == 401:
			return fmt.Errorf("Anthropic refused the API key (deleted or expired?). Add a new one in Settings.")
		case ae.StatusCode == 402 || strings.Contains(strings.ToLower(ae.Error()), "credit"):
			return fmt.Errorf("Your Anthropic account is out of credit. Add some at console.anthropic.com.")
		case ae.StatusCode == 429:
			return fmt.Errorf("Anthropic says too many requests right now. Try again in a minute.")
		case ae.StatusCode == 413 || ae.StatusCode == 400 && strings.Contains(ae.Error(), "too long"):
			return fmt.Errorf("That's too much material for one request. Pick fewer lectures.")
		case ae.StatusCode >= 500:
			return fmt.Errorf("Anthropic is having trouble right now. Try again in a few minutes.")
		}
		return fmt.Errorf("Anthropic said no (%d).", ae.StatusCode)
	}
	return fmt.Errorf("Lost the connection to Anthropic. Try again.")
}

func aiLogUsage(model string, in, out int64, cost float64) {
	f, err := os.OpenFile(filepath.Join(aiDir(), "usage.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	b, _ := json.Marshal(map[string]any{"t": time.Now().Unix(), "model": model, "in": in, "out": out, "usd": cost})
	f.Write(append(b, '\n'))
}

// aiMonth: dollars spent and runs made this calendar month.
func aiMonth() (float64, int) {
	b, _ := os.ReadFile(filepath.Join(aiDir(), "usage.jsonl"))
	now := time.Now()
	start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location()).Unix()
	usd, n := 0.0, 0
	for _, ln := range bytes.Split(b, []byte("\n")) {
		var x struct {
			T   int64   `json:"t"`
			USD float64 `json:"usd"`
		}
		if json.Unmarshal(ln, &x) == nil && x.T >= start {
			usd += x.USD
			n++
		}
	}
	return math.Round(usd*100) / 100, n
}

/* ---------- material: lectures, readings, blank pages ---------- */

type aiMat struct {
	blocks []anthropic.BetaContentBlockParamUnion
	images int
}

func (m *aiMat) text(s string) { m.blocks = append(m.blocks, anthropic.NewBetaTextBlock(s)) }
func (m *aiMat) img(label string, jpg []byte) {
	m.text(label)
	m.blocks = append(m.blocks, anthropic.NewBetaImageBlock(anthropic.BetaBase64ImageSourceParam{
		Data: b64(jpg), MediaType: anthropic.BetaBase64ImageSourceMediaTypeImageJPEG}))
	m.images++
}

// nbInfo: the notebook doc of a lecture/PDF/notebook (a Canvas lecture never opened has none yet: built from the lecture list).
func nbInfo(id string) (title, code, blob string, doc map[string]any) {
	doc = docGet("data/users/local/nb/" + id)
	if doc == nil && strings.HasPrefix(id, "cv") {
		if lec := docGet(lecturesDoc); lec != nil {
			if fs, ok := lec["files"].(map[string]any); ok {
				if f, ok := fs[id[2:]].(map[string]any); ok {
					return lecTitle(anyStr(f["name"])), anyStr(f["code"]), anyStr(f["blob"]), map[string]any{}
				}
			}
		}
		return "", "", "", nil
	}
	if doc == nil {
		return "", "", "", nil
	}
	return anyStr(doc["title"]), anyStr(doc["code"]), anyStr(doc["blob"]), doc
}

var extRe = regexp.MustCompile(`(?i)\.(pdf|pptx?|docx?)$`)

func lecTitle(n string) string {
	return strings.TrimSpace(strings.ReplaceAll(extRe.ReplaceAllString(n, ""), "_", " "))
}

// pdfText: the text of every page (from the saved slide text when there is one).
func pdfText(blob string) []string {
	if b, err := os.ReadFile(filepath.Join(blobDir, blob+"x")); err == nil {
		var x struct {
			Pages []string `json:"pages"`
		}
		if json.Unmarshal(b, &x) == nil && len(x.Pages) > 0 {
			return x.Pages
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "pdftotext", "-enc", "UTF-8", filepath.Join(blobDir, blob), "-").Output()
	if err != nil {
		return nil
	}
	pages := strings.Split(string(out), "\f")
	if n := len(pages); n > 1 && strings.TrimSpace(pages[n-1]) == "" {
		pages = pages[:n-1]
	}
	for i, p := range pages {
		pages[i] = strings.TrimSpace(spaceRe.ReplaceAllString(p, " "))
	}
	return pages
}

// pdfPage renders one page of a PDF blob, width w pixels.
func pdfPage(blob string, n, w int) (*image.RGBA, error) {
	tmp, err := os.MkdirTemp(filepath.Join(dataDir, "convert"), "ai")
	if err != nil {
		os.MkdirAll(filepath.Join(dataDir, "convert"), 0o700)
		if tmp, err = os.MkdirTemp(filepath.Join(dataDir, "convert"), "ai"); err != nil {
			return nil, err
		}
	}
	defer os.RemoveAll(tmp)
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	out := filepath.Join(tmp, "p")
	if err := exec.CommandContext(ctx, "pdftoppm", "-jpeg", "-jpegopt", "quality=85", "-f", strconv.Itoa(n), "-l", strconv.Itoa(n),
		"-scale-to-x", strconv.Itoa(w), "-scale-to-y", "-1", "-singlefile", filepath.Join(blobDir, blob), out).Run(); err != nil {
		return nil, err
	}
	f, err := os.Open(out + ".jpg")
	if err != nil {
		return nil, err
	}
	defer f.Close()
	src, _, err := image.Decode(f)
	if err != nil {
		return nil, err
	}
	dst := image.NewRGBA(src.Bounds())
	draw.Draw(dst, dst.Bounds(), src, src.Bounds().Min, draw.Src)
	return dst, nil
}

func whitePage(w int, aspect float64) *image.RGBA {
	if aspect <= 0.2 || aspect > 5 {
		aspect = 1.294
	}
	im := image.NewRGBA(image.Rect(0, 0, w, int(float64(w)*aspect)))
	draw.Draw(im, im.Bounds(), image.White, image.Point{}, draw.Src)
	return im
}

func toJPEG(im image.Image) []byte {
	var buf bytes.Buffer
	jpeg.Encode(&buf, im, &jpeg.Options{Quality: 78})
	return buf.Bytes()
}

type inkStroke struct {
	T string    `json:"t"`
	C string    `json:"c"`
	W float64   `json:"w"`
	D []float64 `json:"d"`
}

// pageStrokes: her strokes per page of a notebook, in drawing order.
func pageStrokes(nb string) map[string][]inkStroke {
	pages, keys, _ := inkRead(nb)
	out := map[string][]inkStroke{}
	for _, k := range keys {
		i := strings.IndexByte(k, 0)
		p, id := k[:i], k[i+1:]
		var s inkStroke
		if json.Unmarshal(pages[p][id], &s) == nil && len(s.D) >= 3 && s.T != "stk" && s.T != "washi" {
			out[p] = append(out[p], s)
		}
	}
	return out
}

// pageExamStickers: her "Exam" stickers per page, as red box outlines in the same units as strokes.
func pageExamStickers(nb string) map[string][]inkStroke {
	pages, keys, _ := inkRead(nb)
	out := map[string][]inkStroke{}
	for _, k := range keys {
		i := strings.IndexByte(k, 0)
		p, id := k[:i], k[i+1:]
		var s inkStroke
		if json.Unmarshal(pages[p][id], &s) == nil && s.T == "stk" && s.C == "exam" && len(s.D) >= 12 {
			d := append(append([]float64{}, s.D[:12]...), s.D[0], s.D[1], s.D[2])
			out[p] = append(out[p], inkStroke{T: "pen", C: "#E11D48", W: 0.006, D: d})
		}
	}
	return out
}

var hlLetter = map[string]string{"y": "#FFE45C", "g": "#86E0A2", "p": "#FF9EC4", "b": "#8CC8FF"}

func parseHex(c string) color.RGBA {
	if v, ok := hlLetter[c]; ok {
		c = v
	}
	c = strings.TrimPrefix(c, "#")
	if len(c) != 6 {
		return color.RGBA{31, 42, 68, 255}
	}
	n, _ := strconv.ParseUint(c, 16, 32)
	return color.RGBA{uint8(n >> 16), uint8(n >> 8), uint8(n), 255}
}

// drawInk paints strokes (coordinates: 0..10000 across the page width) onto im. Plain round-tipped lines are enough
// for Claude to read her writing; highlighter is see-through like on the iPad.
func drawInk(im *image.RGBA, strokes []inkStroke) {
	b := im.Bounds()
	W, H := b.Dx(), b.Dy()
	K := float64(W) / 10000
	cov := make([]float32, W*H)
	for _, s := range strokes {
		hl := s.T == "hl"
		col := parseHex(s.C)
		alpha := float32(1)
		if hl {
			alpha = 0.42
		}
		w := s.W
		if w <= 0 {
			w = 0.002
		}
		r := math.Max(0.9, w*float64(W)/2)
		if !hl {
			r = math.Max(1.1, r*1.15) // a touch bolder so thin pen stays readable at this size
		}
		x0, y0, x1, y1 := W, H, 0, 0
		stamp := func(cx, cy float64) {
			ax, ay := int(cx-r-1), int(cy-r-1)
			bx, by := int(cx+r+2), int(cy+r+2)
			if ax < 0 {
				ax = 0
			}
			if ay < 0 {
				ay = 0
			}
			if bx > W {
				bx = W
			}
			if by > H {
				by = H
			}
			for y := ay; y < by; y++ {
				for x := ax; x < bx; x++ {
					d := math.Hypot(float64(x)+0.5-cx, float64(y)+0.5-cy)
					c := float32(r + 0.5 - d)
					if c <= 0 {
						continue
					}
					if c > 1 {
						c = 1
					}
					if i := y*W + x; c > cov[i] {
						cov[i] = c
					}
				}
			}
			if ax < x0 {
				x0 = ax
			}
			if ay < y0 {
				y0 = ay
			}
			if bx > x1 {
				x1 = bx
			}
			if by > y1 {
				y1 = by
			}
		}
		n := len(s.D) / 3
		px, py := s.D[0]*K, s.D[1]*K
		stamp(px, py)
		for j := 1; j < n; j++ {
			qx, qy := s.D[j*3]*K, s.D[j*3+1]*K
			dist := math.Hypot(qx-px, qy-py)
			steps := int(dist/math.Max(0.5, r*0.5)) + 1
			for k := 1; k <= steps; k++ {
				t := float64(k) / float64(steps)
				stamp(px+(qx-px)*t, py+(qy-py)*t)
			}
			px, py = qx, qy
		}
		// paint this stroke, then clear its coverage for the next one
		for y := y0; y < y1; y++ {
			for x := x0; x < x1; x++ {
				i := y*W + x
				c := cov[i]
				if c == 0 {
					continue
				}
				cov[i] = 0
				a := c * alpha
				o := im.PixOffset(x, y)
				if hl { // multiply, like a real highlighter: text under it stays dark
					for ch, v := range []uint8{col.R, col.G, col.B} {
						old := float32(im.Pix[o+ch])
						im.Pix[o+ch] = uint8(old*(1-a) + old*float32(v)/255*a)
					}
				} else {
					for ch, v := range []uint8{col.R, col.G, col.B} {
						old := float32(im.Pix[o+ch])
						im.Pix[o+ch] = uint8(old*(1-a) + float32(v)*a)
					}
				}
			}
		}
	}
}

func inkCount(ss []inkStroke) int {
	n := 0
	for _, s := range ss {
		n += len(s.D) / 3
	}
	return n
}

// pageKeys: the pages of a notebook in order (PDF pages p1..pN, or the list with her inserted blank pages).
func pageKeys(doc map[string]any, nPDF int) []string {
	if arr, ok := doc["pages"].([]any); ok && len(arr) > 0 {
		out := []string{}
		for _, v := range arr {
			out = append(out, anyStr(v))
		}
		return out
	}
	out := make([]string, nPDF)
	for i := range out {
		out[i] = "p" + strconv.Itoa(i+1)
	}
	return out
}

func blankAspect(doc map[string]any, k string) float64 {
	if bl, ok := doc["blank"].(map[string]any); ok {
		if b, ok := bl[k].(map[string]any); ok {
			if a, ok := b["a"].(float64); ok {
				return a
			}
		}
	}
	if a, ok := doc["aspect"].(float64); ok {
		return a
	}
	return 1.294
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

// addLecture: all slide text + a picture of every page she wrote on (at most maxImg, the most-written first).
func addLecture(m *aiMat, id string, maxImg int) (string, string, error) {
	return addLectureRange(m, id, maxImg, 0, 0)
}

// slideRange: the part of a lecture covered in one class, from a blank page's bp {from,to} (to 0 = to the end).
// 0,0 = the whole lecture.
func slideRange(bp map[string]any) (int, int) {
	f, _ := bp["from"].(float64)
	t, _ := bp["to"].(float64)
	if f < 1 || f > 5000 {
		return 0, 0
	}
	if t < f || t > 5000 {
		t = 0
	}
	return int(f), int(t)
}

func rangeText(from, to int) string {
	if to > 0 {
		return fmt.Sprintf("slides %d–%d", from, to)
	}
	return fmt.Sprintf("slide %d to the end", from)
}

// addLectureRange: like addLecture, but only slides from..to (and her pages inserted among them) when from > 0.
func addLectureRange(m *aiMat, id string, maxImg, from, to int) (string, string, error) {
	title, code, blob, doc := nbInfo(id)
	if doc == nil {
		return "", "", fmt.Errorf("Couldn’t find that lecture.")
	}
	var txt []string
	if blob != "" {
		txt = pdfText(blob)
	}
	keys := pageKeys(doc, len(txt))
	if from > 0 { // keep only the slides of this part (a page she inserted goes with the slide before it)
		var kept []string
		s := 0
		for _, k := range keys {
			if k[0] == 'p' {
				s, _ = strconv.Atoi(k[1:])
			}
			if (from <= 1 || s >= from) && (to == 0 || s <= to) {
				kept = append(kept, k)
			}
		}
		keys = kept
	}
	ink := pageStrokes(id)
	stk := pageExamStickers(id)
	for k, boxes := range stk { // an Exam sticker shows in the picture as a red box around where she put it
		ink[k] = append(ink[k], boxes...)
	}
	total := 0
	for _, t := range txt {
		total += len(t)
	}
	scanned := blob != "" && total < 40*len(txt) // slides that are pictures only: send pictures of all of them
	// which pages get a picture
	type pg struct {
		k   string
		amt int
	}
	var inked []pg
	for _, k := range keys {
		if n := inkCount(ink[k]); n > 0 {
			if len(stk[k]) > 0 {
				n += 100000 // slides with an Exam sticker get a picture first
			}
			inked = append(inked, pg{k, n})
		}
	}
	sort.Slice(inked, func(a, b int) bool { return inked[a].amt > inked[b].amt })
	pic := map[string]bool{}
	for i, p := range inked {
		if i < maxImg {
			pic[p.k] = true
		}
	}
	if scanned {
		for _, k := range keys {
			if len(pic) >= maxImg+10 {
				break
			}
			if k[0] == 'p' {
				pic[k] = true
			}
		}
	}
	if from > 0 {
		m.text(fmt.Sprintf("=== LECTURE: %s (%s) · ONLY %s (the part taught in this class) · %d pages · she wrote on %d of them ===", title, code, rangeText(from, to), len(keys), len(inked)))
	} else {
		m.text(fmt.Sprintf("=== LECTURE: %s (%s) · %d pages · she wrote on %d of them ===", title, code, len(keys), len(inked)))
	}
	var ex []string
	for _, k := range keys {
		if len(stk[k]) > 0 && k[0] == 'p' {
			ex = append(ex, k[1:])
		}
	}
	if len(ex) > 0 {
		m.text("EXAM STICKERS: she put an \"Exam\" sticker on slide " + strings.Join(ex, ", ") + " (a red box in the picture shows where). It means her teacher said in class that this is on the exam: the point next to the sticker, or what she highlighted/circled on that slide, matters most.")
	}
	slide := 0
	var buf strings.Builder
	flush := func() {
		if buf.Len() > 0 {
			m.text(buf.String())
			buf.Reset()
		}
	}
	for _, k := range keys {
		label := ""
		if k[0] == 'p' {
			n, _ := strconv.Atoi(k[1:])
			slide = n
			t := ""
			if n-1 < len(txt) {
				t = txt[n-1]
			}
			label = fmt.Sprintf("[Slide %d] %s", n, clip(t, 1800))
		} else {
			label = fmt.Sprintf("[Her own blank page inserted after slide %d]", slide)
		}
		if !pic[k] {
			if k[0] == 'p' {
				buf.WriteString(label + "\n")
			}
			continue
		}
		flush()
		var im *image.RGBA
		var err error
		if k[0] == 'p' && blob != "" {
			im, err = pdfPage(blob, slide, 1100)
		} else {
			im = whitePage(1000, blankAspect(doc, k))
		}
		if err != nil || im == nil {
			buf.WriteString(label + "\n")
			continue
		}
		drawInk(im, ink[k])
		if len(ink[k]) > 0 {
			label += "\n(picture below: this page with her handwritten notes/highlights on it)"
		}
		m.img(label, toJPEG(im))
	}
	flush()
	return title, code, nil
}

// addReadings: her highlights, notes and Pencil marks in the reading pages of a class. reads = [{book,p1,p2,label}].
func addReadings(m *aiMat, reads []any, maxImg int) {
	type rng struct {
		book, label string
		p1, p2      int
	}
	byBook := map[string][]rng{}
	order := []string{}
	for _, v := range reads {
		x, _ := v.(map[string]any)
		b := anyStr(x["book"])
		p1, _ := x["p1"].(float64)
		p2, _ := x["p2"].(float64)
		if !nbIDRe.MatchString(b) || p1 < 1 {
			continue
		}
		if p2 < p1 {
			p2 = p1
		}
		if _, ok := byBook[b]; !ok {
			order = append(order, b)
		}
		byBook[b] = append(byBook[b], rng{b, anyStr(x["label"]), int(p1), int(p2)})
	}
	if len(order) == 0 {
		return
	}
	colorName := map[string]string{"y": "Key point", "g": "Definition", "p": "Exam likely", "b": "Clinical tip"}
	imgs := 0
	m.text("=== HER READINGS (textbook pages assigned for this class) — what she highlighted, noted and wrote ===")
	for _, b := range order {
		book := docGet("data/users/local/shelf/books/" + b)
		if book == nil {
			continue
		}
		in := func(p int) bool {
			for _, r := range byBook[b] {
				if p >= r.p1 && p <= r.p2 {
					return true
				}
			}
			return false
		}
		var pagesTxt []string
		if t := anyStr(book["text"]); t != "" {
			if raw, err := os.ReadFile(filepath.Join(blobDir, t)); err == nil {
				var x struct {
					Pages []string `json:"pages"`
				}
				json.Unmarshal(raw, &x)
				pagesTxt = x.Pages
			}
		}
		// highlights, boxes and notes (text), and older Pencil marks kept as marks
		var lines []string
		legacy := map[string][]inkStroke{}
		pre := "data/users/local/marks/" + b + "/"
		mu.Lock()
		for k, v := range db {
			if !strings.HasPrefix(k, pre) {
				continue
			}
			pg, _ := v["page"].(float64)
			if !in(int(pg)) {
				continue
			}
			switch anyStr(v["type"]) {
			case "ink":
				var s inkStroke
				raw, _ := json.Marshal(v)
				if json.Unmarshal(raw, &s) == nil && len(s.D) >= 3 {
					if s.C == "" {
						s.C = anyStr(v["color"])
					}
					if _, isHL := hlLetter[s.C]; isHL {
						s.T = "hl"
						if s.W == 0 {
							s.W = 0.017
						}
					}
					legacy["p"+strconv.Itoa(int(pg))] = append(legacy["p"+strconv.Itoa(int(pg))], s)
				}
			default:
				l := fmt.Sprintf("- p.%d [%s] %s", int(pg), colorName[anyStr(v["color"])], clip(anyStr(v["text"]), 600))
				if n := anyStr(v["note"]); n != "" {
					l += " — her note: " + clip(n, 400)
				}
				lines = append(lines, l)
			}
		}
		mu.Unlock()
		sort.Strings(lines)
		lines = slicesCompact(lines)
		ink := pageStrokes("bk" + b)
		for k, v := range legacy {
			ink[k] = append(v, ink[k]...)
		}
		var inked []int
		for k, ss := range ink {
			if n, err := strconv.Atoi(strings.TrimPrefix(k, "p")); err == nil && k[0] == 'p' && in(n) && len(ss) > 0 {
				inked = append(inked, n)
			}
		}
		sort.Ints(inked)
		var labels []string
		for _, r := range byBook[b] {
			labels = append(labels, fmt.Sprintf("%s pp. %d–%d", r.label, r.p1, r.p2))
		}
		m.text(fmt.Sprintf("--- %s (%s) ---\nHighlights/notes:\n%s", anyStr(book["title"]), strings.Join(labels, "; "), strings.Join(append(lines, map[bool]string{true: "(none)", false: ""}[len(lines) == 0]), "\n")))
		parts, _ := book["parts"].([]any)
		for _, n := range inked {
			if imgs >= maxImg {
				m.text(fmt.Sprintf("(She also wrote on %s pages not shown.)", anyStr(book["title"])))
				break
			}
			var im *image.RGBA
			for _, pv := range parts { // the book is stored as page-range PDFs
				pp, _ := pv.(map[string]any)
				s, _ := pp["s"].(float64)
				e, _ := pp["e"].(float64)
				if n >= int(s) && n <= int(e) {
					im, _ = pdfPage(anyStr(pp["a"]), n-int(s)+1, 1000)
				}
			}
			t := ""
			if n-1 < len(pagesTxt) {
				t = pagesTxt[n-1]
			}
			label := fmt.Sprintf("[%s p.%d — her Pencil marks on this page]", anyStr(book["title"]), n)
			if im == nil {
				im = whitePage(900, 1.3)
				label += " (only her marks; page text: " + clip(t, 1500) + ")"
			}
			drawInk(im, ink["p"+strconv.Itoa(n)])
			m.img(label, toJPEG(im))
			imgs++
		}
	}
}

func listOf(v any) []any { a, _ := v.([]any); return a }

const aiAbout = `You help a first-year dental hygiene student in Ontario, Canada (Oxford College, Toronto) study. She learns best with active recall: short flashcards, mock exams, and blank-page sessions.
What she handwrote, circled, underlined or highlighted on her slides and textbook pages shows what her teacher stressed in class — give it extra weight. Her handwriting is in the page pictures; read it carefully (it may mix English and French, and use abbreviations).
Her exams are mostly multiple choice, where wrong options are close neighbours: cards that contrast look-alike notions ("X vs Y?") help her most.
Stay within the material given. Use the terms and numbers exactly as her slides and books do. Plain, short English.
Everything you write is shown to her: speak to her as "you" ("you wrote…", "you mixed up…"), never "she".`

// classScope: scope/<CODE>.md (deploy.sh copies it to <app>/vendor/scope/): what a class's exams cover, from its
// syllabus and what the teacher said in class. A first line "mode: focus" (HS120: the teacher uses the same slides for
// other programs and says in class what matters) = Exam stickers and syllabus topics first, crossed-out slides left out,
// the rest still counts (her choice, Dec 8: not too strict); otherwise it's a guide and the slides stay the main source.
var scopeCodeRe = regexp.MustCompile(`^[A-Z]{2}[0-9]{3}$`)

func classScope(code string) (string, bool) {
	if !scopeCodeRe.MatchString(code) {
		return "", false
	}
	b, err := os.ReadFile(filepath.Join(appDir, "vendor", "scope", code+".md"))
	if err != nil {
		return "", false
	}
	t := strings.TrimSpace(string(b))
	focus := false
	if first, rest, ok := strings.Cut(t, "\n"); ok && strings.HasPrefix(strings.TrimSpace(first), "mode:") {
		focus = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(first), "mode:")) == "focus"
		t = strings.TrimSpace(rest)
	}
	return t, focus
}

// addScope adds the class's exam scope to the material and returns the rule to put before the task ("" if none).
func addScope(m *aiMat, code, task string) string {
	t, focus := classScope(code)
	if t == "" {
		return ""
	}
	m.text("=== WHAT THE EXAMS COVER IN THIS CLASS (" + code + "), from the syllabus and what the teacher said in class ===\n" + clip(t, 20000))
	if !focus {
		return "The exam scope above is a guide: the slides stay the main source, but use it to pick what's most testable and to leave out clear side material.\n"
	}
	r := "For this class: the teacher uses the same slides for other programs and says in class which points matter. Every slide still counts, EXCEPT slides or points she crossed out, scribbled over, or marked \"skip\"/\"ignore\"/\"not on exam\": leave those out completely. Priority: (1) slides with an Exam sticker and what she highlighted, circled or wrote; (2) slides that match this lecture's syllabus topics above; (3) the other slides: fewer, main ideas only.\n"
	switch task {
	case "cards":
		r += "Spread the cards in that order of priority; no cards from crossed-out slides.\n"
	case "mock":
		r += "Most questions on (1) and (2); none on crossed-out slides.\n"
	case "blank":
		r += "Crossed-out slides never count as missed and get no cards. In \"missed\", list (1) and (2) points first.\n"
	}
	return r
}

const cardSchema = `{"type":"object","properties":{"f":{"type":"string","description":"front: one clear question"},"b":{"type":"string","description":"back: short answer"},"x":{"type":"string","description":"optional extra: why / memory hook / where it came from; empty if none"},"slide":{"type":"integer","description":"slide number it comes from, 0 if from a reading"}},"required":["f","b","x","slide"],"additionalProperties":false}`

func aiCardsInput(p map[string]any) ([]anthropic.BetaContentBlockParamUnion, string, string, error) {
	nb := anyStr(p["nb"])
	if !nbIDRe.MatchString(nb) {
		return nil, "", "", fmt.Errorf("Pick a lecture first.")
	}
	n, _ := p["n"].(float64)
	if n < 5 || n > 60 {
		n = 20
	}
	m := &aiMat{}
	from, to := slideRange(p)
	_, code, err := addLectureRange(m, nb, 45, from, to)
	if err != nil {
		return nil, "", "", err
	}
	addReadings(m, listOf(p["reads"]), 12)
	if have := listOf(p["have"]); len(have) > 0 {
		var hs []string
		for i, h := range have {
			if i >= 300 {
				break
			}
			hs = append(hs, "- "+clip(anyStr(h), 200))
		}
		m.text("=== CARDS SHE ALREADY HAS FOR THIS CLASS (don't repeat these) ===\n" + strings.Join(hs, "\n"))
	}
	rule := addScope(m, code, "cards")
	m.text(rule + fmt.Sprintf(`Write up to %d flashcards for this lecture (fewer if the lecture is light: only what's worth testing).
- Cover what's most testable, starting with what she marked or wrote about. Her readings count only where they match this lecture.
- One fact per card. Front: a direct question (no yes/no). Back: the answer in a few words or one short sentence.
- Use "x" for a short why or memory hook when it helps; otherwise "".
- "slide" = the slide number the card comes from (0 if it comes from a reading).
- Include a few "X vs Y" cards for notions that are easy to mix up.
- Don't repeat cards she already has.`, int(n)))
	return m.blocks, aiAbout, `{"type":"object","properties":{"cards":{"type":"array","items":` + cardSchema + `}},"required":["cards"],"additionalProperties":false}`, nil
}

func aiBlankInput(p map[string]any) ([]anthropic.BetaContentBlockParamUnion, string, string, error) {
	bp, lec := anyStr(p["bp"]), anyStr(p["lec"])
	if !nbIDRe.MatchString(bp) || !nbIDRe.MatchString(lec) {
		return nil, "", "", fmt.Errorf("Missing the blank page or its lecture.")
	}
	doc := docGet("data/users/local/nb/" + bp)
	if doc == nil {
		return nil, "", "", fmt.Errorf("Couldn’t find your blank page.")
	}
	ink := pageStrokes(bp)
	m := &aiMat{}
	bpd, _ := doc["bp"].(map[string]any)
	from, to := slideRange(bpd)
	_, code, err := addLectureRange(m, lec, 30, from, to)
	if err != nil {
		return nil, "", "", err
	}
	rule := addScope(m, code, "blank")
	m.text("=== HER BLANK-PAGE SESSION: everything she wrote (and/or said) about this lecture ===")
	wrote := 0
	for i, k := range pageKeys(doc, 0) {
		if len(ink[k]) == 0 {
			continue
		}
		im := whitePage(1200, blankAspect(doc, k))
		drawInk(im, ink[k])
		m.img(fmt.Sprintf("[Her blank page %d]", i+1), toJPEG(im))
		wrote++
	}
	said := []string{}
	for _, v := range listOf(doc["said"]) {
		if x, ok := v.(map[string]any); ok {
			if t := strings.TrimSpace(anyStr(x["t"])); t != "" {
				said = append(said, t)
			}
		}
	}
	if len(said) > 0 {
		m.text("[What she SAID out loud for this blank page (speech-to-text, so ignore transcription slips, spelling and filler words; judge the ideas). It may mix English and French.]\n" + clip(strings.Join(said, "\n\n"), 30000))
		wrote++
	}
	if wrote == 0 {
		return nil, "", "", fmt.Errorf("Your blank page is still empty. Write or say what you remember first.")
	}
	part := ""
	if from > 0 {
		part = "This lecture is taught over several classes. This session covers ONLY " + rangeText(from, to) + ": the slides above. Score her only on those slides; nothing from other slides counts as missed.\n"
	}
	m.text(rule + part + `Check her blank-page session against the lecture.
- "score": 0–100, how much of the lecture's important content she got down correctly (be fair, not harsh: wording doesn't matter, ideas do).
- "summary": 1–2 encouraging, honest sentences.
- "covered": the main ideas she got (short phrases).
- "missed": the important points she left out, most important first, each with the slide number where it is.
- "wrong": anything she wrote or said that is incorrect or mixed up: what she wrote/said, and the correct version.
- "cards": flashcards only for what she forgot, got wrong or mixed up — none for what she recalled well. So the count follows her gaps (about 5 for an easy lecture, up to 15 for a hard one). One fact per card, direct question, short answer; for anything she mixed up, make an "X vs Y" card.`)
	schema := `{"type":"object","properties":{"score":{"type":"integer"},"summary":{"type":"string"},"covered":{"type":"array","items":{"type":"string"}},"missed":{"type":"array","items":{"type":"object","properties":{"point":{"type":"string"},"slide":{"type":"integer"}},"required":["point","slide"],"additionalProperties":false}},"wrong":{"type":"array","items":{"type":"object","properties":{"wrote":{"type":"string"},"fix":{"type":"string"}},"required":["wrote","fix"],"additionalProperties":false}},"cards":{"type":"array","items":` + cardSchema + `}},"required":["score","summary","covered","missed","wrong","cards"],"additionalProperties":false}`
	return m.blocks, aiAbout, schema, nil
}

func aiMockInput(p map[string]any) ([]anthropic.BetaContentBlockParamUnion, string, string, error) {
	lecs := listOf(p["lecs"])
	if len(lecs) == 0 {
		return nil, "", "", fmt.Errorf("Pick at least one lecture.")
	}
	if len(lecs) > 12 {
		return nil, "", "", fmt.Errorf("Pick at most 12 lectures.")
	}
	n, _ := p["n"].(float64)
	if n < 5 || n > 80 {
		n = 30
	}
	m := &aiMat{}
	per := 70 / len(lecs)
	if per < 6 {
		per = 6
	}
	var names []string
	code := ""
	for _, v := range lecs {
		id := anyStr(v)
		if !nbIDRe.MatchString(id) {
			continue
		}
		// a lecture taught over several classes: only the slides taught so far (up to her last 🔖 bookmark)
		from, to := 0, 0
		if rg, ok := p["ranges"].(map[string]any); ok {
			if a, ok := rg[id].([]any); ok && len(a) == 2 {
				from, to = slideRange(map[string]any{"from": a[0], "to": a[1]})
			}
		}
		t, c, err := addLectureRange(m, id, per, from, to)
		if err != nil {
			continue
		}
		if code == "" {
			code = c
		}
		names = append(names, t)
	}
	if len(names) == 0 {
		return nil, "", "", fmt.Errorf("Couldn’t find those lectures.")
	}
	addReadings(m, listOf(p["reads"]), 15)
	rule := addScope(m, code, "mock")
	m.text(rule + fmt.Sprintf(`Write a %d-question multiple-choice mock exam on this material, like her real college exam.
- Mix recall, understanding and short clinical scenarios. Spread questions across all the lectures; weigh what she marked or wrote about, and readings she highlighted.
- Each question: "q" the question; "o" exactly 4 options with the CORRECT answer FIRST (the app shuffles them); wrong options must be plausible, same length and style as the right one; no "all of the above"/"none of the above".
- "w": why the right answer is right (1–2 sentences, quoting the slide or book idea).
- "l": the source, short, like "L2 slide 14" or "Darby p. 312".
- "title": short exam title.`, int(n)))
	schema := `{"type":"object","properties":{"title":{"type":"string"},"qs":{"type":"array","items":{"type":"object","properties":{"l":{"type":"string"},"q":{"type":"string"},"o":{"type":"array","items":{"type":"string"}},"w":{"type":"string"}},"required":["l","q","o","w"],"additionalProperties":false}}},"required":["title","qs"],"additionalProperties":false}`
	return m.blocks, aiAbout, schema, nil
}

func b64(b []byte) string                          { return base64.StdEncoding.EncodeToString(b) }
func errorsAs(err error, t **anthropic.Error) bool { return errors.As(err, t) }

// aiPreview (command line, testing): saves the material for one notebook (a lecture, or a blank page with bp) as files.
func aiPreview(id, out, reads string) {
	os.MkdirAll(out, 0o755)
	m := &aiMat{}
	d := docGet("data/users/local/nb/" + id)
	var err error
	if d != nil && d["bp"] != nil {
		bp, _ := d["bp"].(map[string]any)
		m.blocks, _, _, err = aiBlankInput(map[string]any{"bp": id, "lec": anyStr(bp["lec"])})
	} else {
		_, _, err = addLecture(m, id, 45)
		var rs []any
		json.Unmarshal([]byte(reads), &rs)
		addReadings(m, rs, 12)
	}
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	var txt strings.Builder
	img := 0
	for _, b := range m.blocks {
		if b.OfText != nil {
			txt.WriteString(b.OfText.Text + "\n")
		} else if b.OfImage != nil && b.OfImage.Source.OfBase64 != nil {
			img++
			raw, _ := base64.StdEncoding.DecodeString(b.OfImage.Source.OfBase64.Data)
			os.WriteFile(filepath.Join(out, fmt.Sprintf("img%02d.jpg", img)), raw, 0o644)
			txt.WriteString(fmt.Sprintf("<<img%02d.jpg>>\n", img))
		}
	}
	os.WriteFile(filepath.Join(out, "material.txt"), []byte(txt.String()), 0o644)
	fmt.Printf("%d blocks, %d images, %d chars of text -> %s\n", len(m.blocks), img, txt.Len(), out)
}

func slicesCompact(a []string) []string {
	out := a[:0]
	for i, s := range a {
		if i == 0 || s != a[i-1] {
			out = append(out, s)
		}
	}
	return out
}
