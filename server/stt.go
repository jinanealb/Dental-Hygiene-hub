// Voice blank pages (Dec 8): her recording → text with ElevenLabs speech to text (same key as Listen).
//
//	POST /api/tts/stt   body = the recording (audio/mp4 from Safari, or audio/webm) → {ok, text, lang} or {ok:false, error}
//
// Only the text is kept (in the blank page's notebook doc, field "said"); the audio is not saved.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"os"
	"strings"
	"time"
)

func elSTTModel() string {
	if m := os.Getenv("ELEVEN_STT_MODEL"); m != "" {
		return m
	}
	return "scribe_v1"
}

var sttHTTP = &http.Client{Timeout: 10 * time.Minute}

// elTranscribe sends one recording to ElevenLabs and returns the text and the language it heard.
func elTranscribe(key string, audio []byte, ct string) (string, string, error) {
	ext := ".webm"
	if strings.Contains(ct, "mp4") || strings.Contains(ct, "m4a") || strings.Contains(ct, "aac") {
		ext = ".m4a"
	}
	if ct == "" {
		ct = "application/octet-stream"
	}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	mw.WriteField("model_id", elSTTModel())
	mw.WriteField("tag_audio_events", "false")
	hd := make(textproto.MIMEHeader)
	hd.Set("Content-Disposition", `form-data; name="file"; filename="blank-page`+ext+`"`)
	hd.Set("Content-Type", ct)
	fw, err := mw.CreatePart(hd)
	if err != nil {
		return "", "", err
	}
	fw.Write(audio)
	mw.Close()
	req, err := http.NewRequest("POST", elBase()+"/v1/speech-to-text", &buf)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("xi-api-key", key)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	resp, err := sttHTTP.Do(req)
	if err != nil {
		return "", "", errors.New("Couldn’t reach ElevenLabs. Check the internet and try again.")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		e := elErr(resp)
		if strings.HasPrefix(e.msg, "This ElevenLabs key isn't allowed") {
			e.msg = "This ElevenLabs key isn't allowed to turn speech into text. On elevenlabs.io → API Keys, turn on Speech to Text for it (or make an unrestricted key). You can type instead for now."
		}
		return "", "", e
	}
	var x struct {
		Text string `json:"text"`
		Lang string `json:"language_code"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&x); err != nil {
		return "", "", errors.New("ElevenLabs sent back something unreadable. Try again.")
	}
	return strings.TrimSpace(x.Text), x.Lang, nil
}

func handleTTSSTT(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" {
		http.Error(w, "POST only", http.StatusMethodNotAllowed)
		return
	}
	key := ttsKey()
	if key == "" {
		writeJSON(w, map[string]any{"ok": false, "nokey": true, "error": "Add your ElevenLabs key first (Cards → ⚙ Settings → Listen), or type instead."})
		return
	}
	audio, err := io.ReadAll(io.LimitReader(r.Body, 80<<20))
	if err != nil || len(audio) < 500 {
		writeJSON(w, map[string]any{"ok": false, "error": "The recording is empty. Try again."})
		return
	}
	t0 := time.Now()
	text, lang, err := elTranscribe(key, audio, r.Header.Get("Content-Type"))
	if err != nil {
		log.Printf("STT: %v", err)
		writeJSON(w, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	log.Printf("STT: %d KB → %d chars (%s) in %s", len(audio)/1024, len(text), lang, time.Since(t0).Round(time.Second))
	if text == "" {
		writeJSON(w, map[string]any{"ok": false, "error": "ElevenLabs didn’t hear any words. Check the microphone and try again."})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "text": text, "lang": lang})
}
