package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseBBox(t *testing.T) {
	x := `<doc><page width="720.000000" height="540.000000"><flow><block>
<line xMin="72.0" yMin="54.0" xMax="144.0" yMax="81.0"><word xMin="72" yMin="54" xMax="100" yMax="81">Enamel</word></line>
<line xMin="360.0" yMin="270.0" xMax="720.0" yMax="297.0"><word>Cemento&amp;enamel</word> <word>junction</word></line>
</block></flow></page></doc>`
	ts := parseBBox(x)
	if len(ts) != 2 || ts[0].ID != "T1" || ts[1].T != "Cemento&enamel junction" || ts[0].B != [4]float64{0.1, 0.1, 0.2, 0.15} {
		t.Fatalf("%+v", ts)
	}
}

func TestPicBuild(t *testing.T) {
	dataDir = t.TempDir()
	blobDir = filepath.Join(dataDir, "blobs")
	os.MkdirAll(blobDir, 0o700)
	pg := picPage{src: map[string]any{"k": "slide", "id": "cv1", "p": 3}, img: []byte("jpeg"), w: 1400, h: 700,
		texts: []picText{{"T1", "Enamel", [4]float64{0.1, 0.1, 0.2, 0.15}}, {"T2", "Dentin", [4]float64{0.5, 0.5, 0.6, 0.55}}}}
	var a picAnswer
	a.K = 1
	a.Spots = append(a.Spots, struct {
		Name       string      `json:"name"`
		X          float64     `json:"x"`
		Y          float64     `json:"y"`
		LabelIDs   []string    `json:"label_ids"`
		LabelBoxes [][]float64 `json:"label_boxes"`
	}{"Enamel", 300, 400, []string{"T1"}, nil}, struct {
		Name       string      `json:"name"`
		X          float64     `json:"x"`
		Y          float64     `json:"y"`
		LabelIDs   []string    `json:"label_ids"`
		LabelBoxes [][]float64 `json:"label_boxes"`
	}{"Pulp", 500, 800, nil, [][]float64{{700, 700, 800, 750}}})
	a.OtherIDs = []string{"T2"}
	pc := picBuild(pg, a)
	if pc == nil || pc["ar"] != 0.5 || len(pc["hide"].([]any)) != 3 || len(pc["spots"].([]any)) != 2 {
		t.Fatalf("%+v", pc)
	}
	sp := pc["spots"].([]any)[1].(map[string]any)
	if sp["a"] != "Pulp" || sp["l"].([]int)[0] != 1 {
		t.Fatalf("%+v", sp)
	}
	if _, err := os.Stat(filepath.Join(blobDir, pc["img"].(string))); err != nil || !validID(pc["img"].(string)) {
		t.Fatal("picture not saved as a valid blob")
	}
}
