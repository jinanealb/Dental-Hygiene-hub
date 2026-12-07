// Picture cards (Claude job kind "pic"): "What is this?" with an arrow on a labelled diagram.
//
// Sources (p["src"]): {k:"slide", id:<notebook>, pages:[n…]} or {k:"slide", id, all:true} (Claude first picks up to 12
// slides with labelled diagrams from small previews), {k:"book", id:<bookId>, pages:[n…]}, {k:"photo", blob:<asset id>}.
// Printed labels on slides/book pages come from the PDF text with exact positions (pdftotext -bbox-layout), so their
// covers sit exactly on them; Claude only says which part each label names and where its leader line ends.
// Result: {pictures:[{img, ar, src, hide:[[x0,y0,x1,y1]…], spots:[{a, p:[x,y], l:[hide indexes]}]}]} (all 0–1).
// The app turns each picture into one note of type "occl" (one card per spot), straight into her deck (pic.js).
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"image"
	_ "image/png"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
)

var (
	bboxPageRe = regexp.MustCompile(`<page width="([\d.]+)" height="([\d.]+)">`)
	bboxLineRe = regexp.MustCompile(`(?s)<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</line>`)
	bboxWordRe = regexp.MustCompile(`(?s)<word[^>]*>(.*?)</word>`)
)

type picText struct {
	ID string
	T  string
	B  [4]float64 // 0–1 of the page
}

type picPage struct {
	src   map[string]any
	label string
	img   []byte
	w, h  int
	texts []picText
}

// pdfTextBoxes: the printed text lines of one PDF page with their boxes.
func pdfTextBoxes(pdf string, page int) []picText {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "pdftotext", "-enc", "UTF-8", "-bbox-layout", "-f", strconv.Itoa(page), "-l", strconv.Itoa(page), pdf, "-").Output()
	if err != nil {
		return nil
	}
	return parseBBox(string(out))
}

func parseBBox(s string) []picText {
	m := bboxPageRe.FindStringSubmatch(s)
	if m == nil {
		return nil
	}
	pw, _ := strconv.ParseFloat(m[1], 64)
	ph, _ := strconv.ParseFloat(m[2], 64)
	if pw <= 0 || ph <= 0 {
		return nil
	}
	var out []picText
	for _, l := range bboxLineRe.FindAllStringSubmatch(s, -1) {
		var words []string
		for _, w := range bboxWordRe.FindAllStringSubmatch(l[5], -1) {
			words = append(words, html.UnescapeString(w[1]))
		}
		t := strings.TrimSpace(strings.Join(words, " "))
		if t == "" {
			continue
		}
		f := func(i int, d float64) float64 { v, _ := strconv.ParseFloat(l[i], 64); return math.Max(0, math.Min(1, v/d)) }
		out = append(out, picText{ID: "T" + strconv.Itoa(len(out)+1), T: t, B: [4]float64{f(1, pw), f(2, ph), f(3, pw), f(4, ph)}})
		if len(out) >= 150 {
			break
		}
	}
	return out
}

func pdfPageCount(pdf string) int {
	out, err := exec.Command("pdfinfo", pdf).Output()
	if err != nil {
		return 0
	}
	for _, l := range strings.Split(string(out), "\n") {
		if strings.HasPrefix(l, "Pages:") {
			n, _ := strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(l, "Pages:")))
			return n
		}
	}
	return 0
}

func intList(v any, max int) []int {
	var out []int
	for _, x := range listOf(v) {
		if f, ok := x.(float64); ok && f >= 1 && f <= 5000 {
			out = append(out, int(f))
		}
		if len(out) >= max {
			break
		}
	}
	return out
}

func picFromImage(im image.Image, src map[string]any, label string, texts []picText) picPage {
	b := im.Bounds()
	return picPage{src: src, label: label, img: toJPEG(im), w: b.Dx(), h: b.Dy(), texts: texts}
}

