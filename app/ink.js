/* ================= Ink engine (notebooks + Books Pencil) =================
   Instant writing: the stroke under the Pencil is drawn straight onto a small "live" canvas in the same event that
   reports the Pencil's movement; finished strokes go onto the page canvas once. Nothing reloads or redraws
   other strokes while you write. Strokes are saved through an outbox kept on the device (IndexedDB), so writing
   offline is safe; the server keeps one append-only file per notebook (/api/ink).

   Stroke: {id, t: tool, c: colour, w: width as a fraction of page width, d: [x, y, pressure×100, …]}
   x and y are in page-width units ×10000 (so y can pass 10000 on tall pages). */
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const SMALL_IOS = IS_IOS && Math.max(screen.width, screen.height) <= 1112; // iPad 7/8/9, Air 3: 3 GB RAM
const DPR_CAP = () => Math.min(window.devicePixelRatio || 1, 2);

/* ---------- pens, colours, prefs ---------- */
// pens in the toolbar; older strokes made with gel / glitter / rainbow still draw as before
const PENS = {
  ball: { n: "Ballpoint", w: 0.0019 },
  fountain: { n: "Fountain", w: 0.0045 },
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
  tool: "ball", col: { ball: "#1F2A44", gel: "#2563EB", fountain: "#1F2A44", glitter: "#F28DB2", neon: "#FF2D87", hl: "#FFE45C" },
  size: { ball: 1, gel: 1, fountain: 1, glitter: 1, rainbow: 1, neon: 1, hl: 1, washi: 1, sticker: 1 }, washi: "pink", sticker: "tooth", paper: "lined", recent: ["#1F2A44", "#2563EB", "#C62828", "#F28DB2"], stab: 0.55,
  flat: { pen: true, mouse: true }, // no real pressure from this kind of pen → thickness comes from writing speed
};
try { const v = JSON.parse(localStorage.getItem("cs-ink2") || "{}"); for (const k of ["tool", "stab", "washi", "sticker", "paper"]) if (v[k] != null) INKP[k] = v[k]; for (const k of ["col", "size", "flat"]) Object.assign(INKP[k], v[k] || {}); if (Array.isArray(v.recent)) INKP.recent = v.recent.slice(0, 5); } catch (e) {}
if (!PENS[INKP.tool] && !["eraser", "lasso", "sticker"].includes(INKP.tool)) INKP.tool = "ball"; // washi tape left the toolbar (old tape still shows)
const saveInkPrefs = () => { try { localStorage.setItem("cs-ink2", JSON.stringify({ tool: INKP.tool, col: INKP.col, size: INKP.size, recent: INKP.recent, stab: INKP.stab, washi: INKP.washi, sticker: INKP.sticker, paper: INKP.paper, flat: INKP.flat })); } catch (e) {} };
const SIZES = [[0.65, "Fine"], [1, "Medium"], [1.6, "Bold"]];
const OLD_PEN_W = { gel: 0.0031, glitter: 0.0042, rainbow: 0.0036 }; // pens no longer in the toolbar

/* ---------- drawing ---------- */
const hueAt = (h0, cum) => (h0 + cum * 0.1) % 360;          // rainbow: ~1000° across a page width
const pf = pr => Math.min(1, Math.max(0, pr) / 0.6);
function penWidth(t, W, pr, ang) {
  switch (t) {
    case "ball": return W * (0.7 + 0.6 * pf(pr));
    case "gel": case "glitter": return W * (0.85 + 0.3 * pf(pr));
    case "fountain": return W * (0.16 + 0.84 * Math.abs(Math.sin(ang + Math.PI / 4))) * (0.85 + 0.3 * pf(pr));
    default: return W * (0.9 + 0.2 * pf(pr));
  }
}
/* New ink (strokes with v:2, ballpoint + fountain): width follows pressure (or writing speed when the pen has no
   pressure), the start of a line tapers in, and the end tapers out once the Pencil lifts. Older strokes look as before. */
