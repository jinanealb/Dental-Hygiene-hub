/* ---------------- Apple Pencil: pen, highlighter, eraser on PDF pages ----------------
   Strokes are saved like highlights (type "ink"), with points normalized to the page (0..10000),
   so they stay put at any zoom and sync to every device. The Pencil (or a mouse) draws; a finger scrolls. */
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const SVGNS = "http://www.w3.org/2000/svg";
const INK_PENS = [["#1F2A44", "Black"], ["#2563EB", "Blue"], ["#C62828", "Red"], ["#15803D", "Green"], ["#7C3AED", "Purple"]];
const INK = { tool: "pen", pen: "#1F2A44", hl: "y", size: 1, undo: [] };
/* Stroke stabilization (like Procreate's StreamLine): 0 = off, 1 = very smooth. The drawn point follows the
   Pencil and keeps this share of its lag every 1/60 s, so wobbles are smoothed out; the stroke catches up at the end. */
const INK_STAB = 0.55;
try { Object.assign(INK, JSON.parse(localStorage.getItem("cs-ink") || "{}"), { undo: [] }); } catch (e) {}
const saveInkPrefs = () => { try { localStorage.setItem("cs-ink", JSON.stringify({ tool: INK.tool, pen: INK.pen, hl: INK.hl, size: INK.size })); } catch (e) {} };

const pageAspect = p => { const s = S.idx && S.idx.sizes && S.idx.sizes[p - 1]; return s ? s[1] / s[0] : 1.3; };
function inkPathD(d, H) {
  const n = d.length / 3; if (!n) return "";
  const X = i => (d[i * 3] / 10).toFixed(1), Y = i => (d[i * 3 + 1] / 10000 * H).toFixed(1);
  if (n === 1) return `M${X(0)} ${Y(0)}l0.01 0`;
  let s = `M${X(0)} ${Y(0)}`;
  for (let i = 1; i < n - 1; i++) {
    const mx = ((d[i * 3] + d[(i + 1) * 3]) / 20).toFixed(1), my = ((d[i * 3 + 1] + d[(i + 1) * 3 + 1]) / 20000 * H).toFixed(1);
    s += `Q${X(i)} ${Y(i)} ${mx} ${my}`;
  }
  return s + `L${X(n - 1)} ${Y(n - 1)}`;
}
/* Ballpoint (pen strokes with st:"ball"): a filled outline whose width follows the Pencil's pressure a little,
   like a real ballpoint: thin, even, dark, with small rounded ends. Points are lightly smoothed for drawing only. */
