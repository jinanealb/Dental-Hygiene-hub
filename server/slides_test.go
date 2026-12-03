package main

import "testing"

func TestSlideRange(t *testing.T) {
	cases := []struct {
		bp       map[string]any
		from, to int
	}{
		{map[string]any{}, 0, 0},
		{map[string]any{"from": 1.0, "to": 18.0}, 1, 18},
		{map[string]any{"from": 19.0, "to": 0.0}, 19, 0},
		{map[string]any{"from": 10.0, "to": 4.0}, 10, 0},
		{map[string]any{"whole": 1.0}, 0, 0},
		{nil, 0, 0},
	}
	for _, c := range cases {
		f, to := slideRange(c.bp)
		if f != c.from || to != c.to {
			t.Errorf("slideRange(%v) = %d,%d want %d,%d", c.bp, f, to, c.from, c.to)
		}
	}
}
