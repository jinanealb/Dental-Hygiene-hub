/* ================= Ink engine (notebooks + Books Pencil) =================
   Instant writing: the stroke under the Pencil is drawn straight onto a small "live" canvas in the same event that
   reports the Pencil's movement; finished strokes go onto the page canvas once. Nothing reloads or redraws
   other strokes while you write. Strokes are saved through an outbox kept on the device (IndexedDB), so writing
   offline is safe; the server keeps one append-only file per notebook (/api/ink).

   Stroke: {id, t: tool, c: colour, w: width as a fraction of page width, d: [x, y, pressure×100, …]}
   x and y are in page-width units ×10000 (so y can pass 10000 on tall pages). */
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const DPR_CAP = () => Math.min(window.devicePixelRatio || 1, 2);

/* ---------- pens, colours, prefs ---------- */
const PENS = {
  ball: { n: "Ballpoint", w: 0.0019 },
  gel: { n: "Gel pen", w: 0.0031 },
  fountain: { n: "Fountain", w: 0.0045 },
  rainbow: { n: "Rainbow", w: 0.0036 },
  neon: { n: "Neon", w: 0.0032 },
  hl: { n: "Highlighter", w: 0.017 },
};
const PALETTE = [
  ["Classic", [["#1F2A44", "Black"], ["#2563EB", "Blue"], ["#C62828", "Red"], ["#15803D", "Green"], ["#7C3AED", "Purple"]]],
  ["Pastel", [["#F28DB2", "Pink"], ["#B39DEB", "Lilac"], ["#7FD8B4", "Mint"], ["#86C5F0", "Baby blue"], ["#FFB088", "Peach"]]],
  ["Bright", [["#FF2D87", "Hot pink"], ["#FF7A00", "Orange"], ["#00B8D9", "Aqua"], ["#5CC22B", "Lime"], ["#8B5CF6", "Violet"]]],
];
const HL_COLS = [["#FFE45C", "Yellow"], ["#FF9EC7", "Pink"], ["#9EEB8F", "Green"], ["#8FD0FF", "Blue"], ["#FFC285", "Orange"], ["#D2B6FF", "Purple"]];
const INKP = {
  tool: "ball", col: { ball: "#1F2A44", gel: "#2563EB", fountain: "#1F2A44", neon: "#FF2D87", hl: "#FFE45C" },
  size: { ball: 1, gel: 1, fountain: 1, rainbow: 1, neon: 1, hl: 1 }, recent: ["#1F2A44", "#2563EB", "#C62828", "#F28DB2"], stab: 0.55,
};
try { const v = JSON.parse(localStorage.getItem("cs-ink2") || "{}"); for (const k of ["tool", "stab"]) if (v[k] != null) INKP[k] = v[k]; for (const k of ["col", "size"]) Object.assign(INKP[k], v[k] || {}); if (Array.isArray(v.recent)) INKP.recent = v.recent.slice(0, 5); } catch (e) {}
if (!PENS[INKP.tool] && INKP.tool !== "eraser" && INKP.tool !== "lasso") INKP.tool = "ball";
const saveInkPrefs = () => { try { localStorage.setItem("cs-ink2", JSON.stringify({ tool: INKP.tool, col: INKP.col, size: INKP.size, recent: INKP.recent, stab: INKP.stab })); } catch (e) {} };
const SIZES = [[0.65, "Fine"], [1, "Medium"], [1.6, "Bold"]];