function ballPathD(d, H, w) {
  const n = d.length / 3; if (!n) return "";
  const P = []; for (let i = 0; i < n; i++) P.push([d[i * 3] / 10, d[i * 3 + 1] / 10000 * H, d[i * 3 + 2] / 100]);
  const Q = P.map((p, i) => { if (i === 0 || i === n - 1) return p; const a = P[i - 1], c = P[i + 1]; return [(a[0] + 2 * p[0] + c[0]) / 4, (a[1] + 2 * p[1] + c[1]) / 4, (a[2] + 2 * p[2] + c[2]) / 4]; });
  let pr = Q[0][2];
  const R = Q.map(q => { pr += (q[2] - pr) * 0.35; return w / 2 * (0.7 + 0.6 * Math.min(1, Math.max(0, pr) / 0.6)); });
  const f = v => v.toFixed(2);
  if (n === 1 || Q.every(q => Math.hypot(q[0] - Q[0][0], q[1] - Q[0][1]) < 0.3)) { const r = R[0], [x, y] = Q[0]; return `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`; }
  const L = [], Rt = [];
  for (let i = 0; i < n; i++) {
    const a = Q[Math.max(0, i - 1)], c = Q[Math.min(n - 1, i + 1)];
    let tx = c[0] - a[0], ty = c[1] - a[1]; const len = Math.hypot(tx, ty) || 1; tx /= len; ty /= len;
    L.push([Q[i][0] - ty * R[i], Q[i][1] + tx * R[i]]); Rt.push([Q[i][0] + ty * R[i], Q[i][1] - tx * R[i]]);
  }
  const side = pts => { let s = ""; for (let i = 1; i < pts.length - 1; i++) s += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f((pts[i][0] + pts[i + 1][0]) / 2)} ${f((pts[i][1] + pts[i + 1][1]) / 2)}`; return s + `L${f(pts[pts.length - 1][0])} ${f(pts[pts.length - 1][1])}`; };
  const re = Rt.slice().reverse(), r1 = R[n - 1], r0 = R[0];
  return `M${f(L[0][0])} ${f(L[0][1])}` + side(L) + `A${f(r1)} ${f(r1)} 0 0 1 ${f(re[0][0])} ${f(re[0][1])}` + side(re) + `A${f(r0)} ${f(r0)} 0 0 1 ${f(L[0][0])} ${f(L[0][1])}Z`;
}
const inkD = (a, H) => a.st === "ball" ? ballPathD(a.d, H, a.w * 1000) : inkPathD(a.d, H);
function inkStyle(path, a) {
  if (a.st === "ball") { path.setAttribute("fill", a.color); path.setAttribute("stroke", "none"); return; }
  const hl = a.tool === "hl";
  let pr = 0.5; if (!hl && a.d.length >= 3) { let t = 0; for (let i = 2; i < a.d.length; i += 3) t += a.d[i]; pr = t / (a.d.length / 3) / 100; }
  const w = a.w * 1000 * (hl ? 1 : 0.55 + pr * 0.9);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", hl ? colorOf(a.color).c : a.color);
  path.setAttribute("stroke-width", w.toFixed(2));
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  if (hl) { path.setAttribute("stroke-opacity", "0.38"); path.style.mixBlendMode = "multiply"; }
}
function inkSvg(p) {
  const H = 1000 * pageAspect(p);
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("class", "inkL"); svg.setAttribute("viewBox", `0 0 1000 ${H.toFixed(1)}`); svg.setAttribute("preserveAspectRatio", "none");
  for (const a of S.anns) if (a.type === "ink" && a.page === p && a.d && !a._gone) {
    const path = document.createElementNS(SVGNS, "path"); path.setAttribute("d", inkD(a, H)); path.dataset.a = a.id; inkStyle(path, a); svg.append(path);
  }
  return svg;
}
function drawInk(p, layer) {
  layer.querySelectorAll("svg.inkL").forEach(x => x.remove());
  const live = inkCur && inkCur.a && inkCur.a.page === p;
  if (!live && !S.anns.some(a => a.type === "ink" && a.page === p)) return;
  const svg = inkSvg(p); if (live) svg.append(inkCur.path); layer.append(svg);
}

/* tool bar (shown while the Pencil tool is on) */
const inkbar = h("div", { id: "inkbar", hidden: true, role: "toolbar", "aria-label": "Pencil tools" });
$("#readView").append(inkbar);
function renderInkbar() {
  const tool = (k, label, svg) => h("button", { class: "it" + (INK.tool === k ? " on" : ""), title: label, "aria-label": label, onclick: () => { INK.tool = k; saveInkPrefs(); renderInkbar(); } }, h("span", { html: svg }), h("small", {}, label));
  const sw = INK.tool === "pen" ? INK_PENS.map(([c, n]) => h("button", { class: "sw" + (INK.pen === c ? " on" : ""), title: n, "aria-label": n + " ink", style: { background: c }, onclick: () => { INK.pen = c; saveInkPrefs(); renderInkbar(); } }))
    : INK.tool === "hl" ? COLORS.map(c => h("button", { class: "sw" + (INK.hl === c.k ? " on" : ""), title: c.name, "aria-label": c.name, style: { background: c.c }, onclick: () => { INK.hl = c.k; saveInkPrefs(); renderInkbar(); } }))
    : [h("span", { class: "hint" }, "Touch a stroke to erase it")];
  const sizes = INK.tool === "eraser" ? [] : [[0.7, "Thin"], [1, "Medium"], [1.6, "Thick"]].map(([v, n]) => h("button", { class: "sz" + (INK.size === v ? " on" : ""), title: n, "aria-label": n, onclick: () => { INK.size = v; saveInkPrefs(); renderInkbar(); } }, h("i", { style: { width: 4 + v * 5 + "px", height: 4 + v * 5 + "px" } })));
  inkbar.replaceChildren(
    tool("pen", "Pen", '<svg viewBox="0 0 24 24" class="icon"><path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/></svg>'),
    tool("hl", "Marker", '<svg viewBox="0 0 24 24" class="icon"><path d="M9 15l-4 5h5l2-2"/><path d="M8 13l7-9 5 4-8 8z"/></svg>'),
    tool("eraser", "Eraser", '<svg viewBox="0 0 24 24" class="icon"><path d="M8 20h12"/><path d="M5 15l9-10 6 6-9 9H8z"/></svg>'),
    h("span", { class: "sep" }), ...sw, ...(sizes.length ? [h("span", { class: "sep" }), ...sizes] : []), h("span", { class: "sep" }),
    h("button", { class: "it", title: "Undo", "aria-label": "Undo last stroke", disabled: !INK.undo.length, onclick: inkUndo }, h("span", { html: '<svg viewBox="0 0 24 24" class="icon"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>' }), h("small", {}, "Undo")),
    h("button", { class: "it", title: "Done drawing", "aria-label": "Done drawing", onclick: () => setMode("text") }, h("span", { html: '<svg viewBox="0 0 24 24" class="icon"><path d="M5 12l5 5L20 7"/></svg>' }), h("small", {}, "Done")));
}
async function inkUndo() {
  const id = INK.undo.pop(); renderInkbar();
  const a = S.anns.find(x => x.id === id); if (a) { S.anns = S.anns.filter(x => x.id !== id); drawAnns(a.page); await deleteAnn(a); }
}

/* drawing */
let inkCur = null;
const inkPt = (b, e) => [Math.round(Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * 10000), Math.round(Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)) * 10000), Math.round((e.pointerType === "pen" ? (e.pressure || 0.5) : 0.5) * 100)];
function inkLayerSvg(pg, p) { const layer = pg.querySelector(".anns"); let svg = layer.querySelector("svg.inkL"); if (!svg) { svg = inkSvg(p); layer.append(svg); } return svg; }
function eraseAt(pg, p, e) {
  const b = pg.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * 10000, y = (e.clientY - b.top) / b.height * 10000;
  const ry = b.width / b.height, R = 140;
  for (const a of S.anns) {
    if (a.type !== "ink" || a.page !== p || !a.d || a._gone) continue;
    for (let i = 0; i < a.d.length; i += 3) { const dx = a.d[i] - x, dy = (a.d[i + 1] - y) / ry; if (dx * dx + dy * dy < R * R) { a._gone = true; break; } }
    if (a._gone) { const el = pg.querySelector(`svg.inkL path[data-a="${a.id}"]`); if (el) el.remove(); deleteAnn(a); }
  }
}
$("#pages").addEventListener("pointerdown", e => {
  if (S.mode !== "ink" || isEpub() || e.pointerType === "touch") return;
  const pg = e.target.closest(".page"); if (!pg || e.button > 0) return;
  e.preventDefault(); e.stopPropagation(); hideSelbar();
  const p = +pg.dataset.p, b = pg.getBoundingClientRect();
  try { pg.setPointerCapture(e.pointerId); } catch (err) {}
  if (INK.tool === "eraser") { inkCur = { erase: true, pg, p }; eraseAt(pg, p, e); return; }
  const hl = INK.tool === "hl";
  const a = { id: uid36("a"), type: "ink", page: p, tool: hl ? "hl" : "pen", color: hl ? INK.hl : INK.pen, w: Math.round((hl ? 0.02 : 0.0019) * INK.size * 10000) / 10000, d: inkPt(b, e), createdAt: Date.now() };
  if (!hl) a.st = "ball";
  const svg = inkLayerSvg(pg, p), path = document.createElementNS(SVGNS, "path");
  inkStyle(path, a); path.setAttribute("d", inkD(a, 1000 * pageAspect(p))); svg.append(path);
  inkCur = { a, pg, b, path, H: 1000 * pageAspect(p), sm: { x: a.d[0], y: a.d[1], t: e.timeStamp }, raw: a.d.slice(0, 3) };
}, true);
$("#pages").addEventListener("pointermove", e => {
  if (!inkCur) return;
  e.preventDefault();
  if (inkCur.erase) { eraseAt(inkCur.pg, inkCur.p, e); return; }
  const { a, b, path, H, sm } = inkCur;
  for (const ev of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e])) {
    const r = inkPt(b, ev); inkCur.raw = r;
    const keep = Math.pow(INK_STAB, Math.min(4, Math.max(0, ev.timeStamp - sm.t) / 16.7)); sm.t = ev.timeStamp;
    sm.x += (r[0] - sm.x) * (1 - keep); sm.y += (r[1] - sm.y) * (1 - keep);
    const q = [Math.round(sm.x), Math.round(sm.y), r[2]], n = a.d.length;
    const dx = q[0] - a.d[n - 3], dy = q[1] - a.d[n - 2];
    if (dx * dx + dy * dy < (a.st === "ball" ? 36 : 400)) continue;   // skip points closer than ~0.06% (pen) / 0.2% (marker) of the page
    a.d.push(...q);
  }
  path.setAttribute("d", inkD(a, H));
}, true);
async function inkEnd() {
  const cur = inkCur; inkCur = null;
  if (!cur || cur.erase) { if (cur) S.anns = S.anns.filter(a => !a._gone); return; }
  const { a } = cur;
  // catch up: finish the stroke where the Pencil lifted
  if (cur.raw && a.d.length >= 3) { const n = a.d.length, x0 = a.d[n - 3], y0 = a.d[n - 2], [x1, y1, p1] = cur.raw, dist = Math.hypot(x1 - x0, y1 - y0);
    if (dist > 6) { const k = Math.min(4, Math.ceil(dist / 30)); for (let i = 1; i <= k; i++) a.d.push(Math.round(x0 + (x1 - x0) * i / k), Math.round(y0 + (y1 - y0) * i / k), p1); } }
  if (a.d.length > 3000 * 3) a.d.length = 3000 * 3;
  S.anns.push(a); INK.undo.push(a.id); if (INK.undo.length > 50) INK.undo.shift(); renderInkbar();
  if (!(await saveAnn(a))) { S.anns = S.anns.filter(x => x.id !== a.id); drawAnns(a.page); }
}
$("#pages").addEventListener("pointerup", e => { if (inkCur) { e.preventDefault(); e.stopPropagation(); inkEnd(); } }, true);
$("#pages").addEventListener("pointercancel", () => { if (inkCur) inkEnd(); }, true);
// iPad: stop the Pencil from scrolling the page while drawing; fingers still scroll
const stylusGuard = e => { if (S.mode === "ink" && [...e.touches].some(t => t.touchType === "stylus")) e.preventDefault(); };
$("#scroller").addEventListener("touchstart", stylusGuard, { passive: false });
$("#scroller").addEventListener("touchmove", stylusGuard, { passive: false });
