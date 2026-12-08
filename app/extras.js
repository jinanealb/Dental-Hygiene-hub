/* ---------------- Back up / move data, and "open on phone" (local app) ---------------- */
S.local = !!window.__LOCAL__;
S.server = !!(window.__LOCAL__ && window.__LOCAL__.mode === "server");
async function collectBackup() {
  const out = { app: "chairside", v: 1, at: new Date().toISOString(), from: S.local ? "computer" : "artifact", settings: null, semester: window.planGetState ? planGetState() : null, books: [] };
  const s = await settingsDoc().get(); out.settings = s.exists ? s.data() : null;
  const shelf = await shelfCol().get();
  for (const d of shelf.docs) {
    const [m, c] = await Promise.all([annCol(d.id).get(), cardCol(d.id).get()]);
    out.books.push({ id: d.id, doc: d.data(), marks: m.docs.map(x => ({ id: x.id, d: x.data() })), cards: c.docs.map(x => ({ id: x.id, d: x.data() })) });
  }
  return out;
}
async function downloadBackup(btn) {
  if (!S.db || !S.uid) { toast("Sign in first, so there's something to back up."); return; }
  btn.disabled = true;
  try {
    const data = JSON.stringify(await collectBackup());
    const name = `chairside-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const dl = !S.local && window.claude ? await claude.use("downloads") : null;
    if (dl) {
      try { await dl.save({ filename: name, data }); toast("Backup saved."); }
      catch (e) { if (!e || e.code !== "declined") toast("Couldn't save the backup file."); }
    } else {
      const a = h("a", { href: URL.createObjectURL(new Blob([data], { type: "application/json" })), download: name });
      document.body.append(a); a.click(); a.remove(); toast("Backup downloaded.");
    }
  } catch (e) { toast("Couldn't make the backup. Check your connection and try again."); }
  btn.disabled = false;
}
async function restoreBackup(file) {
  let j;
  try { j = JSON.parse(await file.text()); } catch (e) { j = null; }
  if (!j || j.app !== "chairside") { toast("That file isn't a Chairside Study backup."); return; }
  const set = moveSheet("Restoring your backup");
  let ok = 0; const skipped = [], needFile = [];
  try {
    if (j.semester && window.planSetState) planSetState(j.semester);
    if (j.settings) { Object.assign(S.settings, j.settings); await settingsDoc().set({ ...S.settings }); if (S.settings.pal) applyPal(S.settings.pal); }
    for (let i = 0; i < j.books.length; i++) {
      const b = j.books[i];
      set(i / j.books.length, `Book ${i + 1} of ${j.books.length}`);
      const here = b.doc.index ? await fetch(blobUrl(b.doc.index)).then(r => r.ok).catch(() => false) : false;
      if (!here && !S.local) { skipped.push(b.doc.title || "Untitled"); continue; }
      // on your own server/computer: keep the book and its marks; its file is added once when you open it
      if (!here) needFile.push(b.doc.title || "Untitled");
      await shelfCol().doc(b.id).set(here ? b.doc : { ...b.doc, storage: "device", parts: [], needsFile: true, cover: null, coverTried: true });
      for (const m of b.marks) await annCol(b.id).doc(m.id).set(m.d);
      for (const c of b.cards) await cardCol(b.id).doc(c.id).set(c.d);
      ok++;
    }
    closeSheet(true);
    openSheet(...[h("h3", {}, "Backup restored"),
      h("p", { style: { margin: 0 } }, `Your checkmarks, grades and dates are back${ok ? `, plus highlights, notes and flashcards for ${pl(ok, "book")}` : ""}.`),
      skipped.length ? h("p", { class: "small muted", style: { margin: 0 } }, `Skipped because the book itself isn't here: ${skipped.join(", ")}. Add those books here first, then restore again.`) : null,
      needFile.length ? h("p", { class: "small", style: { margin: 0 } }, `${pl(needFile.length, "book")} need their file once: ${needFile.join(", ")}. Open each one from Books and choose the same PDF or EPUB you used before. Your highlights and notes stay on it.`) : null,
      h("div", { class: "row end" }, h("button", { class: "btn primary", onclick: closeSheet }, "OK"))].filter(Boolean));
  } catch (e) { closeSheet(true); toast("The restore stopped partway. Try again; nothing is lost."); }
}
function backupSheet() {
  const inp = h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: e => { const f = e.target.files[0]; if (f) { closeSheet(); restoreBackup(f); } } });
  openSheet(h("h3", {}, "Back up or move my data"),
    h("p", { class: "small muted", style: { margin: 0 } }, S.local
      ? (S.server ? "This copy lives on your server." : "This copy lives on your computer.") + " To move your progress to the online version (or back), download a backup here and restore it there."
      : "This copy is online and follows your claude.ai account. To move your progress to the app on your computer (or back), download a backup here and restore it there."),
    h("button", { class: "choice", onclick: e => downloadBackup(e.currentTarget) }, h("b", {}, "Download a backup"), h("span", { class: "small muted" }, "Checkmarks, grades, dates, highlights, notes and flashcards. Book files aren't included.")),
    h("button", { class: "choice", onclick: () => { inp.value = ""; inp.click(); } }, h("b", {}, "Restore from a backup file"), h("span", { class: "small muted" }, "Adds what's in the file to this copy. Nothing here is deleted.")),
    inp,
    h("div", { class: "row end" }, h("button", { class: "btn", onclick: closeSheet }, "Close")));
}
function phoneSheet() {
  const urls = (window.__LOCAL__ && window.__LOCAL__.urls) || [];
  const box = h("div", { style: { background: "#fff", padding: "10px", alignSelf: "center", border: "1px solid var(--line)" } });
  openSheet(h("h3", {}, "Open on your phone"),
    urls.length ? h("p", { class: "small", style: { margin: 0 } }, "Connect your phone to the same Wi-Fi as this computer, then scan this with the iPhone camera. In Safari, tap Share, then Add to Home Screen, so it opens like an app.")
      : h("p", { class: "small", style: { margin: 0 } }, "This computer isn't on a network right now. Connect to Wi-Fi and restart Chairside Study."),
    urls.length ? box : null,
    ...urls.map(u => h("div", { class: "num", style: { fontWeight: 700, textAlign: "center" } }, u)),
    h("p", { class: "small muted", style: { margin: 0 } }, "It only works while this computer is on and Chairside Study is running. If the phone can't connect, allow Chairside Study through Windows Firewall for private networks."),
    h("div", { class: "row end" }, h("button", { class: "btn", onclick: closeSheet }, "Close")));
  if (urls.length) loadScript("https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js").then(() => { new QRCode(box, { text: urls[0], width: 180, height: 180 }); }).catch(() => box.remove());
}
$("#btnBackup").onclick = backupSheet;
$("#btnPhone").onclick = phoneSheet;