/* ---------- drawing ---------- */
const hueAt = (h0, cum) => (h0 + cum * 0.1) % 360;          // rainbow: ~1000° across a page width
const pf = pr => Math.min(1, Math.max(0, pr) / 0.6);
function penWidth(t, W, pr, ang) {
  switch (t) {
    case "ball": return W * (0.7 + 0.6 * pf(pr));
    case "gel": return W * (0.85 + 0.3 * pf(pr));
    case "fountain": return W * (0.16 + 0.84 * Math.abs(Math.sin(ang + Math.PI / 4))) * (0.85 + 0.3 * pf(pr));
    default: return W * (0.9 + 0.2 * pf(pr));
  }
}
// per-point state (smoothed pressure, direction, length so far), extended as points arrive
function strokeState(s) {
  const d = s.d, n = d.length / 3; let st = s._st;
  if (!st || st.n > n) st = s._st = { n: 0, pr: [], ang: [], cum: [] };
  for (let i = st.n; i < n; i++) {
    const p = d[i * 3 + 2] / 100;
    st.pr[i] = i ? st.pr[i - 1] + (p - st.pr[i - 1]) * 0.35 : p;
    st.cum[i] = i ? st.cum[i - 1] + Math.hypot(d[i * 3] - d[i * 3 - 3], d[i * 3 + 1] - d[i * 3 - 2]) : 0;
  }
  // direction at i uses neighbours i-1 and i+1, so the previous point's angle changes when a new point arrives
  for (let i = Math.max(0, st.n - 1); i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    st.ang[i] = Math.atan2(d[b * 3 + 1] - d[a * 3 + 1], d[b * 3] - d[a * 3]);
  }
  st.n = n; return st;
}
const isPathPen = t => t === "hl" || t === "neon";
// pieces: 0 = P0→M0, j = M(j-1)→M(j) curving through Pj, n-1 = M(n-2)→P(n-1)
function drawPieces(ctx, s, K, a, b) {
  const d = s.d, n = d.length / 3; if (!n) return;
  const st = strokeState(s), W = s.w * 10000 * K;
  const X = i => d[i * 3] * K, Y = i => d[i * 3 + 1] * K;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (n === 1) {
    ctx.fillStyle = s.t === "rainbow" ? `hsl(${hueAt(s.h || 330, 0)},90%,60%)` : s.c;
    ctx.beginPath(); ctx.arc(X(0), Y(0), penWidth(s.t, W, st.pr[0], 0) / 2, 0, 7); ctx.fill(); return;
  }
  for (let j = Math.max(0, a); j <= Math.min(b, n - 1); j++) {
    ctx.lineWidth = penWidth(s.t, W, st.pr[j], st.ang[j]);
    ctx.strokeStyle = s.t === "rainbow" ? `hsl(${hueAt(s.h || 330, st.cum[j])},90%,60%)` : s.c;
    ctx.beginPath();
    if (j === 0) { ctx.moveTo(X(0), Y(0)); ctx.lineTo((X(0) + X(1)) / 2, (Y(0) + Y(1)) / 2); }
    else if (j === n - 1) { ctx.moveTo((X(n - 2) + X(n - 1)) / 2, (Y(n - 2) + Y(n - 1)) / 2); ctx.lineTo(X(n - 1), Y(n - 1)); }
    else { ctx.moveTo((X(j - 1) + X(j)) / 2, (Y(j - 1) + Y(j)) / 2); ctx.quadraticCurveTo(X(j), Y(j), (X(j) + X(j + 1)) / 2, (Y(j) + Y(j + 1)) / 2); }
    ctx.stroke();
  }
}
function tracePath(ctx, d, K) {
  const n = d.length / 3, X = i => d[i * 3] * K, Y = i => d[i * 3 + 1] * K;
  ctx.beginPath(); ctx.moveTo(X(0), Y(0));
  if (n === 1) { ctx.lineTo(X(0) + 0.01, Y(0)); return; }
  for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
  ctx.lineTo(X(n - 1), Y(n - 1));
}
function drawPathPen(ctx, s, K, extra) {
  const d = extra ? s.d.concat(extra) : s.d; if (!d.length) return;
  const W = s.w * 10000 * K;
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (s.t === "hl") { ctx.globalAlpha = 0.42; ctx.strokeStyle = s.c; ctx.lineWidth = W; tracePath(ctx, d, K); ctx.stroke(); }
  else { // neon: coloured glow + bright core
    ctx.shadowColor = s.c; ctx.shadowBlur = W * 2.2; ctx.strokeStyle = s.c; ctx.lineWidth = W; tracePath(ctx, d, K); ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = "rgba(255,255,255,.88)"; ctx.lineWidth = W * 0.34; ctx.stroke();
  }
  ctx.restore();
}
function drawStroke(ctx, s, K) { if (isPathPen(s.t)) drawPathPen(ctx, s, K); else drawPieces(ctx, s, K, 0, s.d.length / 3 - 1); }