const pn = pr => Math.min(1, Math.max(0, (pr - 0.25) / 0.5));
function penWidth2(t, W, pr, ang) {
  if (t === "fountain") return W * (0.16 + 0.84 * Math.abs(Math.sin(ang + Math.PI / 4))) * (0.8 + 0.35 * pn(pr));
  return W * (0.72 + 0.4 * pn(pr));
}
function taperAt(s, st, j, Wu) {
  const c = (s._cum0 || 0) + st.cum[j], Ls = 3.2 * Wu;
  let f = c < Ls ? 0.5 + 0.5 * Math.sqrt(c / Ls) : 1;
  if (!s._live && st.n > 1) { const tot = st.cum[st.n - 1], Le = Math.min(2.4 * Wu, 0.3 * tot), r = tot - st.cum[j]; if (Le > 0 && r < Le) f *= 0.5 + 0.5 * Math.sqrt(r / Le); }
  return f;
}
// speed (screen px per ms, smoothed) → stand-in pressure: slow = a bit thicker, fast = a bit thinner
const speedPressure = v => 0.3 + 0.45 * Math.exp(-v / 0.6);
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
const seedOf = id => { let h = 2166136261; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 100000; };
const rnd = (seed, j, k) => { const x = Math.sin(seed * 0.0137 + j * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const lighten = (hex, f) => { const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v + (255 - v) * f)); return `rgb(${c[0]},${c[1]},${c[2]})`; };
function sparkles(ctx, s, K, a, b) {
  const d = s.d, n = d.length / 3, W = s.w * 10000 * K, seed = s._seed || (s._seed = seedOf(s.id || "x")), lite = lighten(s.c || "#F28DB2", 0.6);
  ctx.save();
  for (let j = Math.max(0, a); j <= Math.min(b, n - 1); j++) {
    const cnt = rnd(seed, j, 0) < 0.55 ? 1 : rnd(seed, j, 1) < 0.5 ? 2 : 0;
    for (let k = 0; k < cnt; k++) {
      const ang = rnd(seed, j, 2 + k) * 6.283, rr = rnd(seed, j, 4 + k) * W * 0.42, x = d[j * 3] * K + Math.cos(ang) * rr, y = d[j * 3 + 1] * K + Math.sin(ang) * rr;
      const big = rnd(seed, j, 6 + k) < 0.22, sz = W * (big ? 0.5 : 0.13 + rnd(seed, j, 8 + k) * 0.14);
      ctx.fillStyle = rnd(seed, j, 10 + k) < 0.55 ? "rgba(255,255,255,.92)" : lite;
      if (big) { ctx.beginPath(); ctx.moveTo(x, y - sz); ctx.quadraticCurveTo(x, y, x + sz, y); ctx.quadraticCurveTo(x, y, x, y + sz); ctx.quadraticCurveTo(x, y, x - sz, y); ctx.quadraticCurveTo(x, y, x, y - sz); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(x, y, sz, 0, 7); ctx.fill(); }
    }
  }
  ctx.restore();
}
function drawPieces(ctx, s, K, a, b) {
  const d = s.d, n = d.length / 3; if (!n) return;
  const st = strokeState(s), W = s.w * 10000 * K, v2 = s.v === 2, Wu = s.w * 10000;
  const X = i => d[i * 3] * K, Y = i => d[i * 3 + 1] * K;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (n === 1) {
    ctx.fillStyle = s.t === "rainbow" ? `hsl(${hueAt(s.h || 330, 0)},90%,60%)` : s.c;
    ctx.beginPath(); ctx.arc(X(0), Y(0), (v2 ? penWidth2(s.t, W, st.pr[0], 0) * 0.85 : penWidth(s.t, W, st.pr[0], 0)) / 2, 0, 7); ctx.fill(); return;
  }
  for (let j = Math.max(0, a); j <= Math.min(b, n - 1); j++) {
    ctx.lineWidth = v2 ? penWidth2(s.t, W, st.pr[j], st.ang[j]) * taperAt(s, st, j, Wu) : penWidth(s.t, W, st.pr[j], st.ang[j]);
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
const WASHI = {
  pink: { n: "Pink stripes", bg: "#F9C6D7", fg: "#FFFFFF", p: "stripes" },
  mint: { n: "Mint dots", bg: "#BFEBD9", fg: "#FFFFFF", p: "dots" },
  lilac: { n: "Lilac gingham", bg: "#D9CCF5", fg: "#B8A3EB", p: "gingham" },
  lemon: { n: "Lemon hearts", bg: "#FFF0A8", fg: "#FF9EC7", p: "hearts" },
  sky: { n: "Sky grid", bg: "#C7E3FA", fg: "#FFFFFF", p: "grid" },
  peach: { n: "Peach stars", bg: "#FFD5BE", fg: "#FFFFFF", p: "stars" },
};
function drawWashi(ctx, s, K) {
  const d = s.d, n = d.length / 3; if (n < 2) return;
  const x0 = d[0] * K, y0 = d[1] * K, x1 = d[(n - 1) * 3] * K, y1 = d[(n - 1) * 3 + 1] * K, L = Math.hypot(x1 - x0, y1 - y0); if (L < 2) return;
  const W = s.w * 10000 * K, T = WASHI[s.c] || WASHI.pink, z = W / 6;
  ctx.save(); ctx.translate(x0, y0); ctx.rotate(Math.atan2(y1 - y0, x1 - x0));
  ctx.beginPath(); ctx.moveTo(0, -W / 2); ctx.lineTo(L, -W / 2);
  for (let i = 1, k = Math.ceil(W / z); i <= k; i++) ctx.lineTo(L + (i % 2 ? z * 0.6 : 0), -W / 2 + W * i / k);
  ctx.lineTo(0, W / 2);
  for (let i = 1, k = Math.ceil(W / z); i <= k; i++) ctx.lineTo(i % 2 ? -z * 0.6 : 0, W / 2 - W * i / k);
  ctx.closePath(); ctx.globalAlpha = 0.86; ctx.fillStyle = T.bg; ctx.fill(); ctx.clip();
  ctx.fillStyle = T.fg; ctx.strokeStyle = T.fg; const u = W / 3.2;
  if (T.p === "stripes") { ctx.lineWidth = u * 0.45; for (let x = -W; x < L + W; x += u) { ctx.beginPath(); ctx.moveTo(x, -W); ctx.lineTo(x + W, W); ctx.stroke(); } }
  else if (T.p === "grid" || T.p === "gingham") { ctx.globalAlpha = T.p === "gingham" ? 0.5 : 0.75; for (let x = -z; x < L + z; x += u) ctx.fillRect(x, -W / 2, u * 0.45, W); for (let y = -W / 2; y < W / 2; y += u) ctx.fillRect(-z, y, L + 2 * z, u * 0.45); }
  else for (let x = u / 2, r = 0; x < L + z; x += u, r++) for (let y = -W / 2 + u / 2 + (r % 2) * u / 2; y < W / 2; y += u) {
    const q = u * 0.2;
    if (T.p === "dots") { ctx.beginPath(); ctx.arc(x, y, q, 0, 7); ctx.fill(); }
    else if (T.p === "hearts") { ctx.beginPath(); ctx.moveTo(x, y + q); ctx.bezierCurveTo(x - q * 2, y - q * 0.6, x - q * 0.6, y - q * 1.8, x, y - q * 0.5); ctx.bezierCurveTo(x + q * 0.6, y - q * 1.8, x + q * 2, y - q * 0.6, x, y + q); ctx.fill(); }
    else { ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? q * 0.5 : q * 1.25; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.fill(); }
  }
  ctx.restore();
}
/* stickers: small SVG pictures, drawn from images; d holds the 4 corners so erasing, lasso and moving just work */
const STICKERS = {
  tooth: [1, '<path d="M30 14c-12 0-19 9-18 22 1 12 6 18 8 32 2 13 4 22 10 22 7 0 7-17 12-23 3-4 9-4 12 0 5 6 5 23 12 23 6 0 8-9 10-22 2-14 7-20 8-32 1-13-6-22-18-22-8 0-12 5-18 5s-10-5-18-5z" fill="#fff" stroke="#3b3950" stroke-width="3.5" stroke-linejoin="round"/><circle cx="37" cy="42" r="3.2" fill="#3b3950"/><circle cx="63" cy="42" r="3.2" fill="#3b3950"/><path d="M43 50q7 6 14 0" fill="none" stroke="#3b3950" stroke-width="3" stroke-linecap="round"/><ellipse cx="30" cy="51" rx="5" ry="3" fill="#ffb3c8"/><ellipse cx="70" cy="51" rx="5" ry="3" fill="#ffb3c8"/><path d="M74 16l3-7 3 7 7 3-7 3-3 7-3-7-7-3z" fill="#ffd84d"/>'],
  brush: [1, '<rect x="12" y="58" width="62" height="13" rx="6.5" transform="rotate(-35 43 64)" fill="#86c5f0" stroke="#3b3950" stroke-width="3"/><g transform="rotate(-35 70 34)"><rect x="56" y="38" width="30" height="10" rx="3" fill="#fff" stroke="#3b3950" stroke-width="3"/><path d="M59 38v-12M65 38v-14M71 38v-12M77 38v-14M83 38v-12" stroke="#7fd8b4" stroke-width="4" stroke-linecap="round"/></g><circle cx="22" cy="24" r="6" fill="#bfe6ff"/><circle cx="34" cy="14" r="4" fill="#bfe6ff"/>'],
  star: [1, '<path d="M50 8l12 25 27 4-20 19 5 27-24-13-24 13 5-27-20-19 27-4z" fill="#ffe066" stroke="#3b3950" stroke-width="3.5" stroke-linejoin="round"/><circle cx="42" cy="48" r="3" fill="#3b3950"/><circle cx="58" cy="48" r="3" fill="#3b3950"/><path d="M45 56q5 4 10 0" fill="none" stroke="#3b3950" stroke-width="2.6" stroke-linecap="round"/>'],
  heart: [1, '<path d="M50 86C22 66 10 50 12 33c2-14 16-22 28-16 5 3 8 7 10 11 2-4 5-8 10-11 12-6 26 2 28 16 2 17-10 33-38 53z" fill="#ff8fb8" stroke="#3b3950" stroke-width="3.5" stroke-linejoin="round"/><path d="M27 30q4-6 10-6" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none"/>'],
  check: [1, '<circle cx="50" cy="50" r="38" fill="#9ee6b8" stroke="#3b3950" stroke-width="3.5"/><path d="M32 51l12 12 24-26" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'],
  bulb: [1, '<path d="M50 12c-17 0-28 13-27 27 1 10 7 15 11 21 2 3 3 8 3 12h26c0-4 1-9 3-12 4-6 10-11 11-21 1-14-10-27-27-27z" fill="#fff3a6" stroke="#3b3950" stroke-width="3.5" stroke-linejoin="round"/><rect x="37" y="74" width="26" height="12" rx="4" fill="#d9ccf5" stroke="#3b3950" stroke-width="3"/><path d="M44 54l6-8 6 8" fill="none" stroke="#f0a500" stroke-width="3" stroke-linecap="round"/><path d="M12 22l7 4M88 22l-7 4M50 2v6" stroke="#f0a500" stroke-width="3.5" stroke-linecap="round"/>'],
  flower: [1, '<g fill="#ffb3c8" stroke="#3b3950" stroke-width="3"><circle cx="50" cy="26" r="15"/><circle cx="73" cy="43" r="15"/><circle cx="64" cy="70" r="15"/><circle cx="36" cy="70" r="15"/><circle cx="27" cy="43" r="15"/></g><circle cx="50" cy="50" r="13" fill="#ffe066" stroke="#3b3950" stroke-width="3"/>'],
  sparkle: [1, '<path d="M40 12q4 26 28 30-24 4-28 30-4-26-28-30 24-4 28-30z" fill="#c9b6f2" stroke="#3b3950" stroke-width="3" stroke-linejoin="round"/><path d="M74 52q2 13 14 15-12 2-14 15-2-13-14-15 12-2 14-15z" fill="#ffd84d" stroke="#3b3950" stroke-width="2.6" stroke-linejoin="round"/><circle cx="78" cy="22" r="5" fill="#ffb3c8"/>'],
  arrow: [1, '<path d="M14 70C26 34 52 22 78 26" fill="none" stroke="#8b5cf6" stroke-width="7" stroke-linecap="round"/><path d="M66 12l16 14-18 10" fill="none" stroke="#8b5cf6" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'],
  exam: [0.42, '<rect x="4" y="4" width="152" height="52" rx="10" fill="#ffd6d6" stroke="#c62828" stroke-width="4"/><text x="80" y="40" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="28" text-anchor="middle" fill="#c62828">EXAM!</text>', 160],
  important: [0.42, '<rect x="4" y="4" width="152" height="52" rx="10" fill="#fff3a6" stroke="#b7791f" stroke-width="4"/><text x="80" y="39" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="22" text-anchor="middle" fill="#8a5a00">IMPORTANT</text>', 160],
  review: [0.42, '<rect x="4" y="4" width="152" height="52" rx="10" fill="#e9e1ff" stroke="#7c3aed" stroke-width="4"/><text x="80" y="39" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="24" text-anchor="middle" fill="#6d3fd6">REVIEW</text>', 160],
  ask: [0.42, '<rect x="4" y="4" width="152" height="52" rx="10" fill="#dff1ff" stroke="#2563eb" stroke-width="4"/><text x="80" y="39" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="22" text-anchor="middle" fill="#1d4fa8">ASK PROF?</text>', 160],
};
/* dental drawings to write on (outline style); [height/width, svg body, viewBox width, size factor, label] */
const DL = 'stroke="#3b3950" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"';
const DENTAL = {
  molar: [1.0, `<path d="M24 50C19 42 17 34 19 27c2-7 5-11 9-12 4 4 9 4 12 0 4 4 10 4 13 0 4 4 9 4 12 0 5 1 8 5 10 12 2 7 0 15-5 23z" fill="#fff" ${DL}/><path d="M24 50q26 6 51 0" fill="none" ${DL}/><path d="M26 51c-1 15 1 32 7 46 4 3 8 2 9-2 1-12 3-24 8-33 5 9 9 20 12 31 2 4 7 4 9 0 3-14 4-28 4-42" fill="#fff8ee" ${DL}/><path d="M40 15c1 6 0 11-2 15M53 15c0 6 1 11 3 15" fill="none" stroke="#3b3950" stroke-width="1.3"/>`, 100, 1.5, "Molar (side)"],
  premolar: [1.42, `<path d="M30 44c-5-8-6-16-3-23 3-7 9-13 13-17 4 4 10 10 13 17 3 7 2 15-3 23z" fill="#fff" ${DL} transform="translate(0 0)"/><path d="M30 44q10 5 20 0" fill="none" ${DL}/><path d="M31 45c-1 22 2 44 7 62 1 3 3 3 4 0 5-18 8-40 8-62" fill="#fff8ee" ${DL}/>`, 80, 1.4, "Premolar (side)"],
  incisor: [1.12, `<path d="M28 82c-2-12-1-22 2-30h22c3 8 4 18 2 30-4 3-8 4-13 4s-9-1-13-4z" fill="#fff" ${DL}/><path d="M30 52q11-9 22 0" fill="none" ${DL}/><path d="M30 52c0-20 3-34 8-46 2-4 5-4 6 0 5 12 8 26 8 46" fill="#fff8ee" ${DL}/>`, 80, 1.4, "Incisor (front)"],
  incisorSide: [1.12, `<path d="M33 52c-3 9-3 19 0 27 2 4 5 6 8 7 3-4 5-10 6-16 1-6 3-10 6-12-1-2-2-4-4-6z" fill="#fff" ${DL}/><path d="M33 52q8 4 16 2" fill="none" ${DL}/><path d="M33 52c-1-18 1-32 6-46 2-3 4-3 5 0 4 13 6 28 5 48" fill="#fff8ee" ${DL}/>`, 80, 1.4, "Incisor (side)"],
  molarTop: [0.86, `<path d="M18 30c2-14 14-20 32-20s30 6 32 20c2 12 1 26-4 34-6 8-18 12-28 12S28 72 22 64c-5-8-6-22-4-34z" fill="#fff" ${DL}/><path d="M24 44c10-3 20 4 26 1s14-5 26-1M40 12c2 10 0 22 6 31M64 13c-2 10 0 20-6 31M50 45c0 9 2 18 0 30" fill="none" stroke="#3b3950" stroke-width="1.5"/><circle cx="50" cy="45" r="2" fill="#3b3950"/>`, 100, 1.3, "Molar (chewing side)"],
};
function archSVG(upper) {
  // 16 teeth around a horseshoe, sized by real crown widths; front teeth at the top for the upper arch
  const sizes = [8.6, 6.6, 7.6, 7, 6.6, 10.4, 9.2, 8.6], total = sizes.reduce((a, b) => a + b, 0), out = [];
  const pt = t => { const a = t * Math.PI * 0.56; return [100 + 74 * Math.sin(a), 22 + 118 * (1 - Math.cos(a)) / (1 - Math.cos(Math.PI * 0.56))]; };
  const samples = []; for (let i = 0; i <= 400; i++) samples.push(pt(i / 400));
  const lens = [0]; for (let i = 1; i < samples.length; i++) lens.push(lens[i - 1] + Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]));
  const L = lens[lens.length - 1], at = d => { let i = lens.findIndex(x => x >= d); if (i < 1) i = 1; const f = (d - lens[i - 1]) / (lens[i] - lens[i - 1] || 1); return [samples[i - 1][0] + (samples[i][0] - samples[i - 1][0]) * f, samples[i - 1][1] + (samples[i][1] - samples[i - 1][1]) * f]; };
  for (const side of [1, -1]) {
    let d = 0;
    sizes.forEach((w, i) => {
      const len = w / total * L * 0.97, c = d + len / 2; d += len / 0.97;
      const [x0, y] = at(c), [xa, ya] = at(Math.max(0, c - 1)), [xb, yb] = at(Math.min(L, c + 1));
      const x = 100 + (x0 - 100) * side, ang = Math.atan2(yb - ya, (xb - xa) * side) * 180 / Math.PI, r = len / 2 - 0.6;
      const yy = upper ? y : 170 - y, a2 = upper ? ang : -ang;
      let shape;
      if (i < 2) shape = `<ellipse rx="${r}" ry="${r * 0.42}" />`;
      else if (i === 2) shape = `<path d="M${-r} 0Q${-r} ${-r * 0.75} 0 ${-r * 0.8}Q${r} ${-r * 0.75} ${r} 0Q${r} ${r * 0.7} 0 ${r * 0.75}Q${-r} ${r * 0.7} ${-r} 0z"/>`;
      else if (i < 5) shape = `<rect x="${-r}" y="${-r * 0.85}" width="${2 * r}" height="${1.7 * r}" rx="${r * 0.55}"/><path d="M${-r * 0.55} 0H${r * 0.55}" stroke-width="1"/>`;
      else shape = `<rect x="${-r}" y="${-r * 0.95}" width="${2 * r}" height="${1.9 * r}" rx="${r * 0.4}"/><path d="M${-r * 0.65} 0H${r * 0.65}M0 ${-r * 0.7}V${r * 0.7}" stroke-width="1"/>`;
      out.push(`<g transform="translate(${x.toFixed(1)} ${yy.toFixed(1)}) rotate(${a2.toFixed(1)})" fill="#fff" stroke="#3b3950" stroke-width="1.6" stroke-linejoin="round">${shape}</g>`);
    });
  }
  return `<text x="100" y="${upper ? 92 : 86}" font-family="Inter,Arial,sans-serif" font-size="11" fill="#8b8a99" text-anchor="middle">${upper ? "Upper (maxillary)" : "Lower (mandibular)"}</text>` + out.join("");
}
function quadSVG() {
  // one quadrant: central incisor (1) to third molar (8), side by side, numbered
  const ws = [8.6, 6.6, 7.6, 7, 6.6, 10.4, 9.2, 8.6], k = 186 / ws.reduce((a, b) => a + b, 0), out = []; let x = 7;
  ws.forEach((w, i) => {
    const W = w * k, cx = x + W / 2, r = W / 2 - 1; x += W;
    let sh;
    if (i < 2) sh = `<rect x="${cx - r}" y="18" width="${2 * r}" height="20" rx="${r * 0.5}"/>`;
    else if (i === 2) sh = `<path d="M${cx - r} 30Q${cx - r} 16 ${cx} 14Q${cx + r} 16 ${cx + r} 30Q${cx + r} 42 ${cx} 43Q${cx - r} 42 ${cx - r} 30z"/>`;
    else if (i < 5) sh = `<rect x="${cx - r}" y="15" width="${2 * r}" height="28" rx="${r * 0.55}"/><path d="M${cx - r * 0.5} 29H${cx + r * 0.5}" stroke-width="1"/>`;
    else sh = `<rect x="${cx - r}" y="12" width="${2 * r}" height="34" rx="${r * 0.4}"/><path d="M${cx - r * 0.6} 29H${cx + r * 0.6}M${cx} 17V41" stroke-width="1"/>`;
    out.push(`<g fill="#fff" stroke="#3b3950" stroke-width="1.6">${sh}</g><text x="${cx}" y="58" font-family="Inter,Arial,sans-serif" font-size="9" fill="#8b8a99" text-anchor="middle">${i + 1}</text>`);
  });
  return out.join("");
}
Object.assign(STICKERS, {
  ...Object.fromEntries(Object.entries(DENTAL).map(([k, v]) => [k, v])),
  quadrant: [0.32, quadSVG(), 200, 3.4, "Quadrant (1–8)"],
  archUpper: [0.88, archSVG(true), 200, 3.8, "Upper arch"],
  archLower: [0.88, archSVG(false), 200, 3.8, "Lower arch"],
});
// older stickers that may already be on pages: still drawn, just not offered in the tray any more
const STK_HIDDEN = new Set(["brush", "bulb", "flower", "arrow"]);
const STK_ORDER = ["exam"];
if (!STK_ORDER.includes(INKP.sticker)) INKP.sticker = "exam"; // Dec 8: she only uses Exam; the other stickers stay in STICKERS so old ones still draw
const STK_IMG = {};
const stkSrc = k => { const [r, body, vw] = STICKERS[k]; const W = vw || 100, H = Math.round(W * r) || 100; return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}">${body}</svg>`); };
for (const k in STICKERS) { const im = new Image(); im.onload = () => { for (const nb of InkStore.nbs.values()) for (const sf of nb.surfaces) if ((nb.pages.get(sf.key) || []).some(s => s.t === "stk")) sf.redraw(); }; im.src = stkSrc(k); STK_IMG[k] = im; }
function drawSticker(ctx, s, K) {
  const d = s.d, im = STK_IMG[s.c]; if (!im || !im.complete || !im.naturalWidth) return;
  let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (let i = 0; i < d.length; i += 3) { a = Math.min(a, d[i]); b = Math.min(b, d[i + 1]); c = Math.max(c, d[i]); e = Math.max(e, d[i + 1]); }
  ctx.drawImage(im, a * K, b * K, (c - a) * K, (e - b) * K);
}
/* Smooth ink (ballpoint + fountain, v2): the whole stroke is ONE filled shape. Its middle line follows the same
   curve as before (quadratic curves through the midpoints), sampled finely; the width also changes smoothly along
   each curve, so there are no steps or bumps where pieces meet. Round tips at both ends. */