/* Find a chapter in a book's outline. Prefers real chapter entries (with sub-sections, sensible length)
   over quick-reference lists that repeat chapter titles near the front of the book. */
function findChapter(outline, n, total) {
  const re1 = new RegExp(`^(?:chapter|ch\\.?|module)\\s*${n}\\b`, "i"), re2 = new RegExp(`^${n}(?:[\\s.:\\u2013\\u2014-]|$)`);
  const flat = []; const walk = (xs, l) => { for (const o of xs || []) { flat.push({ o, l }); walk(o.c, l + 1); } }; walk(outline, 0);
  const cands = [];
  flat.forEach((x, i) => {
    const t = (x.o.t || "").trim();
    if (!x.o.p || !(re1.test(t) || re2.test(t))) return;
    let end = (total || 0) + 1;
    // a chapter ends at the next chapter-like heading (some books list their sections as siblings of the chapter)
    const head = t => /^(?:chapter|ch\.?|module|unit|part|section|appendix)\b/i.test(t) || /^\d+(?:[\s.:\u2013\u2014-]|$)/.test(t);
    let j0 = -1;
    for (let j = i + 1; j < flat.length; j++) if (flat[j].l <= x.l && flat[j].o.p > x.o.p) { if (j0 < 0) j0 = j; if (head((flat[j].o.t || "").trim())) { end = flat[j].o.p; j0 = -2; break; } }
    if (j0 >= 0) end = flat[j0].o.p;
    const span = end - x.o.p;
    // a "part" that holds numbered chapters (e.g. Samaranayake: "2 Basic immunology" contains "8 …", "9 …") is not chapter n
    const holdsChapters = (x.o.c || []).some(c => /^(?:chapter|ch\.?|module)?\s*\d+(?:[\s.:\u2013\u2014-]|$)/i.test((c.t || "").trim()));
    cands.push({ o: x.o, p: x.o.p, end, span, l: x.l, score: (x.o.c && x.o.c.length ? 2 : 0) + (x.o.c && x.o.c.length >= 4 ? 1 : 0) + (span >= 2 && span <= 200 ? 1 : 0) - (holdsChapters ? 4 : 0), re1, re2 });
  });
  // same score and depth: the longer section wins (a workbook repeating the chapter titles has short entries)
  cands.sort((a, b) => b.score - a.score || a.l - b.l || (b.span > 200 || a.span > 200 ? 0 : b.span - a.span) || b.p - a.p);
  return cands[0] || null;
}