// picChooseSlides: Claude looks at small previews of every slide and picks the ones with labelled diagrams.
func picChooseSlides(blob, title string, step func(string)) ([]int, float64, error) {
	path := filepath.Join(blobDir, blob)
	n := pdfPageCount(path)
	if n == 0 {
		return nil, 0, fmt.Errorf("Couldn't read the slides of this lecture.")
	}
	if n > 150 {
		n = 150
	}
	step(fmt.Sprintf("Looking through %d slides for diagrams…", n))
	os.MkdirAll(filepath.Join(dataDir, "convert"), 0o700)
	tmp, err := os.MkdirTemp(filepath.Join(dataDir, "convert"), "pic")
	if err != nil {
		return nil, 0, err
	}
	defer os.RemoveAll(tmp)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	if err := exec.CommandContext(ctx, "pdftoppm", "-jpeg", "-jpegopt", "quality=70", "-scale-to-x", "480", "-scale-to-y", "-1",
		"-f", "1", "-l", strconv.Itoa(n), path, filepath.Join(tmp, "t")).Run(); err != nil {
		return nil, 0, fmt.Errorf("Couldn't make slide previews.")
	}
	files, _ := filepath.Glob(filepath.Join(tmp, "t-*.jpg"))
	sort.Strings(files)
	texts := pdfText(blob)
	m := &aiMat{}
	m.text(fmt.Sprintf("Lecture: %s. Small previews of its %d slides follow.", title, len(files)))
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			continue
		}
		base := strings.TrimSuffix(filepath.Base(f), ".jpg")
		k, _ := strconv.Atoi(base[strings.LastIndex(base, "-")+1:])
		t := ""
		if k-1 < len(texts) && k > 0 {
			t = clip(texts[k-1], 160)
		}
		m.img(fmt.Sprintf("Slide %d: %s", k, t), b)
	}
	m.text(`Which slides show a picture (diagram, illustration, photo, radiograph) of structures with LABELS, or structures so clearly identifiable that pointing at one and asking "What is this?" makes a good exam question?
Return up to 12 slide numbers, best first. Skip slides that are only text, tables, title slides, or duplicates of a slide already picked. Return [] if none.`)
	out, cost, err := aiCall(picSys, m.blocks, `{"type":"object","properties":{"slides":{"type":"array","items":{"type":"integer"}}},"required":["slides"],"additionalProperties":false}`,
		anthropic.BetaOutputConfigEffortLow, func(int) {})
	if err != nil {
		return nil, cost, err
	}
	o, _ := out.(map[string]any)
	return intList(o["slides"], 12), cost, nil
}

const picSys = `You make picture flashcards for a first-year dental hygiene student in Ontario (Oxford College, Toronto): an arrow points at a part of a labelled picture and she names it, like the "identify the structure" questions on her exams. Use the names exactly as her slides and books print them. Plain, short English.`

