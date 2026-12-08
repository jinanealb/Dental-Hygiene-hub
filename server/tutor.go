// tutor.go: "Ask the tutor": a chat with Claude about a class or one lecture (her own API key).
//   - POST /api/tutor/ask {id?, code, cname?, lec?, q} streams the answer back as NDJSON lines:
//     {"id":…} first, then {"d":"text"} pieces, then {"done":true,"usd":…} or {"error":"…"}.
//     The conversation is saved in doc data/users/local/tutor/<id> {code,cname,lec,lecTitle,title,msgs,usd,createdAt,updatedAt}
//     (msgs = [{r:"u"|"a", t, at, usd?}]). If the app goes away mid-answer, the server finishes and saves anyway.
//   - GET /api/tutor/status → {key, month, cap, model}
//
// Model: Sonnet 5.5 (her choice, Dec 2 2026). Hard cap: tutorCap dollars per calendar month for the tutor only;
// spending is logged in ai/usage.jsonl with kind "tutor".
// The lecture (slide text + pictures of pages she wrote on) goes first and is cached, so follow-up questions are cheap.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
)

const (
	tutorModel       = "claude-sonnet-5-5"
	tutorPriceIn     = 2.0  // $ per million input tokens (Sonnet 5.5)
	tutorPriceWrite  = 2.5  // cache writes (1.25× input)
	tutorPriceRead   = 0.10 // cache reads
	tutorPriceOut    = 10.0 // output (thinking included)
	tutorCap         = 5.0  // $ per calendar month, tutor only (her choice)
	tutorDocPre      = "data/users/local/tutor/"
	tutorMaxHistory  = 16 // earlier messages sent with each question
	tutorMaxQuestion = 4000
)

var tutorBusy sync.Map // conversation id → true while an answer is being written

const tutorAbout = `You are the personal tutor of a first-year dental hygiene student (Oxford College, Toronto, Ontario).
Her instructors often assume high-school biology she last studied 3 years ago, so your job is to make the theory click.
How to teach:
- Answer what she asked, not the whole lecture. Start with the short answer, then explain.
- Explain from zero: plain English, short sentences, define every technical word the first time you use it, use everyday analogies.
- Connect to her future job when it helps (mouth, plaque, gums, caries, infection control, sterilization).
- Use the exact terms, numbers and spelling of her slides: that's what her exams use. Exams are mostly multiple choice, so point out look-alike notions she could confuse ("X vs Y").
- What she handwrote, circled, starred or highlighted on her slides shows what her teacher stressed (sometimes he says only part of a slide is on the exam). Read her handwriting in the page pictures carefully (it may mix English and French, with abbreviations) and mention it when relevant ("you starred this, so it's likely on the exam").
- If something isn't in her material, you can still explain it, but say it goes beyond her slides.
- If her question shows a misunderstanding, gently correct it.
- When useful, end with one short question to check she understood (not every time).
Format: Markdown with short paragraphs, bullet lists and **bold** key terms; headings only for long answers. No tables. Keep it short unless she asks for more.
Reply in the language she writes in (English or French). Speak to her as "you".`

type tutorEvent map[string]any

func tutorMonth() float64 {
	b, _ := os.ReadFile(filepath.Join(aiDir(), "usage.jsonl"))
	now := time.Now()
	start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location()).Unix()
	usd := 0.0
	for _, ln := range bytes.Split(b, []byte("\n")) {
		var x struct {
			T    int64   `json:"t"`
			USD  float64 `json:"usd"`
			Kind string  `json:"kind"`
		}
		if json.Unmarshal(ln, &x) == nil && x.T >= start && x.Kind == "tutor" {
			usd += x.USD
		}
	}
	return usd
}

func tutorLogUsage(model string, in, out int64, cost float64) {
	f, err := os.OpenFile(filepath.Join(aiDir(), "usage.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	b, _ := json.Marshal(map[string]any{"t": time.Now().Unix(), "model": model, "in": in, "out": out, "usd": cost, "kind": "tutor"})
	f.Write(append(b, '\n'))
}

func handleTutorStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, map[string]any{"key": aiKey() != "", "month": math.Round(tutorMonth()*100) / 100, "cap": tutorCap, "model": tutorModel})
}