const isOutline = s => s.v === 2 && (s.t === "ball" || s.t === "fountain");
// draws pieces j0..j1 of the stroke as one shape (all of it by default); widths come from the whole stroke
function drawOutline(ctx, s, K, j0, j1) {
  const d = s.d, n = d.length / 3; if (!n) return;
  if (j0 == null) { j0 = 0; j1 = n - 1; }
  const st = strokeState(s), W = s.w * 10000 * K, Wu = s.w * 10000;
  const X = i => d[i * 3] * K, Y = i => d[i * 3 + 1] * K;
  ctx.fillStyle = s.c;
  if (n === 1) { ctx.beginPath(); ctx.arc(X(0), Y(0), penWidth2(s.t, W, st.pr[0], 0) * 0.425, 0, 7); ctx.fill(); return; }
  const wc = new Map(), w = i => { let v = wc.get(i); if (v === undefined) { v = penWidth2(s.t, W, st.pr[i], st.ang[i]) * taperAt(s, st, i, Wu); wc.set(i, v); } return v; };
  const cx = [], cy = [], cw = [], blobs = [];
  if (j0 === 0) { cx.push(X(0)); cy.push(Y(0)); cw.push(w(0)); }
  else { cx.push((X(j0 - 1) + X(j0)) / 2); cy.push((Y(j0 - 1) + Y(j0)) / 2); cw.push((w(j0 - 1) + w(j0)) / 2); }
  // one curve per piece: P0→M0, M(j-1)→M(j) bending through Pj, M(n-2)→P(n-1); widths follow the same kind of curve
  for (let j = j0; j <= j1; j++) {
    let ax, ay, bx, by, qx, qy, wa, wb, wq;
    if (j === 0) { ax = X(0); ay = Y(0); bx = (X(0) + X(1)) / 2; by = (Y(0) + Y(1)) / 2; qx = (ax + bx) / 2; qy = (ay + by) / 2; wa = w(0); wb = (w(0) + w(1)) / 2; wq = (wa + wb) / 2; }
    else if (j === n - 1) { ax = (X(j - 1) + X(j)) / 2; ay = (Y(j - 1) + Y(j)) / 2; bx = X(j); by = Y(j); qx = (ax + bx) / 2; qy = (ay + by) / 2; wa = (w(j - 1) + w(j)) / 2; wb = w(j); wq = (wa + wb) / 2; }
    else { ax = (X(j - 1) + X(j)) / 2; ay = (Y(j - 1) + Y(j)) / 2; bx = (X(j) + X(j + 1)) / 2; by = (Y(j) + Y(j + 1)) / 2; qx = X(j); qy = Y(j); wa = (w(j - 1) + w(j)) / 2; wb = (w(j) + w(j + 1)) / 2; wq = w(j);
      // a sharp turn here: add a round blob so the shape never folds open
      const ux = X(j) - X(j - 1), uy = Y(j) - Y(j - 1), vx = X(j + 1) - X(j), vy = Y(j + 1) - Y(j), L = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      if (L > 0 && (ux * vx + uy * vy) / L < 0.5) blobs.push(0.25 * ax + 0.5 * qx + 0.25 * bx, 0.25 * ay + 0.5 * qy + 0.25 * by, (wa + 2 * wq + wb) / 8);
    }
    const len = Math.hypot(qx - ax, qy - ay) + Math.hypot(bx - qx, by - qy), k = Math.max(1, Math.min(10, Math.ceil(len / 2.5)));
    for (let i = 1; i <= k; i++) {
      const t = i / k, u = 1 - t;
      cx.push(u * u * ax + 2 * u * t * qx + t * t * bx); cy.push(u * u * ay + 2 * u * t * qy + t * t * by); cw.push(u * u * wa + 2 * u * t * wq + t * t * wb);
    }
  }
  const m = cx.length, lx = new Array(m), ly = new Array(m), rx = new Array(m), ry = new Array(m);
  let nx = 0, ny = -1, n0x = null, n0y = null;
  for (let i = 0; i < m; i++) {
    const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1), tx = cx[b] - cx[a], ty = cy[b] - cy[a], L = Math.hypot(tx, ty);
    if (L > 1e-6) { nx = -ty / L; ny = tx / L; if (n0x === null) { n0x = nx; n0y = ny; } }
    const r = cw[i] / 2; lx[i] = cx[i] + nx * r; ly[i] = cy[i] + ny * r; rx[i] = cx[i] - nx * r; ry[i] = cy[i] - ny * r;
  }
  ctx.beginPath(); ctx.moveTo(lx[0], ly[0]);
  for (let i = 1; i < m; i++) ctx.lineTo(lx[i], ly[i]);
  const te = Math.atan2(ny, nx); ctx.arc(cx[m - 1], cy[m - 1], cw[m - 1] / 2, te, te - Math.PI, true);
  for (let i = m - 1; i >= 0; i--) ctx.lineTo(rx[i], ry[i]);
  const t0 = n0x === null ? te : Math.atan2(n0y, n0x); ctx.arc(cx[0], cy[0], cw[0] / 2, t0 + Math.PI, t0, true);
  ctx.closePath(); ctx.fill();
  for (let i = 0; i < blobs.length; i += 3) { ctx.beginPath(); ctx.arc(blobs[i], blobs[i + 1], blobs[i + 2], 0, 7); ctx.fill(); }
}
const piecesBox = (s, K, a, b, pad) => { const n = s.d.length / 3; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = Math.max(0, a - 1); i <= Math.min(n - 1, b + 1); i++) { const x = s.d[i * 3] * K, y = s.d[i * 3 + 1] * K; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0 - pad, y0 - pad, x1 + pad, y1 + pad]; };
const boxHit = (a, b) => a && b && a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
function drawStroke(ctx, s, K) {
  if (isOutline(s)) drawOutline(ctx, s, K);
  else if (s.t === "washi") drawWashi(ctx, s, K);
  else if (s.t === "stk") drawSticker(ctx, s, K);
  else if (isPathPen(s.t)) drawPathPen(ctx, s, K);
  else { const n = s.d.length / 3; drawPieces(ctx, s, K, 0, n - 1); if (s.t === "glitter") sparkles(ctx, s, K, 0, n - 1); }
}