func aiPicRun(p map[string]any, step func(string)) (any, float64, error) {
	var pages []picPage
	var cost float64
	for _, sv := range listOf(p["src"]) {
		s, _ := sv.(map[string]any)
		switch anyStr(s["k"]) {
		case "slide":
			id := anyStr(s["id"])
			if !nbIDRe.MatchString(id) {
				continue
			}
			title, _, blob, _ := nbInfo(id)
			if blob == "" || !validID(blob) {
				return nil, cost, fmt.Errorf("This lecture's slides aren't on the server yet.")
			}
			nums := intList(s["pages"], 12)
			if truthy(s["all"]) {
				var c float64
				var err error
				nums, c, err = picChooseSlides(blob, title, step)
				cost += c
				if err != nil {
					return nil, cost, err
				}
				if len(nums) == 0 {
					return map[string]any{"pictures": []any{}}, cost, nil
				}
			}
			step(fmt.Sprintf("Getting %d slide%s ready…", len(nums), map[bool]string{true: "", false: "s"}[len(nums) == 1]))
			for _, n := range nums {
				im, err := pdfPage(blob, n, 1400)
				if err != nil {
					continue
				}
				pages = append(pages, picFromImage(im, map[string]any{"k": "slide", "id": id, "p": n},
					fmt.Sprintf("slide %d of %s", n, title), pdfTextBoxes(filepath.Join(blobDir, blob), n)))
			}
		case "book":
			id := anyStr(s["id"])
			book := docGet("data/users/local/shelf/books/" + id)
			if !nbIDRe.MatchString(id) || book == nil {
				return nil, cost, fmt.Errorf("Couldn't find that book.")
			}
			parts, _ := book["parts"].([]any)
			for _, n := range intList(s["pages"], 12) {
				for _, pv := range parts {
					pp, _ := pv.(map[string]any)
					st, _ := pp["s"].(float64)
					en, _ := pp["e"].(float64)
					a := anyStr(pp["a"])
					if n < int(st) || n > int(en) || !validID(a) {
						continue
					}
					if im, err := pdfPage(a, n-int(st)+1, 1400); err == nil {
						pages = append(pages, picFromImage(im, map[string]any{"k": "book", "id": id, "p": n},
							fmt.Sprintf("%s p. %d", anyStr(book["title"]), n), pdfTextBoxes(filepath.Join(blobDir, a), n-int(st)+1)))
					}
					break
				}
			}
		case "photo":
			blob := anyStr(s["blob"])
			if !validID(blob) {
				continue
			}
			b, err := os.ReadFile(filepath.Join(blobDir, blob))
			if err != nil {
				continue
			}
			im, _, err := image.Decode(bytes.NewReader(b))
			if err != nil {
				return nil, cost, fmt.Errorf("Couldn't read that photo. Try a JPEG or PNG.")
			}
			pages = append(pages, picFromImage(im, map[string]any{"k": "photo", "id": blob}, "her photo", nil))
		}
	}
	if len(pages) == 0 {
		return nil, cost, fmt.Errorf("No pictures to look at (check the slide or page numbers).")
	}
	step(fmt.Sprintf("Claude is looking at %d picture%s…", len(pages), map[bool]string{true: "", false: "s"}[len(pages) == 1]))
	m := &aiMat{}
	for k, pg := range pages {
		m.img(fmt.Sprintf("PICTURE %d (%s), %d×%d px", k+1, pg.label, pg.w, pg.h), pg.img)
		if len(pg.texts) > 0 {
			var ls []string
			for _, t := range pg.texts {
				ls = append(ls, fmt.Sprintf("%s: %q @ %d,%d,%d,%d", t.ID, clip(t.T, 80), int(t.B[0]*1000), int(t.B[1]*1000), int(t.B[2]*1000), int(t.B[3]*1000)))
			}
			m.text(fmt.Sprintf("Printed text lines on PICTURE %d (id: text @ x0,y0,x1,y1 in 0–1000 of the picture):\n%s", k+1, strings.Join(ls, "\n")))
		} else {
			m.text(fmt.Sprintf("PICTURE %d has no printed text layer: any labels are drawn inside the image.", k+1))
		}
	}
	m.text(`For each picture, pick the parts worth asking (up to 12 per picture; every labelled structure is a good candidate). For each part give:
- name: the part's name as the label prints it (fix obvious typos; add the common abbreviation if the label has one, e.g. "Cementoenamel junction (CEJ)").
- x, y: where the arrow tip should touch, ON THE STRUCTURE ITSELF, in 0–1000 of the picture (x across the width, y down the height, origin top-left). When a leader line joins the label to the structure, use the END of the line on the structure, never the label.
- label_ids: the ids of the printed text lines that name this part (they will be covered). [] if the label is drawn inside the image.
- label_boxes: boxes [x0,y0,x1,y1] (0–1000) around label words drawn INSIDE the image (not in the text list), to cover them. [] if none.
Also list other_label_ids / other_label_boxes: any other labels on the picture that would give an answer away (they get covered too). Never cover slide titles, captions, figure numbers or credits.
k = the picture number. skip = true (and spots []) when a picture has no structures worth asking. Only name structures you are sure of.`)
	schema := `{"type":"object","properties":{"pictures":{"type":"array","items":{"type":"object","properties":{
"k":{"type":"integer"},"skip":{"type":"boolean"},
"spots":{"type":"array","items":{"type":"object","properties":{"name":{"type":"string"},"x":{"type":"number"},"y":{"type":"number"},
"label_ids":{"type":"array","items":{"type":"string"}},"label_boxes":{"type":"array","items":{"type":"array","items":{"type":"number"}}}},
"required":["name","x","y","label_ids","label_boxes"],"additionalProperties":false}},
"other_label_ids":{"type":"array","items":{"type":"string"}},"other_label_boxes":{"type":"array","items":{"type":"array","items":{"type":"number"}}}},
"required":["k","skip","spots","other_label_ids","other_label_boxes"],"additionalProperties":false}}},"required":["pictures"],"additionalProperties":false}`
	out, c, err := aiCall(picSys, m.blocks, schema, anthropic.BetaOutputConfigEffortMedium, func(n int) {
		if n > 0 {
			step(fmt.Sprintf("Claude is placing the arrows… (%d characters so far)", n))
		}
	})
	cost += c
	if err != nil {
		return nil, cost, err
	}
	raw, _ := json.Marshal(out)
	var res struct {
		Pictures []picAnswer `json:"pictures"`
	}
	json.Unmarshal(raw, &res)
	pics := []any{}
	for _, a := range res.Pictures {
		if a.K < 1 || a.K > len(pages) || a.Skip {
			continue
		}
		pg := pages[a.K-1]
		pc := picBuild(pg, a)
		if pc == nil {
			continue
		}
		pics = append(pics, pc)
	}
	return map[string]any{"pictures": pics}, cost, nil
}