func handleTutorAsk(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	var p map[string]any
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&p); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	fl, _ := w.(http.Flusher)
	gone := false
	send := func(ev tutorEvent) {
		if gone {
			return
		}
		b, _ := json.Marshal(ev)
		if _, err := w.Write(append(b, '\n')); err != nil {
			gone = true // the app went away: keep going, the answer is saved at the end
			return
		}
		if fl != nil {
			fl.Flush()
		}
	}
	q := strings.TrimSpace(anyStr(p["q"]))
	code := anyStr(p["code"])
	lec := anyStr(p["lec"])
	id := anyStr(p["id"])
	switch {
	case aiKey() == "":
		send(tutorEvent{"error": "Add your Claude API key first (Cards → ✦ Claude → Add API key)."})
		return
	case q == "":
		send(tutorEvent{"error": "Type a question first."})
		return
	case len(q) > tutorMaxQuestion:
		send(tutorEvent{"error": "That question is very long. Try a shorter one."})
		return
	case lec != "" && !nbIDRe.MatchString(lec), id != "" && !nbIDRe.MatchString(id), !nbIDRe.MatchString(code):
		send(tutorEvent{"error": "Something's off with that chat. Start a new one."})
		return
	}
	if spent := tutorMonth(); spent >= tutorCap {
		send(tutorEvent{"error": fmt.Sprintf("The tutor reached this month's limit ($%.2f of $%.0f). It starts again on the 1st.", spent, tutorCap)})
		return
	}
	now := time.Now().UnixMilli()
	var conv map[string]any
	if id != "" {
		conv = docGet(tutorDocPre + id)
		if conv == nil {
			send(tutorEvent{"error": "That chat was deleted. Start a new one."})
			return
		}
	} else {
		id = strings.ToLower(strconv.FormatInt(now, 36) + strconv.FormatInt(int64(time.Now().Nanosecond()%46656), 36))
		conv = map[string]any{"code": code, "cname": clip(anyStr(p["cname"]), 80), "lec": lec, "title": clip(q, 90), "msgs": []any{}, "usd": 0.0, "createdAt": now}
		if lec != "" {
			if t, _, _, _ := nbInfo(lec); t != "" {
				conv["lecTitle"] = t
			}
		}
	}
	if _, busy := tutorBusy.LoadOrStore(id, true); busy {
		send(tutorEvent{"error": "Still answering your last question. Wait a moment."})
		return
	}
	defer tutorBusy.Delete(id)
	msgs := listOf(conv["msgs"])
	history := append([]any{}, msgs...)
	msgs = append(msgs, map[string]any{"r": "u", "t": q, "at": now})
	conv["msgs"] = msgs
	conv["updatedAt"] = now
	docPatch(tutorDocPre+id, conv)
	send(tutorEvent{"id": id})

	answer, cost, err := tutorCall(conv, history, q, func(d string) { send(tutorEvent{"d": d}) })
	cost = math.Round(cost*10000) / 10000
	usd, _ := conv["usd"].(float64)
	patch := map[string]any{"usd": math.Round((usd+cost)*10000) / 10000, "updatedAt": time.Now().UnixMilli()}
	if err != nil {
		log.Printf("tutor %s failed: %v", id, err)
		patch["err"] = err.Error()
		docPatch(tutorDocPre+id, patch)
		send(tutorEvent{"error": err.Error()})
		return
	}
	patch["msgs"] = append(msgs, map[string]any{"r": "a", "t": answer, "at": time.Now().UnixMilli(), "usd": cost})
	patch["err"] = ""
	docPatch(tutorDocPre+id, patch)
	send(tutorEvent{"done": true, "usd": cost, "month": math.Round(tutorMonth()*100) / 100})
	log.Printf("tutor %s answered, $%.4f", id, cost)
}

// tutorMaterial: the class/lecture context (same for every question of a chat, so it stays cached).
func tutorMaterial(conv map[string]any) []anthropic.BetaContentBlockParamUnion {
	m := &aiMat{}
	cname := anyStr(conv["cname"])
	if cname == "" {
		cname = anyStr(conv["code"])
	}
	m.text(fmt.Sprintf("Class: %s (%s).", cname, anyStr(conv["code"])))
	if lec := anyStr(conv["lec"]); lec != "" {
		if _, _, err := addLecture(m, lec, 14); err != nil {
			m.text("(The lecture for this chat couldn't be loaded. Answer from general knowledge and say so.)")
		} else {
			m.text("This chat is about the lecture above. Her questions are about it unless she says otherwise.")
		}
	} else {
		m.text("No specific lecture is attached to this chat: answer from general knowledge at the level of her course.")
	}
	if t, _ := classScope(anyStr(conv["code"])); t != "" {
		m.text("=== WHAT THE EXAMS COVER IN THIS CLASS, from the syllabus and what the teacher said in class (use it when she asks what's on the exam or what to focus on) ===\n" + clip(t, 20000))
	}
	return m.blocks
}