/* ---------- local store + outbox ---------- */
const inkIDB = (() => {
  let p = null;
  const open = () => p || (p = new Promise((res, rej) => { const r = indexedDB.open("chairside-ink", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => { p = null; rej(r.error); }; }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction("kv", mode); const r = fn(t.objectStore("kv")); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return { get: k => tx("readonly", s => s.get(k)).catch(() => undefined), put: (k, v) => tx("readwrite", s => s.put(v, k)).catch(e => console.warn(e)) };
})();
const clean = s => { const o = {}; for (const k in s) if (k[0] !== "_") o[k] = s[k]; return o; };
let INK_DOWN = false; // true while the Pencil is on the page: background work waits
let INK_UP_AT = 0, INK_SCROLLED = false;
// page drawing (pdf.js) pauses between its small steps while the Pencil is down, and goes on the moment it lifts
const INK_WAIT = [];
const inkPauseRender = cont => { if (INK_DOWN) INK_WAIT.push(cont); else cont(); };
const inkResume = () => { if (INK_DOWN || !INK_WAIT.length) return; const w = INK_WAIT.splice(0); for (const f of w) f(); };
// any scroll: remember it (to stop a sliding page when the Pencil lands, and to keep ink attached to a page that moved)
document.addEventListener("scroll", () => { INK_SCROLLED = true; }, { capture: true, passive: true });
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
  saveCache(nb) { clearTimeout(nb.cacheT); nb.cacheT = setTimeout(() => { if (INK_DOWN) { this.saveCache(nb); return; } const o = {}; for (const [k, a] of nb.pages) if (a.length) o[k] = a.map(clean); inkIDB.put("nb:" + nb.id, o); }, 2500); },
  async write(nb, ops) {
    const out = await this.outbox();
    for (const op of ops) { op.nb = nb.id; if (op.s) op.s = clean(op.s); out.push(op); }
    inkIDB.put("outbox", out); this.saveCache(nb); this.kick(400);
  },
  kick(ms) { clearTimeout(this.flushT); this.flushT = setTimeout(() => this.flush(), ms); },
  async flush() {
    if (this.flushing || INK_DOWN) { this.kick(300); return; }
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
/* One live layer, only as big as the part of the page on screen (was two full-page layers): fewer pixels for the
   iPad to update every frame and less memory. Its context is shifted so all drawing still uses page coordinates. */
const LIVE = { cv: null, ox: 0, oy: 0 };
const liveCtx = () => LIVE.cv.getContext("2d");
function liveClear() { const c = liveCtx(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, LIVE.cv.width, LIVE.cv.height); c.setTransform(1, 0, 0, 1, -LIVE.ox, -LIVE.oy); }
function liveCanvases(sf) {
  sf.busy = true; INK_DOWN = true;
  if (sf.full()) sf.redraw();
  // desynchronized: Chrome/Edge on the laptop show ink without waiting for the next screen refresh
  if (!LIVE.cv) { LIVE.cv = document.createElement("canvas"); LIVE.cv.className = "inkC live"; try { LIVE.cv.getContext("2d", { desynchronized: true }); } catch (e) {} }
  const cv = LIVE.cv, hr = sf.host.getBoundingClientRect(), k = sf.tw / (hr.width || 1);
  const W = Math.min(sf.tw, Math.ceil(innerWidth * k)), H = Math.min(sf.th, Math.ceil(innerHeight * k));
  const ox = Math.max(0, Math.min(sf.tw - W, Math.round(-hr.left * k))), oy = Math.max(0, Math.min(sf.th - H, Math.round(-hr.top * k)));
  if (cv.parentNode !== sf.host) sf.host.append(cv);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  Object.assign(cv.style, { inset: "auto", left: ox / sf.tw * 100 + "%", top: oy / sf.th * 100 + "%", width: W / sf.tw * 100 + "%", height: H / sf.th * 100 + "%" });
  LIVE.ox = ox; LIVE.oy = oy; liveClear();
}
function pointIn(poly, x, y) { let c = false; for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) { const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function segDist2(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); const x = ax + t * dx - px, y = ay + t * dy - py; return x * x + y * y; }
function strokeHit(s, x, y, R) {
  if (s.t === "stk") { const [a, b, c, e] = bboxOf([{ ...s, w: 0 }]); return x >= a - R / 2 && x <= c + R / 2 && y >= b - R / 2 && y <= e + R / 2; }
  const d = s.d, n = d.length / 3, r = R + s.w * 5000, r2 = r * r;
  if (n === 1) return (d[0] - x) ** 2 + (d[1] - y) ** 2 < r2;
  for (let i = 1; i < n; i++) if (segDist2(x, y, d[i * 3 - 3], d[i * 3 - 2], d[i * 3], d[i * 3 + 1]) < r2) return true;
  return false;
}
function bboxOf(list) { let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (const s of list) { const pad = s.w * 5000; for (let i = 0; i < s.d.length; i += 3) { a = Math.min(a, s.d[i] - pad); b = Math.min(b, s.d[i + 1] - pad); c = Math.max(c, s.d[i] + pad); e = Math.max(e, s.d[i + 1] + pad); } } return [a, b, c, e]; }

/* hold the Pencil still at the end of a stroke → straight line, circle/oval or rectangle */
function recognizeShape(d) {
  const n = d.length / 3; if (n < 4) return null;
  let L = 0, pr = 0; for (let i = 0; i < n; i++) { pr += d[i * 3 + 2]; if (i) L += Math.hypot(d[i * 3] - d[i * 3 - 3], d[i * 3 + 1] - d[i * 3 - 2]); }
  pr = Math.round(pr / n); if (L < 120) return null;
  const x0 = d[0], y0 = d[1], x1 = d[(n - 1) * 3], y1 = d[(n - 1) * 3 + 1], ch = Math.hypot(x1 - x0, y1 - y0);
  const line = (ax, ay, bx, by) => { const k = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / 40)), o = []; for (let i = 0; i <= k; i++) o.push(Math.round(ax + (bx - ax) * i / k), Math.round(ay + (by - ay) * i / k), pr); return o; };
  if (ch > 0.88 * L) {
    let dev = 0; for (let i = 0; i < n; i++) dev = Math.max(dev, Math.abs((x1 - x0) * (y0 - d[i * 3 + 1]) - (x0 - d[i * 3]) * (y1 - y0)) / (ch || 1));
    if (dev < Math.max(18, 0.06 * ch)) return { kind: "line", d: line(x0, y0, x1, y1) };
  }
  if (ch < 0.25 * L && n >= 10) {
    let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (let i = 0; i < n; i++) { a = Math.min(a, d[i * 3]); b = Math.min(b, d[i * 3 + 1]); c = Math.max(c, d[i * 3]); e = Math.max(e, d[i * 3 + 1]); }
    const cx = (a + c) / 2, cy = (b + e) / 2, rx = Math.max(20, (c - a) / 2), ry = Math.max(20, (e - b) / 2);
    let ell = 0, rect = 0; for (let i = 0; i < n; i++) { const x = d[i * 3], y = d[i * 3 + 1]; ell += Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1); rect += Math.min(Math.abs(x - a), Math.abs(x - c), Math.abs(y - b), Math.abs(y - e)) / ((rx + ry) / 2); }
    ell /= n; rect /= n;
    if (ell < 0.14 && ell <= rect * 1.15) { const o = []; for (let i = 0; i <= 64; i++) { const t = i / 64 * 6.2832 - 1.5708; o.push(Math.round(cx + rx * Math.cos(t)), Math.round(cy + ry * Math.sin(t)), pr); } return { kind: "ellipse", d: o }; }
    if (rect < 0.1) { const o = []; for (const [x, y] of [[a, b], [c, b], [c, e], [a, e], [a, b]]) for (let k = 0; k < 3; k++) o.push(Math.round(x), Math.round(y), pr); return { kind: "rect", d: o }; }
  }
  return null;
}
function stkCorners(s, x, y, W, H) { s.d = [x - W / 2, y - H / 2, 50, x + W / 2, y - H / 2, 50, x + W / 2, y + H / 2, 50, x - W / 2, y + H / 2, 50].map(Math.round); }

/* ---------- speed meter (hidden: tap "Saved" or the page number 5 times) ----------
   Measures on her real iPad: how late Pencil events reach us, how long we spend on each, slow screen frames while
   writing, strokes the iPad cut short, pressure range, canvas memory. "Send to Claude" saves a run to inkstats. */
const INKSTAT = (() => {
  const S0 = () => ({ t0: Date.now(), strokes: 0, downs: 0, missed: 0, cancels: 0, events: 0, pts: 0, predEv: 0, lagBad: 0,
    lag: [], work: [], up: [], down: [], gaps: [], penMs: 0, prMin: 9, prMax: -1, fMin: 99, fMax: -1, types: {}, where: {} });
  let st = S0(), panel = null, tick = 0, frameRaf = 0, lastF = 0, strokeT = 0;
  const push = (a, v) => { if (a.length < 20000) a.push(v); };
  const pct = (a, q) => { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; };
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const f1 = v => (Math.round(v * 10) / 10).toString();
  const frame = t => { if (lastF) { const g = t - lastF; push(st.gaps, g); } lastF = t; frameRaf = requestAnimationFrame(frame); };
  const api = {
    lagOf(e) { const l = performance.now() - e.timeStamp; if (l >= 0 && l < 5000) return l; st.lagBad++; return null; },
    down(e, sf, ms) {
      st.downs++; st.types[e.pointerType] = (st.types[e.pointerType] || 0) + 1;
      if (!sf) { st.missed++; return; }
      st.strokes++; push(st.down, ms); const l = api.lagOf(e); if (l != null) push(st.lag, l);
      const w = /^cv/.test(sf.nb.id) ? "lecture" : /^bk/.test(sf.nb.id) ? "book" : "notebook"; st.where[w] = (st.where[w] || 0) + 1;
      strokeT = performance.now(); lastF = 0; cancelAnimationFrame(frameRaf); frameRaf = requestAnimationFrame(frame);
    },
    move(e, evs, ms, pred) {
      st.events++; st.pts += evs.length; if (pred) st.predEv++; push(st.work, ms);
      const l = api.lagOf(e); if (l != null) push(st.lag, l);
      if (e.pointerType === "pen") for (const ev of evs) { const p = ev.pressure; if (p < st.prMin) st.prMin = p; if (p > st.prMax) st.prMax = p; }
    },
    up(ms) { push(st.up, ms); st.penMs += performance.now() - strokeT; cancelAnimationFrame(frameRaf); frameRaf = 0; },
    cancel() { st.cancels++; },
    force(f) { if (f < st.fMin) st.fMin = f; if (f > st.fMax) st.fMax = f; },
    summary() {
      let mem = 0, nc = 0; for (const c of document.querySelectorAll("canvas")) { if (c.width > 1) { mem += c.width * c.height * 4; nc++; } }
      const slow = st.gaps.filter(g => g > 25).length;
      return {
        at: new Date().toISOString(), build: (window.__LOCAL__ || {}).build || "", ua: navigator.userAgent, dpr: devicePixelRatio,
        screen: screen.width + "x" + screen.height, view: innerWidth + "x" + innerHeight, minutes: f1((Date.now() - st.t0) / 60000),
        strokes: st.strokes, penDowns: st.downs, offPage: st.missed, cutByIpad: st.cancels, where: st.where, types: st.types,
        eventsPerSec: st.penMs ? Math.round(st.events / st.penMs * 1000) : 0, pointsPerEvent: st.events ? f1(st.pts / st.events) : 0,
        predicted: st.events ? Math.round(st.predEv / st.events * 100) + "%" : "-",
        delayMs: { avg: f1(avg(st.lag)), p95: f1(pct(st.lag, 0.95)), max: f1(pct(st.lag, 1)), bad: st.lagBad },
        workMs: { avg: f1(avg(st.work)), p95: f1(pct(st.work, 0.95)), max: f1(pct(st.work, 1)) },
        penDownMs: { avg: f1(avg(st.down)), max: f1(pct(st.down, 1)) }, penUpMs: { avg: f1(avg(st.up)), max: f1(pct(st.up, 1)) },
        frames: { count: st.gaps.length, slowPct: st.gaps.length ? Math.round(slow / st.gaps.length * 100) : 0, longestMs: f1(pct(st.gaps, 1)), avgMs: f1(avg(st.gaps)) },
        pressure: st.prMax < 0 ? "-" : st.prMin.toFixed(3) + "–" + st.prMax.toFixed(3), touchForce: st.fMax < 0 ? "-" : st.fMin.toFixed(3) + "–" + st.fMax.toFixed(3), canvasMB: Math.round(mem / 1048576), canvases: nc,
      };
    },
    open() {
      if (panel) { panel.remove(); panel = null; clearInterval(tick); return; }
      const out = h("pre", { class: "imOut" }), note = h("input", { type: "text", placeholder: "What were you doing? (e.g. lecture slide, fast notes)" });
      const send = h("button", { class: "tbBtn", onclick: async () => {
        send.disabled = true; send.textContent = "Sending…";
        try { await S.db.collection(`data/users/${S.uid}/inkstats`).add({ ...api.summary(), note: note.value.trim() }); send.textContent = "Sent ✓"; }
        catch (e) { send.textContent = "Couldn’t send"; } setTimeout(() => { send.disabled = false; send.textContent = "Send to Claude"; }, 2500);
      } }, "Send to Claude");
      panel = h("div", { class: "inkMeter" }, h("div", { class: "imHead" }, h("b", {}, "Writing speed meter"), h("span", { class: "grow" }),
        h("button", { class: "tbBtn", onclick: () => { st = S0(); draw(); } }, "Reset"), send, h("button", { class: "tbBtn", "aria-label": "Close", onclick: () => api.open() }, "×")), note, out);
      const draw = () => {
        if (INK_DOWN) return; const m = api.summary();
        out.textContent = [
          `Strokes ${m.strokes} · cut short by iPad ${m.cutByIpad} · Pencil off the page ${m.offPage}`,
          `Pencil events ${m.eventsPerSec}/s · ${m.pointsPerEvent} points each · predicted ${m.predicted}`,
          `Delay before we see it: ${m.delayMs.avg} ms (most ≤ ${m.delayMs.p95}, worst ${m.delayMs.max})`,
          `Our drawing work: ${m.workMs.avg} ms (most ≤ ${m.workMs.p95}, worst ${m.workMs.max})`,
          `Pen down ${m.penDownMs.avg} ms (worst ${m.penDownMs.max}) · lift ${m.penUpMs.avg} ms (worst ${m.penUpMs.max})`,
          `Screen while writing: ${m.frames.slowPct}% slow frames, longest freeze ${m.frames.longestMs} ms`,
          `Pressure ${m.pressure} (touch force ${m.touchForce}) · canvases ${m.canvases} using ${m.canvasMB} MB · screen ×${m.dpr}`,
        ].join("\n");
      };
      document.body.append(panel); draw(); tick = setInterval(draw, 2000);
    },
  };
  let taps = 0, tapT = 0;
  document.addEventListener("click", e => {
    if (!e.target.closest || !e.target.closest(".inkSave, .nbPg")) return;
    const now = Date.now(); taps = now - tapT < 700 ? taps + 1 : 1; tapT = now;
    if (taps >= 5) { taps = 0; api.open(); }
  });
  return api;
})();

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
    sel.el = h("div", { class: "inkSel", style: { left: a / 100 + "%", top: b / H * 100 + "%", width: (c - a) / 100 + "%", height: (e - b) / H * 100 + "%" } }, h("i", { class: "inkSelH" }));
    sel.sf.host.append(sel.el); cfg.onChange && cfg.onChange();
  };
  const api = {
    sel, clearSel,
    deleteSel() { if (!sel.sf) return; const nb = sel.sf.nb, arr = nb.pages.get(sel.sf.key) || [], gone = arr.filter(s => sel.ids.includes(s.id)); inkDelete(sel.sf, gone); clearSel(); },
    // turn the selected writing into another pen (keeps its size relative to the pen; colour kept unless it can't fit)
    retoolSel(tool) {
      if (!sel.sf || !PENS[tool]) return false; const nb = sel.sf.nb, arr = nb.pages.get(sel.sf.key) || [];
      const before = [], after = [];
      for (const s of arr) {
        if (!sel.ids.includes(s.id) || s.legacy || ["washi", "stk"].includes(s.t) || s.t === tool) continue;
        before.push({ ...s, d: s.d.slice(), _st: null });
        const ow = PENS[s.t] ? PENS[s.t].w : (OLD_PEN_W[s.t] || 0.0019);
        if (s.t === "rainbow" || s.t === "hl" || tool === "hl" || !s.c) s.c = INKP.col[tool];
        s.w = Math.round(PENS[tool].w * (s.w / ow) * 1e5) / 1e5; s.t = tool; delete s.h;
        if (tool === "ball" || tool === "fountain") { let lo = 1e9, hi = -1; for (let i = 2; i < s.d.length; i += 3) { lo = Math.min(lo, s.d[i]); hi = Math.max(hi, s.d[i]); } if (hi - lo > 3) s.v = 2; else delete s.v; }
        s._st = null; after.push(s);
      }
      if (!after.length) return true;
      InkStore.write(nb, after.map(s => ({ o: "a", p: sel.sf.key, id: s.id, s })));
      pushUndo(nb, { k: "put", p: sel.sf.key, before, after: after.map(s => ({ ...s, d: s.d.slice() })) }); sel.sf.redraw(); showSel(); return true;
    },
    recolorSel(c) {
      if (!sel.sf) return false; const nb = sel.sf.nb, arr = nb.pages.get(sel.sf.key) || [];
      const before = [], after = [];
      for (const s of arr) if (sel.ids.includes(s.id) && !s.legacy && !["rainbow", "washi", "stk"].includes(s.t)) { before.push({ ...s, _st: null }); s.c = c; after.push(s); }
      if (!after.length) return true;
      InkStore.write(nb, after.map(s => ({ o: "a", p: sel.sf.key, id: s.id, s })));
      pushUndo(nb, { k: "put", p: sel.sf.key, before, after: after.map(s => ({ ...s })) }); sel.sf.redraw(); return true;
    },
  };
  function begin(e) {
    if (!cfg.enabled() || e.pointerType === "touch" || e.button > 0) return;
    const T0 = performance.now(), sf = cfg.resolve(e); if (!sf) { INKSTAT.down(e, null); return; }
    try { beginOn(e, sf); } finally { if (cur) INKSTAT.down(e, sf, performance.now() - T0); }
  }
  function beginOn(e, sf) {
    e.preventDefault(); e.stopPropagation();
    INK_SCROLLED = false;
    try { cfg.el.setPointerCapture(e.pointerId); } catch (err) {}
    const r = sf.host.getBoundingClientRect(), [x, y] = unitsOf(r, e), tool = INKP.tool;
    if (tool === "eraser") { INK_DOWN = true; cur = { mode: "erase", sf, r, gone: [] }; eraseAt(x, y); return; }
    if (tool === "lasso") {
      if (sel.sf === sf && sel.box && Math.hypot(x - sel.box[2], y - sel.box[3]) < 24 * 10000 / r.width) {
        const list = sf.strokes().filter(s => sel.ids.includes(s.id) && !s.legacy);
        liveCanvases(sf); for (const s of list) s._hidden = true; sf.redraw();
        cur = { mode: "scale", sf, r, ax: sel.box[0], ay: sel.box[1], cx: sel.box[2], cy: sel.box[3], f: 1, list }; scaleDraw(); return;
      }
      if (sel.sf === sf && sel.box && x >= sel.box[0] && x <= sel.box[2] && y >= sel.box[1] && y <= sel.box[3]) {
        const list = sf.strokes().filter(s => sel.ids.includes(s.id) && !s.legacy);
        liveCanvases(sf); for (const s of list) s._hidden = true; sf.redraw();
        cur = { mode: "move", sf, r, x0: x, y0: y, dx: 0, dy: 0, list }; moveDraw(); return;
      }
      clearSel(); liveCanvases(sf); cur = { mode: "lasso", sf, r, poly: [x, y] }; return;
    }
    if (sel.sf) clearSel();
    liveCanvases(sf);
    if (tool === "washi") { const s = { id: uid36("k"), t: "washi", c: INKP.washi, w: Math.round(0.03 * INKP.size.washi * 1e5) / 1e5, d: [Math.round(x), Math.round(y), 50, Math.round(x), Math.round(y), 50] }; cur = { mode: "shape", sf, r, s }; return; }
    if (tool === "sticker") {
      const k = STICKERS[INKP.sticker] ? INKP.sticker : "tooth", [ar, , vw, f] = STICKERS[k], W = 850 * INKP.size.sticker * (f || (vw ? 1.7 : 1)), H = W * ar;
      const s = { id: uid36("k"), t: "stk", c: k, w: 0, d: [] }; stkCorners(s, x, y, W, H);
      cur = { mode: "shape", sf, r, s, W, H }; liveFull(); return;
    }
    const pen = PENS[tool];
    const pt = e.pointerType, sim = INKP.flat[pt] !== false && (pt === "pen" || pt === "mouse"), p0 = sim ? Math.round(speedPressure(0.35) * 100) : press(e);
    const s = { id: uid36("k"), t: tool, c: tool === "rainbow" ? "" : INKP.col[tool], w: Math.round(pen.w * INKP.size[tool] * 1e5) / 1e5, d: [Math.round(x), Math.round(y), p0] };
    if (tool === "rainbow") s.h = Math.round(Math.random() * 360);
    if (tool === "ball" || tool === "fountain") { s.v = 2; s._live = true; }
    cur = { mode: "pen", sf, r, s, sm: { x, y, t: e.timeStamp }, raw: [x, y, p0], drawn: -1, hold: [x, y],
      pt, sim, sv: 0.35, lt: e.timeStamp, lx: e.clientX, ly: e.clientY, rpMin: e.pressure, rpMax: e.pressure };
    paintLive();
  }
  function liveFull() { liveClear(); drawStroke(liveCtx(), cur.s, cur.sf.K); }
  function trySnap() {
    const c = cur; if (!c || c.mode !== "pen" || c.snapped) return;
    const r = recognizeShape(c.s.d); if (!r) return;
    c.s.d = r.d; c.s._st = null; delete c.s.v; c.snapped = r.kind; liveFull();
  }
  function scaleDraw() {
    const lc = liveCtx(), K = cur.sf.K, f = cur.f, H = 10000 * cur.sf.aspect; liveClear();
    lc.save(); lc.translate(cur.ax * K, cur.ay * K); lc.scale(f, f); lc.translate(-cur.ax * K, -cur.ay * K); for (const s of cur.list) drawStroke(lc, s, K); lc.restore();
    Object.assign(sel.el.style, { width: (cur.cx - cur.ax) * f / 100 + "%", height: (cur.cy - cur.ay) * f / H * 100 + "%" });
  }
  function moveDraw() {
    const lc = liveCtx(), K = cur.sf.K; liveClear();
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
    const lc = liveCtx();
    const tail = [Math.round(cur.raw[0]), Math.round(cur.raw[1]), cur.raw[2]].concat(cur.pred || []);
    const pad = s.w * 10000 * K * (s.t === "neon" ? 4 : 1.5) + 4;
    if (isOutline(s)) {
      // while writing: finished parts are drawn once in chunks; only the newest bit (and the tip) is redrawn each time
      const t = { ...s, d: s.d.concat(tail), _st: null }, tn = t.d.length / 3;
      if (!cur.chunks) { cur.chunks = []; cur.cEnd = -1; }
      if (cur.tbox) {
        const tb = cur.tbox; clearBox(lc, tb); let clip = false;
        for (const ch of cur.chunks) if (boxHit(ch.box, tb)) { if (!clip) { clip = true; lc.save(); lc.beginPath(); lc.rect(tb[0], tb[1], tb[2] - tb[0], tb[3] - tb[1]); lc.clip(); } drawOutline(lc, t, K, ch.a, ch.b); }
        if (clip) lc.restore();
      }
      const stable = n - 2;
      if (stable - cur.cEnd >= 8) { const a = cur.cEnd + 1; drawOutline(lc, t, K, a, stable); cur.chunks.push({ a, b: stable, box: piecesBox(t, K, a, stable, pad) }); cur.cEnd = stable; }
      const a = cur.cEnd + 1;
      if (a <= tn - 1) { drawOutline(lc, t, K, a, tn - 1); cur.tbox = piecesBox(t, K, a, tn - 1, pad); } else cur.tbox = null;
      return;
    }
    if (isPathPen(s.t)) { const d = s.d.concat(tail), bx = boxOf(d, K, pad); if (cur.box) bx[0] = Math.min(bx[0], cur.box[0]), bx[1] = Math.min(bx[1], cur.box[1]), bx[2] = Math.max(bx[2], cur.box[2]), bx[3] = Math.max(bx[3], cur.box[3]); clearBox(lc, bx); cur.box = bx; drawPathPen(lc, s, K, tail); return; }
    const tb = cur.tbox;
    if (tb) {
      clearBox(lc, tb);
      const d = s.d, hw = s.w * 10000 * K, top = Math.min(cur.drawn, n - 1);
      let any = false;
      for (let j = 0; j <= top; j++) {
        const a = Math.max(0, j - 1), b = Math.min(n - 1, j + 1);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = a; i <= b; i++) { const x = d[i * 3] * K, y = d[i * 3 + 1] * K; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 + hw < tb[0] || x0 - hw > tb[2] || y1 + hw < tb[1] || y0 - hw > tb[3]) continue;
        if (!any) { any = true; lc.save(); lc.beginPath(); lc.rect(tb[0], tb[1], tb[2] - tb[0], tb[3] - tb[1]); lc.clip(); }
        drawPieces(lc, s, K, j, j);
      }
      if (any) lc.restore();
    }
    if (n - 2 > cur.drawn) { drawPieces(lc, s, K, cur.drawn + 1, n - 2); cur.drawn = n - 2; }
    const i0 = Math.max(0, n - 2), st = strokeState(s);
    const t = { ...s, d: s.d.slice(i0 * 3).concat(tail), _st: null, _cum0: st.cum[i0] };
    t.d[2] = Math.round(st.pr[i0] * 100); if (s.t === "rainbow") t.h = hueAt(s.h || 330, st.cum[i0]);
    const tn = t.d.length / 3; cur.tbox = boxOf(t.d, K, pad); drawPieces(lc, t, K, n >= 2 ? 1 : 0, tn - 1);
  }
  function move(e) {
    if (!cur) return;
    const T0 = performance.now();
    moveOn(e);
    if (cur && cur.mode === "pen") INKSTAT.move(e, cur.evs || [e], performance.now() - T0, !!cur.pred);
  }
  function moveOn(e) {
    e.preventDefault();
    if (INK_SCROLLED) { INK_SCROLLED = false; const r0 = cur.r, r1 = cur.sf.host.getBoundingClientRect(); cur.r = r1; if (cur.mode === "move") { cur.x0 += (r0.left - r1.left) / r1.width * 10000; cur.y0 += (r0.top - r1.top) / r1.width * 10000; } }
    const evs = cur.evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (cur.mode === "erase") { for (const ev of evs) { const [x, y] = unitsOf(cur.r, ev); eraseAt(x, y); } return; }
    if (cur.mode === "lasso") {
      for (const ev of evs) { const [x, y] = unitsOf(cur.r, ev); cur.poly.push(x, y); }
      const lc = liveCtx(), K = cur.sf.K; liveClear();
      lc.save(); lc.setLineDash([6, 5]); lc.lineWidth = 1.5 * DPR_CAP(); lc.strokeStyle = "#7c3aed"; lc.beginPath();
      for (let i = 0; i < cur.poly.length; i += 2) lc[i ? "lineTo" : "moveTo"](cur.poly[i] * K, cur.poly[i + 1] * K); lc.stroke(); lc.restore(); return;
    }
    if (cur.mode === "scale") {
      const [x, y] = unitsOf(cur.r, evs[evs.length - 1]), dx = cur.cx - cur.ax, dy = cur.cy - cur.ay;
      cur.f = Math.max(0.2, Math.min(5, ((x - cur.ax) * dx + (y - cur.ay) * dy) / (dx * dx + dy * dy || 1))); scaleDraw(); return;
    }
    if (cur.mode === "move") { const [x, y] = unitsOf(cur.r, evs[evs.length - 1]); cur.dx = x - cur.x0; cur.dy = y - cur.y0; moveDraw(); return; }
    if (cur.mode === "shape") {
      const [x, y] = unitsOf(cur.r, evs[evs.length - 1]), s = cur.s;
      if (s.t === "washi") { s.d[3] = Math.round(x); s.d[4] = Math.round(y); } else stkCorners(s, x, y, cur.W, cur.H);
      liveFull(); return;
    }
    const { s, sm } = cur;
    if (cur.snapped) {
      if (cur.snapped === "line") { const [x, y] = unitsOf(cur.r, evs[evs.length - 1]), n = s.d.length / 3, pr = s.d[2], x0 = s.d[0], y0 = s.d[1], k = Math.max(2, Math.round(Math.hypot(x - x0, y - y0) / 40)); s.d = []; for (let i = 0; i <= k; i++) s.d.push(Math.round(x0 + (x - x0) * i / k), Math.round(y0 + (y - y0) * i / k), pr); s._st = null; void n; liveFull(); }
      return;
    }
    for (const ev of evs) {
      const [rx, ry] = unitsOf(cur.r, ev);
      if (ev.pressure < cur.rpMin) cur.rpMin = ev.pressure; if (ev.pressure > cur.rpMax) cur.rpMax = ev.pressure;
      let p;
      if (cur.sim) {
        const dt = Math.max(1, ev.timeStamp - cur.lt), v = Math.hypot(ev.clientX - cur.lx, ev.clientY - cur.ly) / dt;
        cur.sv += (v - cur.sv) * (1 - Math.exp(-dt / 45)); cur.lt = ev.timeStamp; cur.lx = ev.clientX; cur.ly = ev.clientY;
        p = Math.round(speedPressure(cur.sv) * 100);
      } else p = press(ev);
      cur.raw = [rx, ry, p];
      const keep = Math.pow(INKP.stab, Math.min(4, Math.max(0, ev.timeStamp - sm.t) / 16.7)); sm.t = ev.timeStamp;
      sm.x += (rx - sm.x) * (1 - keep); sm.y += (ry - sm.y) * (1 - keep);
      const n = s.d.length, dx = sm.x - s.d[n - 3], dy = sm.y - s.d[n - 2];
      if (dx * dx + dy * dy < (s.t === "hl" ? 400 : 30)) { s.d[n - 1] = Math.max(s.d[n - 1], p); continue; }
      s.d.push(Math.round(sm.x), Math.round(sm.y), p);
    }
    cur.pred = null;
    if (e.getPredictedEvents && !isPathPen(s.t)) {
      const pe = e.getPredictedEvents(), ev = pe[pe.length - 1];
      if (ev) { const [px, py] = unitsOf(cur.r, ev); if (Math.hypot(px - cur.raw[0], py - cur.raw[1]) < 250) cur.pred = [Math.round(px), Math.round(py), cur.raw[2]]; }
    }
    const [hx, hy] = cur.raw;
    if (Math.hypot(hx - cur.hold[0], hy - cur.hold[1]) > 35 || !cur.holdT) { cur.hold = [hx, hy]; clearTimeout(cur.holdT); cur.holdT = setTimeout(trySnap, 650); }
    paintLive();
  }
  function end() {
    const c = cur; cur = null; if (!c) return;
    INK_DOWN = false; INK_UP_AT = performance.now(); c.sf.busy = false; c.pred = null; if (INK_WAIT.length) setTimeout(inkResume, 0);
    if (c.mode === "erase") { if (c.raf) cancelAnimationFrame(c.raf); for (const s of c.gone) delete s._hidden; if (c.gone.length) inkDelete(c.sf, c.gone); else c.sf.redraw(); return; }
    if (c.mode === "lasso") {
      liveClear();
      if (c.poly.length < 6) return;
      const ids = c.sf.strokes().filter(s => { let n = 0, inn = 0; for (let i = 0; i < s.d.length; i += 3) { n++; if (pointIn(c.poly, s.d[i], s.d[i + 1])) inn++; } return n && inn / n >= 0.6; }).map(s => s.id);
      if (!ids.length) return; sel.sf = c.sf; sel.ids = ids; showSel(); return;
    }
    if (c.mode === "scale") {
      for (const s of c.list) delete s._hidden; liveClear();
      if (Math.abs(c.f - 1) < 0.02) { c.sf.redraw(); showSel(); return; }
      inkScale(c.sf, sel.ids, c.ax, c.ay, c.f); showSel(); return;
    }
    if (c.mode === "move") {
      const dx = Math.round(c.dx), dy = Math.round(c.dy); sel.el.style.transform = "";
      for (const s of c.list) delete s._hidden;
      liveClear();
      if (Math.abs(dx) + Math.abs(dy) < 4) { c.sf.redraw(); return; }
      inkMove(c.sf, sel.ids, dx, dy); showSel(); return;
    }
    clearTimeout(c.holdT);
    if (c.mode === "shape") {
      const s = c.s; liveClear();
      if (s.t === "washi" && Math.hypot(s.d[3] - s.d[0], s.d[4] - s.d[1]) < 80) return; // a tap: no tape
      inkAdd(c.sf, s); return;
    }
    const { s, sf } = c;
    delete s._live;
    if (c.pt === "pen" || c.pt === "mouse") {
      const flat = c.rpMax - c.rpMin <= 0.03;
      if (!flat || s.d.length >= 24) { if (INKP.flat[c.pt] !== flat) { INKP.flat[c.pt] = flat; saveInkPrefs(); } }
    }
    if (c.snapped) { delete s.v; inkAdd(sf, s); liveClear(); return; }
    // catch up: finish where the Pencil lifted
    const n = s.d.length, [x1, y1, p1] = c.raw, x0 = s.d[n - 3], y0 = s.d[n - 2], dist = Math.hypot(x1 - x0, y1 - y0);
    if (dist > 6) { const k = Math.min(4, Math.ceil(dist / 30)); for (let i = 1; i <= k; i++) s.d.push(Math.round(x0 + (x1 - x0) * i / k), Math.round(y0 + (y1 - y0) * i / k), p1); }
    if (s.d.length > 3000 * 3) s.d.length = 3000 * 3;
    s._st = null;
    inkAdd(sf, s);                         // draws onto the page canvas…
    const bx = boxOf(s.d, sf.K, s.w * 10000 * sf.K * 4 + 8); clearBox(liveCtx(), bx); clearBox(liveCtx(), c.tbox); clearBox(liveCtx(), c.box); // …then clears the live layer in the same frame
    if (INKP.tool !== "rainbow" && s.c && INKP.recent[0] !== s.c) { INKP.recent = [s.c, ...INKP.recent.filter(x => x !== s.c)].slice(0, 5); saveInkPrefs(); }
  }
  cfg.el.addEventListener("pointerdown", begin, true);
  cfg.el.addEventListener("pointermove", move, true);
  cfg.el.addEventListener("pointerup", e => { if (cur) { e.preventDefault(); e.stopPropagation(); const T0 = performance.now(); end(); INKSTAT.up(performance.now() - T0); } }, true);
  cfg.el.addEventListener("pointercancel", () => { if (cur) { INKSTAT.cancel(); end(); INKSTAT.up(0); } }, true);
  // iPad: the Pencil must not scroll the page; fingers still do
  const palms = new Set();
  const guard = e => {
    if (!cfg.enabled()) return;
    const all = [...e.touches], pen = all.some(t => t.touchType === "stylus");
    if (pen) for (const t of all) if (t.touchType === "stylus") INKSTAT.force(t.force);
    if (e.type === "touchstart") {
      // a hand resting on the screen while the Pencil writes is a palm, not a scroll
      if (pen || INK_DOWN || performance.now() - INK_UP_AT < 150) for (const t of all) if (t.touchType !== "stylus") palms.add(t.identifier);
    }
    if (pen || (e.type === "touchmove" && [...e.changedTouches].some(t => palms.has(t.identifier)))) { if (e.cancelable) e.preventDefault(); }
  };
  const forget = e => { for (const t of e.changedTouches) palms.delete(t.identifier); };
  cfg.el.addEventListener("touchend", forget, { passive: true });
  cfg.el.addEventListener("touchcancel", forget, { passive: true });
  cfg.el.addEventListener("touchstart", guard, { passive: false });
  cfg.el.addEventListener("touchmove", guard, { passive: false });
  return api;
}