type picAnswer struct {
	K     int  `json:"k"`
	Skip  bool `json:"skip"`
	Spots []struct {
		Name       string      `json:"name"`
		X          float64     `json:"x"`
		Y          float64     `json:"y"`
		LabelIDs   []string    `json:"label_ids"`
		LabelBoxes [][]float64 `json:"label_boxes"`
	} `json:"spots"`
	OtherIDs   []string    `json:"other_label_ids"`
	OtherBoxes [][]float64 `json:"other_label_boxes"`
}

// picBuild: Claude's answer for one picture → covers + spots (0–1), and the picture saved as a blob.
func picBuild(pg picPage, a picAnswer) map[string]any {
	byID := map[string][4]float64{}
	for _, t := range pg.texts {
		byID[t.ID] = t.B
	}
	var hide [][4]float64
	add := func(b [4]float64) int {
		b = [4]float64{math.Max(0, math.Min(b[0], b[2])-0.006), math.Max(0, math.Min(b[1], b[3])-0.005),
			math.Min(1, math.Max(b[0], b[2])+0.006), math.Min(1, math.Max(b[1], b[3])+0.005)}
		if b[2]-b[0] < 0.005 || b[3]-b[1] < 0.005 {
			return -1
		}
		for i, h := range hide {
			if boxIoU(h, b) > 0.6 {
				return i
			}
		}
		hide = append(hide, b)
		return len(hide) - 1
	}
	fromK := func(v []float64) ([4]float64, bool) {
		if len(v) != 4 {
			return [4]float64{}, false
		}
		return [4]float64{v[0] / 1000, v[1] / 1000, v[2] / 1000, v[3] / 1000}, true
	}
	spots := []any{}
	seen := map[string]bool{}
	for _, s := range a.Spots {
		name := strings.TrimSpace(s.Name)
		if name == "" || seen[strings.ToLower(name)] || s.X < 0 || s.X > 1000 || s.Y < 0 || s.Y > 1000 {
			continue
		}
		seen[strings.ToLower(name)] = true
		l := []int{}
		for _, id := range s.LabelIDs {
			if b, ok := byID[id]; ok {
				if i := add(b); i >= 0 {
					l = append(l, i)
				}
			}
		}
		for _, v := range s.LabelBoxes {
			if b, ok := fromK(v); ok {
				if i := add(b); i >= 0 {
					l = append(l, i)
				}
			}
		}
		spots = append(spots, map[string]any{"a": clip(name, 120), "p": []float64{math.Round(s.X) / 1000, math.Round(s.Y) / 1000}, "l": l})
		if len(spots) >= 15 {
			break
		}
	}
	if len(spots) == 0 {
		return nil
	}
	for _, id := range a.OtherIDs {
		if b, ok := byID[id]; ok {
			add(b)
		}
	}
	for _, v := range a.OtherBoxes {
		if b, ok := fromK(v); ok {
			add(b)
		}
	}
	sum := sha256.Sum256(pg.img)
	blob := "pic" + hex.EncodeToString(sum[:12])
	if _, err := os.Stat(filepath.Join(blobDir, blob)); err != nil {
		if os.WriteFile(filepath.Join(blobDir, blob), pg.img, 0o600) != nil {
			return nil
		}
		os.WriteFile(filepath.Join(blobDir, blob+".type"), []byte("image/jpeg"), 0o600)
	}
	hs := make([]any, len(hide))
	for i, b := range hide {
		hs[i] = []float64{r4(b[0]), r4(b[1]), r4(b[2]), r4(b[3])}
	}
	return map[string]any{"img": blob, "ar": r4(float64(pg.h) / float64(pg.w)), "src": pg.src, "hide": hs, "spots": spots}
}

func r4(v float64) float64 { return math.Round(v*10000) / 10000 }

func boxIoU(a, b [4]float64) float64 {
	ix := math.Max(0, math.Min(a[2], b[2])-math.Max(a[0], b[0]))
	iy := math.Max(0, math.Min(a[3], b[3])-math.Max(a[1], b[1]))
	in := ix * iy
	u := (a[2]-a[0])*(a[3]-a[1]) + (b[2]-b[0])*(b[3]-b[1]) - in
	if u <= 0 {
		return 0
	}
	return in / u
}
