# Smoother Pencil writing (option B) — plan, Nov 30 2026

## Her device and what's already done
- iPad 7th generation: A10 chip, 3 GB RAM, 60 Hz screen (no 120 Hz), iPadOS 18.7.x, Apple Pencil 1st gen
  (or Logitech Crayon: no pressure; ask). Scribble is off, matte screen protector on.
- Old iPad = the main limit is the processor and memory, not Safari features. Every millisecond and every big canvas counts.
- Done Nov 30: first stroke on an empty page is visible while writing; lighter work after each stroke; predicted points
  (iPadOS 18.2+ has them); saving waits until the Pencil lifts; 4 pens + Stabilize slider.

## Steps (each one deployed on its own so she can feel the difference)

### 1. Speed meter (measure, don't guess)
- Hidden panel (tap the "Saved" label 5 times): events per second, points per event, our time per event (ms),
  slow frames while writing, whether predicted points arrive, memory used by canvases.
- "Send to Claude" button saves the numbers to doc `data/users/local/inkstats` so they can be read from the server.
- She writes for ~30 s on a lecture slide and on a blank page, before and after each step.

### 2. Nothing moves or loads while the Pencil is down
- Palm / finger can't scroll the page while writing (and ~0.4 s after the Pencil lifts); scroll momentum stops when
  the Pencil lands (otherwise ink lands in the wrong place or the stroke breaks).
- Slides that come into view wait to render until the Pencil lifts; the server check (refresh) waits too.

### 3. Memory diet for a 3 GB iPad
- One live drawing layer instead of two (the "tail" layer is merged: clear the tail area, redraw the last pieces).
- Pre-render fewer pages ahead (120% → ~60% of a screen) and slightly lower slide sharpness cap on 3 GB iPads
  (3.6 → ~2.6 million pixels; barely visible at normal zoom). Fewer and smaller canvases = faster screen updates and no
  silently blank canvases when Safari runs out of canvas memory.

### 4. Ink that looks like a real pen
- Ballpoint and fountain drawn as one smooth shape per stroke (variable width from pressure, tapered start and end,
  no bumps where pieces join), like perfect-freehand / tldraw. Same shape while writing and after lifting (no jump).
- Pencil 1st gen pressure is often wrong for the first few points: ramp it in. Crayon (no pressure): simulate from speed.
- Old strokes keep drawing as before (only new strokes get the new look).

### 5. Later / only if wanted
- Pencil tilt: shading with the side of the tip, chisel highlighter.
- Sharp ink and slides when zoomed past 2× (draw only the visible part at full sharpness).

## Testing
- WebKit (Playwright) on a copy of the data for every step: strokes saved, undo, eraser, lasso, side by side, books.
- Real feel: her iPad + the speed meter numbers.