/* ---------- edits (with undo) ---------- */
function pushUndo(nb, a) { nb.undo.push(a); if (nb.undo.length > 100) nb.undo.shift(); nb.redo = []; inkUndoSync(); }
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
function inkScale(sf, ids, ax, ay, f) {
  const nb = sf.nb, arr = nb.pages.get(sf.key) || [], before = [], after = [];
  for (const s of arr) if (ids.includes(s.id) && !s.legacy) {
    before.push({ ...s, d: s.d.slice(), _st: null });
    for (let i = 0; i < s.d.length; i += 3) { s.d[i] = Math.round(ax + (s.d[i] - ax) * f); s.d[i + 1] = Math.round(ay + (s.d[i + 1] - ay) * f); }
    if (s.w) s.w = Math.round(s.w * f * 1e5) / 1e5; s._st = null; after.push(s);
  }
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
  inkUndoSync();
}

/* ---------- toolbar (shared) ---------- */
// Neon = the ballpoint shape with a glow and light rays around the tip, so it doesn't look like the Ballpoint
const PEN_ICON = (tool0, col) => tool0 === "neon" ? PEN_ICON0("neon", col).replace(/(<svg[^>]*>)/, `$1<circle cx="12" cy="19" r="5" fill="${col}" opacity=".28"/>`).replace("</svg>", `<path d="M4.6 19.2H3M21 19.2h-1.6M6.6 14.6l-1.2-1.1M17.4 14.6l1.2-1.1M7.4 23l-1 .8M16.6 23l1 .8" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/></svg>`) : PEN_ICON0(tool0, col);
const PEN_ICON0 = (tool0, col) => {
  const tool = tool0 === "glitter" ? "gel" : tool0, tip = tool === "rainbow" ? "url(#inkRainbow)" : col;
  if (tool0 === "glitter") return PEN_ICON("gel", col).replace("</svg>", '<path d="M18 3.5l.9 2 2 .9-2 .9-.9 2-.9-2-2-.9 2-.9z" fill="#ffd84d" stroke="#3b3950" stroke-width=".6"/><circle cx="5.5" cy="7" r="1.2" fill="#ffb3c8"/></svg>');
  const body = { ball: "M9 3h6v12l-3 6-3-6z", gel: "M8.5 3h7v12l-3.5 6-3.5-6z", fountain: "M12 2c3 3 4 7 4 11l-4 8-4-8c0-4 1-8 4-11z", rainbow: "M9 3h6v12l-3 6-3-6z", neon: "M9 3h6v12l-3 6-3-6z", hl: "M7.5 3h9v10l-2 3v5h-5v-5l-2-3z" }[tool];
  const tipPath = { ball: "M10 15h4l-2 6z", gel: "M9.5 15h5L12 21z", fountain: "M9.6 14.5h4.8L12 21z", rainbow: "M10 15h4l-2 6z", neon: "M10 15h4l-2 6z", hl: "M9.5 16h5v5h-5z" }[tool];
  return `<svg viewBox="0 0 24 24" class="penI ${tool}"><path d="${body}" fill="#fff" stroke="#3b3950" stroke-width="1.2" stroke-linejoin="round"/><path d="${tipPath}" fill="${tip}" stroke="#3b3950" stroke-width="1" stroke-linejoin="round"/><rect x="${tool === "hl" ? 7.5 : 9}" y="6" width="${tool === "hl" ? 9 : 6}" height="3" fill="${tip}" opacity=".9"/></svg>`;
};
const TB = new Set();
function inkToolbarSync() { for (const t of TB) if (t.isConnected) t._render(); else TB.delete(t); }
function inkUndoSync() { for (const t of TB) if (!t.isConnected) TB.delete(t); else if (t._undo) { const nb = t._nb && t._nb(); t._undo.disabled = !(nb && nb.undo.length); t._redo.disabled = !(nb && nb.redo.length); } }
/* opts: { nb(), input, onDone?, extraLeft?: [nodes], extraRight?: [nodes] } */
function inkToolbar(opts) {
  const el = h("div", { class: "inkTB", role: "toolbar", "aria-label": "Pens" });
  let pop = null;
  const closePop = () => { if (pop) { pop.remove(); pop = null; } };
  const setTool = k => {
    if (PENS[k] && opts.input && opts.input.sel.sf && opts.input.retoolSel && opts.input.retoolSel(k)) { closePop(); inkToolbarSync(); return; }
    INKP.tool = k; saveInkPrefs(); if (k !== "lasso") opts.input && opts.input.clearSel(); closePop(); inkToolbarSync(); };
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
    const isPen = !!PENS[t] || t === "washi" || t === "sticker";
    const washi = toolBtn("washi", "Washi tape", '<svg viewBox="0 0 24 24" class="penI"><circle cx="10" cy="11" r="7.5" fill="#f9c6d7" stroke="#3b3950" stroke-width="1.2"/><circle cx="10" cy="11" r="3" fill="#fff" stroke="#3b3950" stroke-width="1.1"/><path d="M10 18.5h11v-4l-1.5 1-1.5-1-1.5 1-1.5-1-1.5 1" fill="#f9c6d7" stroke="#3b3950" stroke-width="1.1" stroke-linejoin="round"/><path d="M5 8l2 2M6 13l2-1" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>');
    const sticker = toolBtn("sticker", "Stickers", '<svg viewBox="0 0 24 24" class="penI"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5V14l-6 6H5.5A1.5 1.5 0 0 1 4 18.5z" fill="#fff3a6" stroke="#3b3950" stroke-width="1.2" stroke-linejoin="round"/><path d="M14 20v-4.5a1.5 1.5 0 0 1 1.5-1.5H20" fill="#ffe066" stroke="#3b3950" stroke-width="1.2" stroke-linejoin="round"/><circle cx="9.5" cy="10" r="1" fill="#3b3950"/><circle cx="14.5" cy="10" r="1" fill="#3b3950"/><path d="M9.5 13q2.5 2 5 0" fill="none" stroke="#3b3950" stroke-width="1.1" stroke-linecap="round"/></svg>');
    let mid = [];
    if (sel) mid = [h("span", { class: "tbHint" }, "Drag to move · corner to resize · tap a pen or colour to change it"), h("button", { class: "tbBtn", onclick: () => opts.input.deleteSel() }, "Delete"), ...INKP.recent.slice(0, 4).map(c => h("button", { class: "sw", style: { background: c }, title: "Recolour", "aria-label": "Recolour", onclick: () => setCol(c) }))];
    else if (PENS[t] && t !== "rainbow") {
      const cols = t === "hl" ? HL_COLS.map(x => x[0]) : INKP.recent.slice(0, 4);
      mid = [...cols.map(c => h("button", { class: "sw" + (INKP.col[t] === c ? " on" : ""), style: { background: c }, title: "Colour", "aria-label": "Colour " + c, onclick: () => setCol(c) })),
        t === "hl" ? null : h("button", { class: "sw more", title: "More colours", "aria-label": "More colours", onclick: ev => { ev.stopPropagation(); openPop(ev.currentTarget); } }, "+")];
    } else if (t === "rainbow") mid = [h("span", { class: "tbHint" }, "Colours change as you write 🌈")];
    else if (t === "washi") mid = Object.entries(WASHI).map(([k, w]) => { const c = h("canvas", { width: 88, height: 30 }); drawWashi(c.getContext("2d"), { t: "washi", c: k, w: 0.23, d: [700, 1550, 50, 9300, 1550, 50] }, 0.0094); return h("button", { class: "wsw" + (INKP.washi === k ? " on" : ""), title: w.n, "aria-label": w.n, onclick: () => { INKP.washi = k; saveInkPrefs(); inkToolbarSync(); } }, c); });
    else if (t === "sticker") mid = STK_ORDER.filter(k => STICKERS[k]).map(k => h("button", { class: "stk" + (INKP.sticker === k ? " on" : ""), title: STICKERS[k][4] || k, "aria-label": "Sticker " + (STICKERS[k][4] || k), onclick: () => { INKP.sticker = k; saveInkPrefs(); inkToolbarSync(); } }, h("img", { src: STK_IMG[k].src, alt: "" })));
    else if (t === "eraser") mid = [h("span", { class: "tbHint" }, "Touch a stroke to erase it")];
    else if (t === "lasso") mid = [h("span", { class: "tbHint" }, "Circle writing to select it")];
    // stroke stabilization: 0 = raw Pencil, higher = smoother lines (a little more trailing)
    let stab = null;
    if (PENS[t]) {
      const v = Math.round(INKP.stab / 0.0085), out = h("b", { class: "num" }, v + "%");
      const rng = h("input", { type: "range", min: 0, max: 100, step: 5, value: v, "aria-label": "Stroke stabilization",
        oninput: e => { const x = +e.target.value; INKP.stab = Math.round(x * 0.0085 * 1000) / 1000; out.textContent = x + "%"; },
        onchange: saveInkPrefs });
      stab = h("label", { class: "stabW", title: "Stroke stabilization: smooths shaky lines. Higher = smoother but trails a bit more." }, h("span", {}, "Stabilize"), rng, out);
    }
    const sizes = isPen ? SIZES.map(([v, n]) => h("button", { class: "sz" + (INKP.size[t] === v ? " on" : ""), title: n, "aria-label": n, onclick: () => { INKP.size[t] = v; saveInkPrefs(); inkToolbarSync(); } }, h("i", { style: { width: 3 + v * 5 + "px", height: 3 + v * 5 + "px" } }))) : [];
    const undo = h("button", { class: "tb", title: "Undo", "aria-label": "Undo", disabled: !(nb && nb.undo.length), onclick: () => nb && inkUndoRedo(nb, false), html: '<svg viewBox="0 0 24 24" class="icon"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>' });
    const redo = h("button", { class: "tb", title: "Redo", "aria-label": "Redo", disabled: !(nb && nb.redo.length), onclick: () => nb && inkUndoRedo(nb, true), html: '<svg viewBox="0 0 24 24" class="icon"><path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/></svg>' });
    el._undo = undo; el._redo = redo; el._nb = opts.nb;
    el.replaceChildren(...[...(opts.extraLeft || []), h("div", { class: "tbPens" }, ...pens, sticker, eraser, lasso), h("span", { class: "sep" }), ...mid, sizes.length ? h("span", { class: "sep" }) : null, ...sizes, stab ? h("span", { class: "sep" }) : null, stab,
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