/* ---------- local store + outbox ---------- */
const inkIDB = (() => {
  let p = null;
  const open = () => p || (p = new Promise((res, rej) => { const r = indexedDB.open("chairside-ink", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => { p = null; rej(r.error); }; }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction("kv", mode); const r = fn(t.objectStore("kv")); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return { get: k => tx("readonly", s => s.get(k)).catch(() => undefined), put: (k, v) => tx("readwrite", s => s.put(v, k)).catch(e => console.warn(e)) };
})();
const clean = s => { const o = {}; for (const k in s) if (k[0] !== "_") o[k] = s[k]; return o; };
const InkStore = {
  nbs: new Map(), out: null, sent: [], flushing: false, flushT: 0, status: "ok",
  async outbox() { if (!this.out) { this.out = (await inkIDB.get("outbox")) || []; } return this.out; },
  nb(id) {
    let nb = this.nbs.get(id);
    if (!nb) { nb = { id, pages: new Map(), surfaces: new Set(), ready: null, undo: [], redo: [] }; this.nbs.set(id, nb); }
    return nb;
  },
  page(nb, key) { let a = nb.pages.get(key); if (!a) { a = []; nb.pages.set(key, a); } return a; },
  applyOp(nb, op) {
    const arr = this.page(nb, op.p);
    if (op.o === "a") { const i = arr.findIndex(x => x.id === op.id); if (i >= 0) arr[i] = op.s; else arr.push(op.s); }
    else if (op.o === "d") { const i = arr.findIndex(x => x.id === op.id); if (i >= 0) arr.splice(i, 1); }
    else if (op.o === "x") arr.length = 0;
  },
  // open a notebook: device copy first (instant, works offline), then the server's, with this device's unsent writing on top
  open(id) {
    const nb = this.nb(id);
    if (!nb.ready) nb.ready = (async () => {
      const cached = await inkIDB.get("nb:" + id);
      if (cached && !nb.loaded) { nb.pages = new Map(Object.entries(cached)); for (const op of (await this.outbox()).filter(o => o.nb === id)) this.applyOp(nb, op); this.redrawAll(nb); }
      await this.refresh(id);
    })();
    return nb.ready;
  },
  async refresh(id) {
    const nb = this.nb(id), t0 = Date.now();
    try {
      const r = await fetch("/api/ink?nb=" + encodeURIComponent(id), { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const before = this.sig(nb);
      nb.pages = new Map(Object.entries(j.pages || {}));
      for (const op of (await this.outbox()).filter(o => o.nb === id)) this.applyOp(nb, op);
      for (const x of this.sent) if (x.nb === id && x.at >= t0 - 2000) this.applyOp(nb, x);
      nb.loaded = true;
      const after = this.sig(nb);
      for (const sf of nb.surfaces) if (before.get(sf.key) !== after.get(sf.key)) sf.redraw();
      this.saveCache(nb);
    } catch (e) { /* offline: keep the device copy */ }
  },
  sig(nb) { const m = new Map(); for (const [k, a] of nb.pages) m.set(k, a.map(s => s.id + ":" + s.d.length + ":" + s.c).join(",")); return m; },
  redrawAll(nb) { for (const sf of nb.surfaces) sf.redraw(); },
  saveCache(nb) { clearTimeout(nb.cacheT); nb.cacheT = setTimeout(() => { const o = {}; for (const [k, a] of nb.pages) if (a.length) o[k] = a.map(clean); inkIDB.put("nb:" + nb.id, o); }, 800); },
  async write(nb, ops) {
    const out = await this.outbox();
    for (const op of ops) { op.nb = nb.id; if (op.s) op.s = clean(op.s); out.push(op); }
    inkIDB.put("outbox", out); this.saveCache(nb); this.kick(0);
  },
  kick(ms) { clearTimeout(this.flushT); this.flushT = setTimeout(() => this.flush(), ms); },
  async flush() {
    if (this.flushing) { this.kick(300); return; }
    const out = await this.outbox(); if (!out.length) { this.setStatus("ok"); return; }
    this.flushing = true;
    const batch = out.slice(0, 400), by = new Map();
    for (const op of batch) { if (!by.has(op.nb)) by.set(op.nb, []); by.get(op.nb).push(op); }
    let okN = 0;
    try {
      for (const [nb, ops] of by) {
        const r = await fetch("/api/ink?nb=" + encodeURIComponent(nb), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ops: ops.map(({ nb, at, ...o }) => o) }) });
        if (r.status === 401) { location.assign("/login"); throw new Error("signed out"); }
        if (!r.ok) throw new Error("HTTP " + r.status);
        const now = Date.now();
        for (const op of ops) { op.at = now; this.sent.push(op); }
        okN += ops.length;
        const done = new Set(ops); this.out = (await this.outbox()).filter(o => !done.has(o));
        inkIDB.put("outbox", this.out);
      }
      this.sent = this.sent.filter(x => x.at > Date.now() - 60000);
      this.setStatus(this.out.length ? "saving" : "ok");
      if (this.out.length) this.kick(0);
    } catch (e) { this.setStatus("offline"); this.kick(navigator.onLine === false ? 15000 : 5000); }
    this.flushing = false; void okN;
  },
  setStatus(s) { if (this.status === s) return; this.status = s; document.querySelectorAll(".inkSave").forEach(el => { el.dataset.s = s; el.textContent = s === "offline" ? "Offline · saved on this iPad" : s === "saving" ? "Saving…" : "Saved"; }); },
};
addEventListener("online", () => InkStore.kick(0));
document.addEventListener("visibilitychange", () => { if (!document.hidden) { InkStore.kick(0); for (const nb of InkStore.nbs.values()) if (nb.surfaces.size) InkStore.refresh(nb.id); } });
InkStore.outbox().then(o => { if (o.length) InkStore.kick(1000); });

/* ---------- a page you can write on ---------- */
class InkSurface {
  // host: element covering the page (position:absolute/relative); aspect = height / width
  constructor(nb, key, host, aspect, opts = {}) {
    this.nb = nb; this.key = key; this.host = host; this.aspect = aspect; this.extra = opts.extra || null;
    this.cv = document.createElement("canvas"); this.cv.className = "inkC"; host.append(this.cv);
    nb.surfaces.add(this); this.resize();
  }
  strokes() { const own = this.nb.pages.get(this.key) || []; return this.extra ? this.extra().concat(own) : own; }
  // the canvas only takes memory while the page has writing (or is being written on)
  resize() {
    const w = this.host.clientWidth || 1, hgt = w * this.aspect;
    let dpr = DPR_CAP(); const maxPx = IS_IOS ? 3.6e6 : 9e6; if (w * hgt * dpr * dpr > maxPx) dpr = Math.sqrt(maxPx / (w * hgt));
    this.tw = Math.max(1, Math.round(w * dpr)); this.th = Math.max(1, Math.round(hgt * dpr)); this.K = this.tw / 10000;
    this.redraw();
  }
  full() { if (this.cv.width !== this.tw || this.cv.height !== this.th) { this.cv.width = this.tw; this.cv.height = this.th; return true; } return false; }
  redraw() {
    const list = this.strokes();
    if (!list.length && !this.busy) { if (this.cv.width !== 1) this.cv.width = this.cv.height = 1; return; }
    this.full(); const c = this.cv.getContext("2d"); c.clearRect(0, 0, this.cv.width, this.cv.height);
    for (const s of list) if (!s._hidden) drawStroke(c, s, this.K);
  }
  drawOne(s) { if (this.full()) this.redraw(); else drawStroke(this.cv.getContext("2d"), s, this.K); }
  release() { this.nb.surfaces.delete(this); this.cv.width = this.cv.height = 0; this.cv.remove(); }
}

/* ---------- pen input ---------- */
const LIVE = { cv: null, tail: null };
function liveCanvases(sf) {
  if (sf.full()) sf.redraw();
  for (const k of ["cv", "tail"]) {
    if (!LIVE[k]) { LIVE[k] = document.createElement("canvas"); LIVE[k].className = "inkC live"; }
    if (LIVE[k].parentNode !== sf.host) sf.host.append(LIVE[k]);
    if (LIVE[k].width !== sf.cv.width || LIVE[k].height !== sf.cv.height) { LIVE[k].width = sf.cv.width; LIVE[k].height = sf.cv.height; }
    else LIVE[k].getContext("2d").clearRect(0, 0, LIVE[k].width, LIVE[k].height);
  }
}
function pointIn(poly, x, y) { let c = false; for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) { const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function segDist2(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); const x = ax + t * dx - px, y = ay + t * dy - py; return x * x + y * y; }
function strokeHit(s, x, y, R) {
  const d = s.d, n = d.length / 3, r = R + s.w * 5000, r2 = r * r;
  if (n === 1) return (d[0] - x) ** 2 + (d[1] - y) ** 2 < r2;
  for (let i = 1; i < n; i++) if (segDist2(x, y, d[i * 3 - 3], d[i * 3 - 2], d[i * 3], d[i * 3 + 1]) < r2) return true;
  return false;
}
function bboxOf(list) { let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (const s of list) { const pad = s.w * 5000; for (let i = 0; i < s.d.length; i += 3) { a = Math.min(a, s.d[i] - pad); b = Math.min(b, s.d[i + 1] - pad); c = Math.max(c, s.d[i] + pad); e = Math.max(e, s.d[i + 1] + pad); } } return [a, b, c, e]; }

/* Ink input on a container. cfg: { el, enabled(), resolve(e) -> InkSurface|null, onChange() } */
function inkInput(cfg) {
  let cur = null;
  const unitsOf = (r, ev) => [((ev.clientX - r.left) / r.width) * 10000, ((ev.clientY - r.top) / r.width) * 10000];
  const press = ev => Math.round((ev.pointerType === "pen" ? (ev.pressure || 0.5) : 0.5) * 100);
  const sel = { sf: null, ids: [], box: null, el: null };
  const clearSel = () => { if (sel.el) sel.el.remove(); sel.sf = null; sel.ids = []; sel.el = null; cfg.onChange && cfg.onChange(); };
  const showSel = () => {
    if (sel.el) sel.el.remove(); sel.el = null;
    const list = (sel.sf.nb.pages.get(sel.sf.key) || []).filter(s => sel.ids.includes(s.id));
    if (!list.length) { clearSel(); return; }
    const [a, b, c, e] = sel.box = bboxOf(list), H = 10000 * sel.sf.aspect;
    sel.el = h("div", { class: "inkSel", style: { left: a / 100 + "%", top: b / H * 100 + "%", width: (c - a) / 100 + "%", height: (e - b) / H * 100 + "%" } });
    sel.sf.host.append(sel.el); cfg.onChange && cfg.onChange();
  };
  const api = {
    sel, clearSel,
    deleteSel() { if (!sel.sf) return; const nb = sel.sf.nb, arr = nb.pages.get(sel.sf.key) || [], gone = arr.filter(s => sel.ids.includes(s.id)); inkDelete(sel.sf, gone); clearSel(); },
    recolorSel(c) {
      if (!sel.sf) return false; const nb = sel.sf.nb, arr = nb.pages.get(sel.sf.key) || [];
      const before = [], after = [];
      for (const s of arr) if (sel.ids.includes(s.id) && !s.legacy && s.t !== "rainbow") { before.push({ ...s, _st: null }); s.c = c; after.push(s); }
      if (!after.length) return true;
      InkStore.write(nb, after.map(s => ({ o: "a", p: sel.sf.key, id: s.id, s })));
      pushUndo(nb, { k: "put", p: sel.sf.key, before, after: after.map(s => ({ ...s })) }); sel.sf.redraw(); return true;
    },
  };
  function begin(e) {
    if (!cfg.enabled() || e.pointerType === "touch" || e.button > 0) return;
    const sf = cfg.resolve(e); if (!sf) return;
    e.preventDefault(); e.stopPropagation();
    try { cfg.el.setPointerCapture(e.pointerId); } catch (err) {}
    const r = sf.host.getBoundingClientRect(), [x, y] = unitsOf(r, e), tool = INKP.tool;
    if (tool === "eraser") { cur = { mode: "erase", sf, r, gone: [] }; eraseAt(x, y); return; }
    if (tool === "lasso") {
      if (sel.sf === sf && sel.box && x >= sel.box[0] && x <= sel.box[2] && y >= sel.box[1] && y <= sel.box[3]) {
        const list = sf.strokes().filter(s => sel.ids.includes(s.id) && !s.legacy);
        liveCanvases(sf); for (const s of list) s._hidden = true; sf.redraw();
        cur = { mode: "move", sf, r, x0: x, y0: y, dx: 0, dy: 0, list }; moveDraw(); return;
      }
      clearSel(); liveCanvases(sf); cur = { mode: "lasso", sf, r, poly: [x, y] }; return;
    }
    if (sel.sf) clearSel();
    liveCanvases(sf);
    const pen = PENS[tool];
    const s = { id: uid36("k"), t: tool, c: tool === "rainbow" ? "" : INKP.col[tool], w: Math.round(pen.w * INKP.size[tool] * 1e5) / 1e5, d: [Math.round(x), Math.round(y), press(e)] };
    if (tool === "rainbow") s.h = Math.round(Math.random() * 360);
    cur = { mode: "pen", sf, r, s, sm: { x, y, t: e.timeStamp }, raw: [x, y, press(e)], drawn: -1 };
    paintLive();
  }
  function moveDraw() {
    const lc = LIVE.cv.getContext("2d"), K = cur.sf.K; lc.clearRect(0, 0, LIVE.cv.width, LIVE.cv.height);
    lc.save(); lc.translate(cur.dx * K, cur.dy * K); for (const s of cur.list) drawStroke(lc, s, K); lc.restore();
    sel.el.style.transform = `translate(${cur.dx / 10000 * cur.r.width}px, ${cur.dy / 10000 * cur.r.width}px)`;
  }
  function eraseAt(x, y) {
    const sf = cur.sf, R = 110, hit = sf.strokes().filter(s => !s._hidden && strokeHit(s, x, y, R));
    if (!hit.length) return;
    for (const s of hit) { s._hidden = true; cur.gone.push(s); }
    if (!cur.raf) cur.raf = requestAnimationFrame(() => { if (cur) cur.raf = 0; sf.redraw(); });
  }
  // clear only the area a previous drawing touched (whole-canvas clears are costly on big pages)
  function clearBox(ctx, b) { if (b) ctx.clearRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); }
  function boxOf(d, K, pad) { let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (let i = 0; i < d.length; i += 3) { a = Math.min(a, d[i]); b = Math.min(b, d[i + 1]); c = Math.max(c, d[i]); e = Math.max(e, d[i + 1]); } return [a * K - pad, b * K - pad, c * K + pad, e * K + pad]; }
  function paintLive() {
    const { s, sf } = cur, K = sf.K, n = s.d.length / 3;
    const lc = LIVE.cv.getContext("2d"), tc = LIVE.tail.getContext("2d");
    const tail = [Math.round(cur.raw[0]), Math.round(cur.raw[1]), cur.raw[2]];
    const pad = s.w * 10000 * K * (s.t === "neon" ? 4 : 1.5) + 4;
    if (isPathPen(s.t)) { const d = s.d.concat(tail), bx = boxOf(d, K, pad); if (cur.box) bx[0] = Math.min(bx[0], cur.box[0]), bx[1] = Math.min(bx[1], cur.box[1]), bx[2] = Math.max(bx[2], cur.box[2]), bx[3] = Math.max(bx[3], cur.box[3]); clearBox(lc, bx); cur.box = bx; drawPathPen(lc, s, K, tail); return; }
    if (n - 2 > cur.drawn) { drawPieces(lc, s, K, cur.drawn + 1, n - 2); cur.drawn = n - 2; }
    clearBox(tc, cur.tbox);
    const i0 = Math.max(0, n - 2), st = strokeState(s);
    const t = { ...s, d: s.d.slice(i0 * 3).concat(tail), _st: null };
    t.d[2] = Math.round(st.pr[i0] * 100); if (s.t === "rainbow") t.h = hueAt(s.h || 330, st.cum[i0]);
    const tn = t.d.length / 3; cur.tbox = boxOf(t.d, K, pad); drawPieces(tc, t, K, n >= 2 ? 1 : 0, tn - 1);
  }
  function move(e) {
    if (!cur) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (cur.mode === "erase") { for (const ev of evs) { const [x, y] = unitsOf(cur.r, ev); eraseAt(x, y); } return; }
    if (cur.mode === "lasso") {
      for (const ev of evs) { const [x, y] = unitsOf(cur.r, ev); cur.poly.push(x, y); }
      const lc = LIVE.cv.getContext("2d"), K = cur.sf.K; lc.clearRect(0, 0, LIVE.cv.width, LIVE.cv.height);
      lc.save(); lc.setLineDash([6, 5]); lc.lineWidth = 1.5 * DPR_CAP(); lc.strokeStyle = "#7c3aed"; lc.beginPath();
      for (let i = 0; i < cur.poly.length; i += 2) lc[i ? "lineTo" : "moveTo"](cur.poly[i] * K, cur.poly[i + 1] * K); lc.stroke(); lc.restore(); return;
    }
    if (cur.mode === "move") { const [x, y] = unitsOf(cur.r, evs[evs.length - 1]); cur.dx = x - cur.x0; cur.dy = y - cur.y0; moveDraw(); return; }
    const { s, sm } = cur;
    for (const ev of evs) {
      const [rx, ry] = unitsOf(cur.r, ev), p = press(ev); cur.raw = [rx, ry, p];
      const keep = Math.pow(INKP.stab, Math.min(4, Math.max(0, ev.timeStamp - sm.t) / 16.7)); sm.t = ev.timeStamp;
      sm.x += (rx - sm.x) * (1 - keep); sm.y += (ry - sm.y) * (1 - keep);
      const n = s.d.length, dx = sm.x - s.d[n - 3], dy = sm.y - s.d[n - 2];
      if (dx * dx + dy * dy < (s.t === "hl" ? 400 : 30)) { s.d[n - 1] = Math.max(s.d[n - 1], p); continue; }
      s.d.push(Math.round(sm.x), Math.round(sm.y), p);
    }
    paintLive();
  }
  function end() {
    const c = cur; cur = null; if (!c) return;
    if (c.mode === "erase") { if (c.raf) cancelAnimationFrame(c.raf); for (const s of c.gone) delete s._hidden; if (c.gone.length) inkDelete(c.sf, c.gone); else c.sf.redraw(); return; }
    if (c.mode === "lasso") {
      LIVE.cv.getContext("2d").clearRect(0, 0, LIVE.cv.width, LIVE.cv.height);
      if (c.poly.length < 6) return;
      const ids = c.sf.strokes().filter(s => { let n = 0, inn = 0; for (let i = 0; i < s.d.length; i += 3) { n++; if (pointIn(c.poly, s.d[i], s.d[i + 1])) inn++; } return n && inn / n >= 0.6; }).map(s => s.id);
      if (!ids.length) return; sel.sf = c.sf; sel.ids = ids; showSel(); return;
    }
    if (c.mode === "move") {
      const dx = Math.round(c.dx), dy = Math.round(c.dy); sel.el.style.transform = "";
      for (const s of c.list) delete s._hidden;
      LIVE.cv.getContext("2d").clearRect(0, 0, LIVE.cv.width, LIVE.cv.height);
      if (Math.abs(dx) + Math.abs(dy) < 4) { c.sf.redraw(); return; }
      inkMove(c.sf, sel.ids, dx, dy); showSel(); return;
    }
    const { s, sf } = c;
    // catch up: finish where the Pencil lifted
    const n = s.d.length, [x1, y1, p1] = c.raw, x0 = s.d[n - 3], y0 = s.d[n - 2], dist = Math.hypot(x1 - x0, y1 - y0);
    if (dist > 6) { const k = Math.min(4, Math.ceil(dist / 30)); for (let i = 1; i <= k; i++) s.d.push(Math.round(x0 + (x1 - x0) * i / k), Math.round(y0 + (y1 - y0) * i / k), p1); }
    if (s.d.length > 3000 * 3) s.d.length = 3000 * 3;
    s._st = null;
    inkAdd(sf, s);                         // draws onto the page canvas…
    const bx = boxOf(s.d, sf.K, s.w * 10000 * sf.K * 4 + 8); clearBox(LIVE.cv.getContext("2d"), bx); clearBox(LIVE.tail.getContext("2d"), bx); // …then clears the live layer in the same frame
    if (INKP.tool !== "rainbow" && s.c) { INKP.recent = [s.c, ...INKP.recent.filter(x => x !== s.c)].slice(0, 5); saveInkPrefs(); }
  }
  cfg.el.addEventListener("pointerdown", begin, true);
  cfg.el.addEventListener("pointermove", move, true);
  cfg.el.addEventListener("pointerup", e => { if (cur) { e.preventDefault(); e.stopPropagation(); end(); } }, true);
  cfg.el.addEventListener("pointercancel", () => { if (cur) end(); }, true);
  // iPad: the Pencil must not scroll the page; fingers still do
  const guard = e => { if (cfg.enabled() && [...e.touches].some(t => t.touchType === "stylus")) e.preventDefault(); };
  cfg.el.addEventListener("touchstart", guard, { passive: false });
  cfg.el.addEventListener("touchmove", guard, { passive: false });
  return api;
}

/* ---------- edits (with undo) ---------- */
function pushUndo(nb, a) { nb.undo.push(a); if (nb.undo.length > 100) nb.undo.shift(); nb.redo = []; inkToolbarSync(); }
function inkAdd(sf, s) {
  const nb = sf.nb; InkStore.page(nb, sf.key).push(s); sf.drawOne(s);
  InkStore.write(nb, [{ o: "a", p: sf.key, id: s.id, s }]); pushUndo(nb, { k: "add", p: sf.key, list: [s] });
}
function inkDelete(sf, list) {
  const nb = sf.nb, own = list.filter(s => !s.legacy), legacy = list.filter(s => s.legacy);
  const arr = InkStore.page(nb, sf.key), ids = new Set(own.map(s => s.id));
  for (let i = arr.length - 1; i >= 0; i--) if (ids.has(arr[i].id)) arr.splice(i, 1);
  if (own.length) InkStore.write(nb, own.map(s => ({ o: "d", p: sf.key, id: s.id })));
  for (const s of legacy) s.legacy.remove();
  pushUndo(nb, { k: "del", p: sf.key, list }); sf.redraw();
}
function inkMove(sf, ids, dx, dy) {
  const nb = sf.nb, arr = nb.pages.get(sf.key) || [], before = [], after = [];
  for (const s of arr) if (ids.includes(s.id) && !s.legacy) { before.push({ ...s, d: s.d.slice(), _st: null }); for (let i = 0; i < s.d.length; i += 3) { s.d[i] += dx; s.d[i + 1] += dy; } s._st = null; after.push(s); }
  if (!after.length) return;
  InkStore.write(nb, after.map(s => ({ o: "a", p: sf.key, id: s.id, s }))); pushUndo(nb, { k: "put", p: sf.key, before, after: after.map(s => ({ ...s, d: s.d.slice() })) }); sf.redraw();
}
function inkUndoRedo(nb, redo) {
  const a = (redo ? nb.redo : nb.undo).pop(); if (!a) return;
  (redo ? nb.undo : nb.redo).push(a);
  const arr = InkStore.page(nb, a.p), ops = [];
  const add = list => { for (const s of list) { if (s.legacy) { s.legacy.restore(); continue; } if (!arr.some(x => x.id === s.id)) arr.push(s); ops.push({ o: "a", p: a.p, id: s.id, s }); } };
  const del = list => { for (const s of list) { if (s.legacy) { s.legacy.remove(); continue; } const i = arr.findIndex(x => x.id === s.id); if (i >= 0) arr.splice(i, 1); ops.push({ o: "d", p: a.p, id: s.id }); } };
  const put = list => { for (const s0 of list) { const s = { ...s0, d: s0.d.slice(), _st: null }; const i = arr.findIndex(x => x.id === s.id); if (i >= 0) arr[i] = s; else arr.push(s); ops.push({ o: "a", p: a.p, id: s.id, s }); } };
  if (a.k === "add") (redo ? add : del)(a.list); else if (a.k === "del") (redo ? del : add)(a.list); else put(redo ? a.after : a.before);
  if (ops.length) InkStore.write(nb, ops);
  for (const sf of nb.surfaces) if (sf.key === a.p) sf.redraw();
  inkToolbarSync();
}

/* ---------- toolbar (shared) ---------- */
const PEN_ICON = (tool, col) => {
  const tip = tool === "rainbow" ? "url(#inkRainbow)" : col;
  const body = { ball: "M9 3h6v12l-3 6-3-6z", gel: "M8.5 3h7v12l-3.5 6-3.5-6z", fountain: "M12 2c3 3 4 7 4 11l-4 8-4-8c0-4 1-8 4-11z", rainbow: "M9 3h6v12l-3 6-3-6z", neon: "M9 3h6v12l-3 6-3-6z", hl: "M7.5 3h9v10l-2 3v5h-5v-5l-2-3z" }[tool];
  const tipPath = { ball: "M10 15h4l-2 6z", gel: "M9.5 15h5L12 21z", fountain: "M9.6 14.5h4.8L12 21z", rainbow: "M10 15h4l-2 6z", neon: "M10 15h4l-2 6z", hl: "M9.5 16h5v5h-5z" }[tool];
  return `<svg viewBox="0 0 24 24" class="penI ${tool}"><path d="${body}" fill="#fff" stroke="#3b3950" stroke-width="1.2" stroke-linejoin="round"/><path d="${tipPath}" fill="${tip}" stroke="#3b3950" stroke-width="1" stroke-linejoin="round"/><rect x="${tool === "hl" ? 7.5 : 9}" y="6" width="${tool === "hl" ? 9 : 6}" height="3" fill="${tip}" opacity=".9"/></svg>`;
};
const TB = new Set();
function inkToolbarSync() { for (const t of TB) if (t.isConnected) t._render(); else TB.delete(t); }
/* opts: { nb(), input, onDone?, extraLeft?: [nodes], extraRight?: [nodes] } */
function inkToolbar(opts) {
  const el = h("div", { class: "inkTB", role: "toolbar", "aria-label": "Pens" });
  let pop = null;
  const closePop = () => { if (pop) { pop.remove(); pop = null; } };
  const setTool = k => { INKP.tool = k; saveInkPrefs(); if (k !== "lasso") opts.input && opts.input.clearSel(); closePop(); inkToolbarSync(); };
  const setCol = c => {
    if (opts.input && opts.input.sel.sf && opts.input.recolorSel(c)) { closePop(); return; }
    const t = PENS[INKP.tool] && INKP.tool !== "rainbow" ? INKP.tool : "ball"; if (t !== INKP.tool) INKP.tool = t;
    INKP.col[t] = c; if (t !== "hl") INKP.recent = [c, ...INKP.recent.filter(x => x !== c)].slice(0, 5); saveInkPrefs(); closePop(); inkToolbarSync();
  };
  el._render = () => {
    const t = INKP.tool, nb = opts.nb && opts.nb(), sel = opts.input && opts.input.sel.sf;
    const toolBtn = (k, label, svg) => h("button", { class: "tb" + (t === k ? " on" : ""), title: label, "aria-label": label, "aria-pressed": t === k ? "true" : "false", onclick: () => setTool(k), html: svg });
    const pens = Object.keys(PENS).map(k => toolBtn(k, PENS[k].n, PEN_ICON(k, k === "rainbow" ? "" : INKP.col[k])));
    const eraser = toolBtn("eraser", "Eraser", '<svg viewBox="0 0 24 24" class="penI"><path d="M4.5 15.5 13 7l5.5 5.5-7 7H8z" fill="#fde2ec" stroke="#3b3950" stroke-width="1.2" stroke-linejoin="round"/><path d="M8 19.5h11" stroke="#3b3950" stroke-width="1.2" stroke-linecap="round"/><path d="m9 11 5.5 5.5" stroke="#3b3950" stroke-width="1.2"/></svg>');
    const lasso = toolBtn("lasso", "Lasso: circle writing to move or recolour it", '<svg viewBox="0 0 24 24" class="penI"><ellipse cx="12" cy="9.5" rx="7.5" ry="5" fill="none" stroke="#3b3950" stroke-width="1.3" stroke-dasharray="2.6 2"/><path d="M8 13.5c-1 2 0 4 2 4.5s1 3-1 3" fill="none" stroke="#3b3950" stroke-width="1.3" stroke-linecap="round"/></svg>');
    const isPen = !!PENS[t];
    let mid = [];
    if (sel) mid = [h("span", { class: "tbHint" }, "Drag to move · tap a colour to recolour"), h("button", { class: "tbBtn", onclick: () => opts.input.deleteSel() }, "Delete"), ...INKP.recent.slice(0, 4).map(c => h("button", { class: "sw", style: { background: c }, title: "Recolour", "aria-label": "Recolour", onclick: () => setCol(c) }))];
    else if (isPen && t !== "rainbow") {
      const cols = t === "hl" ? HL_COLS.map(x => x[0]) : INKP.recent.slice(0, 4);
      mid = [...cols.map(c => h("button", { class: "sw" + (INKP.col[t] === c ? " on" : ""), style: { background: c }, title: "Colour", "aria-label": "Colour " + c, onclick: () => setCol(c) })),
        t === "hl" ? null : h("button", { class: "sw more", title: "More colours", "aria-label": "More colours", onclick: ev => { ev.stopPropagation(); openPop(ev.currentTarget); } }, "+")];
    } else if (t === "rainbow") mid = [h("span", { class: "tbHint" }, "Colours change as you write 🌈")];
    else if (t === "eraser") mid = [h("span", { class: "tbHint" }, "Touch a stroke to erase it")];
    else if (t === "lasso") mid = [h("span", { class: "tbHint" }, "Circle writing to select it")];
    const sizes = isPen ? SIZES.map(([v, n]) => h("button", { class: "sz" + (INKP.size[t] === v ? " on" : ""), title: n, "aria-label": n, onclick: () => { INKP.size[t] = v; saveInkPrefs(); inkToolbarSync(); } }, h("i", { style: { width: 3 + v * 5 + "px", height: 3 + v * 5 + "px" } }))) : [];
    const undo = h("button", { class: "tb", title: "Undo", "aria-label": "Undo", disabled: !(nb && nb.undo.length), onclick: () => nb && inkUndoRedo(nb, false), html: '<svg viewBox="0 0 24 24" class="icon"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>' });
    const redo = h("button", { class: "tb", title: "Redo", "aria-label": "Redo", disabled: !(nb && nb.redo.length), onclick: () => nb && inkUndoRedo(nb, true), html: '<svg viewBox="0 0 24 24" class="icon"><path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/></svg>' });
    el.replaceChildren(...[...(opts.extraLeft || []), h("div", { class: "tbPens" }, ...pens, eraser, lasso), h("span", { class: "sep" }), ...mid, sizes.length ? h("span", { class: "sep" }) : null, ...sizes,
      h("span", { class: "grow" }), undo, redo, ...(opts.extraRight || [])].filter(Boolean));
  };
  function openPop(anchor) {
    closePop();
    const t = INKP.tool;
    pop = h("div", { class: "inkPop", onclick: e => e.stopPropagation() }, ...PALETTE.map(([name, cols]) => h("div", { class: "row" }, h("small", {}, name), ...cols.map(([c, n]) => h("button", { class: "sw" + (INKP.col[t] === c ? " on" : ""), style: { background: c }, title: n, "aria-label": n, onclick: () => setCol(c) })))));
    document.body.append(pop);
    const r = anchor.getBoundingClientRect(); pop.style.top = r.bottom + 8 + "px"; pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left - pop.offsetWidth / 2)) + "px";
    setTimeout(() => document.addEventListener("click", closePop, { once: true }), 0);
  }
  TB.add(el); el._render();
  return el;
}
// rainbow gradient used by the pen icon
document.body.insertAdjacentHTML("beforeend", '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="inkRainbow" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5fa2"/><stop offset=".35" stop-color="#ffb347"/><stop offset=".65" stop-color="#5fd38d"/><stop offset="1" stop-color="#6ea8ff"/></linearGradient></defs></svg>');