/* ---------------- Steadier text selection on PDF pages ----------------
   Same approach as the official PDF.js viewer: each text layer gets an invisible, unselectable
   "end of content" block. While selecting, it is moved right after the point being dragged, so
   crossing a blank gap can't make the browser jump to selecting the whole page. */
const EOC = new WeakMap();
function addEndOfContent(tl) { const end = h("div", { class: "endOfContent" }); tl.append(end); EOC.set(tl, end); }
function resetEoc(tl, end) { tl.append(end); end.style.width = ""; end.style.height = ""; end.style.top = ""; end.classList.remove("active"); tl.classList.remove("selecting"); }
let eocPrev = null;
document.addEventListener("selectionchange", () => {
  const layers = [...document.querySelectorAll("#pages .textLayer")].filter(tl => EOC.has(tl));
  if (!layers.length) return;
  const sel = document.getSelection();
  if (!sel.rangeCount) { layers.forEach(tl => resetEoc(tl, EOC.get(tl))); eocPrev = null; return; }
  const range = sel.getRangeAt(0);
  for (const tl of layers) { if (range.intersectsNode(tl)) tl.classList.add("selecting"); else resetEoc(tl, EOC.get(tl)); }
  if (sel.isCollapsed) { eocPrev = range.cloneRange(); return; }
  const modifyStart = eocPrev && (range.compareBoundaryPoints(Range.END_TO_END, eocPrev) === 0 || range.compareBoundaryPoints(Range.START_TO_END, eocPrev) === 0);
  let anchor = modifyStart ? range.startContainer : range.endContainer;
  if (anchor.nodeType === Node.TEXT_NODE) anchor = anchor.parentNode;
  const tl = anchor && anchor.parentElement && anchor.parentElement.closest(".textLayer");
  const end = tl && EOC.get(tl);
  if (end && anchor !== tl) {
    end.style.width = tl.offsetWidth + "px"; end.style.height = tl.offsetHeight + "px";
    anchor.parentElement.insertBefore(end, modifyStart ? anchor : anchor.nextSibling);
  }
  eocPrev = range.cloneRange();
});
// mouse: everything below the press point starts as "end of content"
$("#pages").addEventListener("mousedown", e => {
  const tl = e.target.closest && e.target.closest(".textLayer"); const end = tl && EOC.get(tl); if (!end) return;
  if (e.target !== tl) { const b = tl.getBoundingClientRect(); end.style.top = (Math.max(0, (e.clientY - b.top) / b.height) * 100).toFixed(2) + "%"; }
  end.classList.add("active");
});
document.addEventListener("mouseup", () => { for (const tl of document.querySelectorAll("#pages .textLayer.selecting, #pages .textLayer")) { const end = EOC.get(tl); if (end && end.classList.contains("active")) { end.style.top = ""; end.classList.remove("active"); } } });

/* ---------------- Notes that are still saving ----------------
   Each save makes the app reload the book's notes. A reload can come back before the newest stroke reached the
   server, which used to make fresh writing vanish for a moment. Saves/deletes stay "pending" until a reload
   shows them, and are laid over every reload until then. */