func tutorCall(conv map[string]any, history []any, q string, delta func(string)) (string, float64, error) {
	key := aiKey()
	if key == "" {
		return "", 0, fmt.Errorf("No Claude API key on the server. Add it in Settings.")
	}
	mat := tutorMaterial(conv)
	if cc := mat[len(mat)-1].GetCacheControl(); cc != nil {
		*cc = anthropic.NewBetaCacheControlEphemeralParam() // cache the lecture: follow-ups only pay for the new part
	}
	if len(history) > tutorMaxHistory {
		history = history[len(history)-tutorMaxHistory:]
	}
	// clean history: strictly alternating her question → answer pairs (a question that got no answer is dropped)
	type turn struct{ u, a string }
	var pairs []turn
	pending := ""
	for _, x := range history {
		m, _ := x.(map[string]any)
		t := strings.TrimSpace(anyStr(m["t"]))
		if m == nil || t == "" {
			continue
		}
		if anyStr(m["r"]) == "u" {
			pending = t
		} else if pending != "" {
			pairs = append(pairs, turn{pending, t})
			pending = ""
		}
	}
	// first user turn = material + her first question; then the chat alternates
	var turns []anthropic.BetaMessageParam
	addUser := func(t string) {
		if len(turns) == 0 {
			blocks := append(append([]anthropic.BetaContentBlockParamUnion{}, mat...), anthropic.NewBetaTextBlock("Her question:\n"+t))
			turns = append(turns, anthropic.NewBetaUserMessage(blocks...))
			return
		}
		turns = append(turns, anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(t)))
	}
	for _, pr := range pairs {
		addUser(pr.u)
		turns = append(turns, anthropic.BetaMessageParam{OfAssistant: &anthropic.BetaAssistantMessageParam{
			Content: []anthropic.BetaContentBlockParamUnion{anthropic.NewBetaTextBlock(pr.a)}}})
	}
	addUser(q)

	c := aiClient(key)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	params := anthropic.BetaMessageNewParams{
		Model:        tutorModel,
		MaxTokens:    8000,
		System:       []anthropic.BetaTextBlockParam{{Text: tutorAbout}},
		Messages:     turns,
		CacheControl: anthropic.NewBetaCacheControlEphemeralParam(), // also cache the chat so far
		OutputConfig: anthropic.BetaOutputConfigParam{Effort: anthropic.BetaOutputConfigEffortLow},
		Fallbacks:    anthropic.BetaFallbacksParamOfDefault(),
		Betas:        []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
	}
	stream := c.Beta.Messages.NewStreaming(ctx, params)
	msg := anthropic.BetaMessage{}
	var text strings.Builder
	for stream.Next() {
		ev := stream.Current()
		msg.Accumulate(ev)
		if ev.Type == "content_block_delta" && ev.Delta.Type == "text_delta" && ev.Delta.Text != "" {
			text.WriteString(ev.Delta.Text)
			delta(ev.Delta.Text)
		}
	}
	u := msg.Usage
	cost := float64(u.InputTokens)*tutorPriceIn/1e6 + float64(u.CacheCreationInputTokens)*tutorPriceWrite/1e6 +
		float64(u.CacheReadInputTokens)*tutorPriceRead/1e6 + float64(u.OutputTokens)*tutorPriceOut/1e6
	if err := stream.Err(); err != nil {
		if cost > 0 {
			tutorLogUsage(string(msg.Model), u.InputTokens+u.CacheCreationInputTokens+u.CacheReadInputTokens, u.OutputTokens, cost)
		}
		return "", cost, aiErr(err)
	}
	tutorLogUsage(string(msg.Model), u.InputTokens+u.CacheCreationInputTokens+u.CacheReadInputTokens, u.OutputTokens, cost)
	switch msg.StopReason {
	case "refusal":
		return "", cost, fmt.Errorf("Claude declined to answer that. Try asking it another way.")
	case "max_tokens":
		return text.String() + "\n\n*(The answer was cut off: ask \"continue\".)*", cost, nil
	}
	if strings.TrimSpace(text.String()) == "" {
		return "", cost, fmt.Errorf("Claude didn't answer. Try again.")
	}
	return text.String(), cost, nil
}