/* ================= Books: Pencil mode uses the same engine =================
   Book ink lives in notebook "bk<bookId>", page key "p<page>". Older Pencil marks (saved as notes with type "ink")
   are still shown and can be erased; new writing goes to the new store. */
const bookNb = () => S.book ? InkStore.nb("bk" + S.book.id) : null;
const pageAspect = p => { const s = S.idx && S.idx.sizes && S.idx.sizes[p - 1]; return s ? s[1] / s[0] : 1.3; };
const BOOK_SF = new Map(); // page -> InkSurface
function legacyStrokes(p) {
  const asp = pageAspect(p);
  return S.anns.filter(a => a.type === "ink" && a.page === p && a.d && !a._gone).map(a => {
    if (a._ink && a._ink._src === a.d) return a._ink;
    const d = a.d.slice(); for (let i = 1; i < d.length; i += 3) d[i] = Math.round(d[i] * asp);
    const hl = a.tool === "hl";
    const s = { id: a.id, t: hl ? "hl" : "ball", c: hl ? colorOf(a.color).c : a.color, w: hl ? a.w : a.w * 0.8, d, _src: a.d,
      legacy: { remove: () => { a._gone = true; S.anns = S.anns.filter(x => x !== a); deleteAnn(a); }, restore: () => { delete a._gone; if (!S.anns.includes(a)) S.anns.push(a); saveAnn(a); } } };
    a._ink = s; return s;
  });
}
// called when a book page has been drawn (and again after zooming); unrender() releases it
function inkPageReady(p) {
  if (isEpub() || !S.book) return;
  const el = S.els[p - 1], layer = el && el.querySelector(".anns"); if (!layer) return;
  const nb = bookNb(); InkStore.open(nb.id);
  for (const [k, x] of BOOK_SF) if (x.nb !== nb || !x.host.isConnected) { x.release(); BOOK_SF.delete(k); }
  let sf = BOOK_SF.get(p);
  if (sf && (sf.host !== layer || !sf.cv.isConnected)) { sf.release(); BOOK_SF.delete(p); sf = null; }
  if (sf) sf.resize(); else BOOK_SF.set(p, new InkSurface(nb, "p" + p, layer, pageAspect(p), { extra: () => legacyStrokes(p) }));
}
function inkPageGone(p) { const sf = BOOK_SF.get(p); if (sf) { sf.release(); BOOK_SF.delete(p); } }
// drawAnns() empties the page's note layer (removing the ink canvas): put it back
function drawInk(p) { if (S.rendered && S.rendered.has(p)) inkPageReady(p); }
function inkPagesOf() {
  const nb = bookNb(), set = new Set(S.anns.filter(a => a.type === "ink").map(a => a.page));
  if (nb) for (const [k, a] of nb.pages) if (a.length && /^p\d+$/.test(k)) set.add(+k.slice(1));
  return [...set].sort((a, b) => a - b);
}
const bookInput = inkInput({
  el: $("#pages"),
  enabled: () => S.mode === "ink" && !isEpub(),
  resolve: e => {
    const pg = e.target.closest && e.target.closest(".page"); if (!pg) return null; hideSelbar();
    const p = +pg.dataset.p; let sf = BOOK_SF.get(p);
    if (!sf || !sf.cv.isConnected) { inkPageReady(p); sf = BOOK_SF.get(p); }
    return sf && sf.cv.isConnected ? sf : null;
  },
});
const inkbar = h("div", { id: "inkbar", hidden: true });
$("#readView").append(inkbar);
let bookTB = null;
function renderInkbar() {
  if (!bookTB) { bookTB = inkToolbar({ nb: bookNb, input: bookInput, extraRight: [h("span", { class: "inkSave", "data-s": "ok" }, "Saved"), h("button", { class: "tbBtn done", onclick: () => setMode("text") }, "Done")] }); inkbar.append(bookTB); }
  if (S.book) InkStore.open(bookNb().id);
  bookTB._render();
}
