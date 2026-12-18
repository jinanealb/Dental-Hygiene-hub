package main

// GET /api/notes/preview?nb=<notebook id>[&max=N] → zip: material.txt (all slide text, in order, with
// <<imgNN.jpg>> where a picture goes) + a JPEG of every page she wrote on, her ink and Exam stickers drawn in.
// Same material the Claude features use (addLecture), so a cloud session (cloud key, read-only) can read
// her notes on the slides. First written Dec 17 (409fd78), back Dec 18 with the cloud key.

import (
	"archive/zip"
	"encoding/base64"
	"fmt"
	"net/http"
	"strconv"
	"strings"
)

func handleNotesPreview(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("nb")
	if !inkIDRe.MatchString(id) {
		http.Error(w, "bad notebook id", 400)
		return
	}
	max := 80
	if n, err := strconv.Atoi(r.URL.Query().Get("max")); err == nil && n > 0 && n <= 200 {
		max = n
	}
	m := &aiMat{}
	if _, _, err := addLecture(m, id, max); err != nil {
		http.Error(w, err.Error(), 404)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="`+id+`.zip"`)
	z := zip.NewWriter(w)
	var txt strings.Builder
	img := 0
	for _, b := range m.blocks {
		if b.OfText != nil {
			txt.WriteString(b.OfText.Text + "\n")
		} else if b.OfImage != nil && b.OfImage.Source.OfBase64 != nil {
			img++
			raw, err := base64.StdEncoding.DecodeString(b.OfImage.Source.OfBase64.Data)
			if err != nil {
				continue
			}
			name := fmt.Sprintf("img%02d.jpg", img)
			if f, err := z.Create(name); err == nil {
				f.Write(raw)
			}
			txt.WriteString("<<" + name + ">>\n")
		}
	}
	if f, err := z.Create("material.txt"); err == nil {
		f.Write([]byte(txt.String()))
	}
	z.Close()
}