const ANN_PEND = { set: new Map(), del: new Set() };
function annMergePending(list, book) {
  const ids = new Set(list.map(a => a.id));
  for (const [id, x] of ANN_PEND.set) if (x.book === book && ids.has(id)) ANN_PEND.set.delete(id);
  for (const id of ANN_PEND.del) if (!ids.has(id)) ANN_PEND.del.delete(id);
  const out = list.filter(a => !ANN_PEND.del.has(a.id));
  for (const [id, x] of ANN_PEND.set) if (x.book === book && !ids.has(id)) out.push(x.a);
  return out;
}
// per-page fingerprint of the notes, so only pages that changed are redrawn
function annCanon(v) {
  if (Array.isArray(v)) return "[" + v.map(annCanon).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).filter(k => k[0] !== "_").sort().map(k => JSON.stringify(k) + ":" + annCanon(v[k])).join(",") + "}";
  return JSON.stringify(v === undefined ? null : v);
}
function annSig(list) {
  const m = new Map();
  for (const a of list) { const c = annCanon(a); for (const p of annPages(a)) m.set(p, (m.get(p) || "") + c + "\n"); }
  for (const [p, v] of m) m.set(p, v.split("\n").sort().join("\n"));
  return m;
}

/* ---------------- Start without internet + pick up new versions by itself ----------------
   The service worker (/sw.js, from the server) keeps a copy of the app for offline starts.
   When the app comes back to the screen, it asks the server which version is live; if it changed, it reloads
   (or, while a book or notebook is open, offers a Refresh button instead of interrupting). */
if ("serviceWorker" in navigator && location.protocol === "https:" && window.__LOCAL__ && window.__LOCAL__.mode === "server") {
  navigator.serviceWorker.register("/sw.js").catch(e => console.warn("offline support unavailable", e));
}
(() => {
  const mine = window.__LOCAL__ && window.__LOCAL__.build; if (!mine) return;
  let hiddenAt = 0, offered = false;
  const busy = () => document.body.classList.contains("reading") || document.body.classList.contains("noting") || !$("#sheetBack").hidden || document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  async function check() {
    try {
      const r = await fetch("/api/appver", { cache: "no-store" }); if (!r.ok) return;
      const live = (await r.json()).build; if (!live || live === mine) return;
      if (!busy()) { location.reload(); return; }
      if (offered) return; offered = true;
      const b = h("button", { class: "btn primary", style: { marginLeft: "10px" }, onclick: () => location.reload() }, "Refresh");
      const d = h("div", {}, "A new version of the app is ready.", b); $("#toast").append(d); setTimeout(() => d.remove(), 20000);
    } catch (e) {}
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) hiddenAt = Date.now(); else if (Date.now() - hiddenAt > 30000) check(); });
  setInterval(() => { if (!document.hidden) check(); }, 30 * 60 * 1000);
})();

/* No whole-page zoom on iPad/iPhone (Dec 8 2026: her palm pinched the whole website while writing).
   Safari ignores user-scalable=no in a normal tab, but cancelling its "gesture" events stops the page zoom.
   Only Safari fires these, so the laptop keeps Ctrl+scroll zoom. The notes pages and the book pages
   still zoom by themselves with a pinch (their own handlers, below and in notes.js). */
(function () {
  const stop = e => e.preventDefault();
  for (const t of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(t, stop, { passive: false });
  // Books: pinch zooms the book page (preview with a CSS scale, then a real re-layout at the end)
  const sc = document.getElementById("scroller"), pg = document.getElementById("pages");
  if (!sc || !pg) return;
  let z0 = 1, on = false;
  sc.addEventListener("gesturestart", e => {
    e.preventDefault(); if (typeof S === "undefined" || (!S.idx && !isEpub())) return;
    on = true; z0 = S.zoom || 1;
    pg.style.transformOrigin = `${sc.scrollLeft + sc.clientWidth / 2}px ${sc.scrollTop + sc.clientHeight / 2}px`;
  });
  sc.addEventListener("gesturechange", e => {
    e.preventDefault(); if (!on) return;
    const lim = isEpub() ? [0.75, 1.8] : [0.5, 3], z = Math.max(lim[0], Math.min(lim[1], z0 * e.scale));
    pg.style.transform = `scale(${z / z0})`;
  });
  sc.addEventListener("gestureend", e => {
    e.preventDefault(); if (!on) return; on = false;
    pg.style.transform = ""; const z = z0 * e.scale;
    if (Math.abs(z - z0) > 0.03) setZoom(z);
  });
})();
