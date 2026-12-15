/* ---------------- Flashcards data (FSRS) ----------------
   Notes hold the content, cards hold the schedule (one note → 1+ cards: cloze c1/c2…, one per image mask).
   Stored on the server outside db.json (/api/fc/*, server/cards.go); this device keeps a copy in localStorage so cards
   open offline and answers made offline are sent later (outbox).
   note: { u, type: basic|cloze|image|occl, f, b, x, img, masks, code, wk, tags[], ch, src:{k:book|slide|blank, id, p, ann},
           status: active|inbox, ca, legacy }
   card: { u, n: noteId, o: ord, st, due, s, d, reps, lapses, last, sd, sus? }
   review: { id, c, n, code, t, g, ms, st, el, s, d, sd, due }  (state before the answer: enough to undo) */
const FC = (() => {
  const F = FSRS.create({ fuzz: true });
  const LS = "cs-fc-v1", LSO = "cs-fc-out-v1";
  const notes = new Map(), cards = new Map();
  let epoch = 0, rev = 0, today = [], todayKey = -1;
  let out = { put: {}, del: {}, rv: [] };          // put: {"n:id"|"c:id": u}, del: {"n:id": 1}, rv: [review…]
  const subs = new Set();
  let started = null, pulling = null, flushing = null, emitT = 0;

  const now = () => Date.now();
  const rid = () => now().toString(36) + Math.random().toString(36).slice(2, 8);
  const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  let saveT = 0;
  function saveLocal() {
    clearTimeout(saveT);
    saveT = setTimeout(() => lsSet(LS, { epoch, rev, notes: [...notes], cards: [...cards], today, todayKey }), 300);
    lsSet(LSO, out);
  }
  function emit() { clearTimeout(emitT); emitT = setTimeout(() => subs.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }), 30); }

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    if (r.status === 401) throw new Error("signed_out");
    if (!r.ok) throw new Error("The server answered " + r.status);
    return r.json();
  }

  function start() {
    if (started) return started;
    const c = lsGet(LS);
    if (c) {
      epoch = c.epoch || 0; rev = c.rev || 0;
      (c.notes || []).forEach(([k, v]) => notes.set(k, v)); (c.cards || []).forEach(([k, v]) => cards.set(k, v));
      today = c.today || []; todayKey = c.todayKey ?? -1;
    }
    const o = lsGet(LSO); if (o && o.put) out = { put: o.put, del: o.del || {}, rv: o.rv || [] };
    rollDay();
    window.addEventListener("cs-fc-changed", () => pull());
    window.addEventListener("online", () => flush());
    document.addEventListener("visibilitychange", () => { if (!document.hidden) pull(); });
    started = (async () => {
      await Promise.all([pull(), loadToday()]);
      flush();
    })();
    emit();
    return started;
  }

  /* today's answers (for "new cards left today" and the streak), kept locally and refreshed from the server */
  function rollDay() { const k = F.dayIndex(now()); if (k !== todayKey) { todayKey = k; today = []; } }
  async function loadToday() {
    try {
      const since = F.endOfDay(now()) - FSRS.DAY;
      const j = await api("GET", "/api/fc/reviews?since=" + since);
      const mine = new Map(today.map(r => [r.id, r]));
      j.reviews.forEach(r => mine.set(r.id, r));
      rollDay(); today = [...mine.values()].filter(r => r.t >= since);
      saveLocal(); emit();
    } catch (e) {}
  }

  async function pull() {
    if (pulling) return pulling;
    const run = async () => {
      try {
        const j = await api("GET", `/api/fc/sync?epoch=${epoch}&since=${rev}`);
        if (j.full) {   // server rebuilt its journal (or first time here): start from its copy, keep what isn't sent yet
          const keepN = new Map(), keepC = new Map();
          for (const k of Object.keys(out.put)) { const [t, id] = [k[0], k.slice(2)]; const m = t === "n" ? notes : cards; if (m.has(id)) (t === "n" ? keepN : keepC).set(id, m.get(id)); }
          notes.clear(); cards.clear(); keepN.forEach((v, k) => notes.set(k, v)); keepC.forEach((v, k) => cards.set(k, v));
        }
        const take = (m, t, { id, v }) => { const mine = m.get(id); if (out.put[t + ":" + id] && mine && (mine.u || 0) > (v.u || 0)) return; if (out.del[t + ":" + id]) return; m.set(id, v); };
        j.notes.forEach(x => take(notes, "n", x)); j.cards.forEach(x => take(cards, "c", x));
        (j.gone || []).forEach(({ k, id }) => { if (!out.put[k + ":" + id]) (k === "n" ? notes : cards).delete(id); });
        epoch = j.epoch; rev = j.rev;
        saveLocal(); emit();
      } catch (e) {}
    };
    pulling = run().finally(() => { pulling = null; });
    return pulling;
  }

  async function flush() {
    if (flushing) return flushing;
    const run = async () => {
      try {
        for (let round = 0; round < 50; round++) {
          const rv = out.rv.slice(0, 200);
          const keys = Object.keys(out.put).slice(0, 300), dels = Object.keys(out.del).slice(0, 300);
          if (!rv.length && !keys.length && !dels.length) break;
          const pick = k => { const id = k.slice(2), v = (k[0] === "n" ? notes : cards).get(id); return v ? { id, v } : null; };
          const ns = keys.filter(k => k[0] === "n").map(pick).filter(Boolean), cs = keys.filter(k => k[0] === "c").map(pick).filter(Boolean);
          const sentU = Object.fromEntries(keys.map(k => [k, out.put[k]]));
          if (rv.length) await api("POST", "/api/fc/review", { reviews: rv, cards: [] });
          if (ns.length || cs.length || dels.length) await api("POST", "/api/fc/put", { notes: ns, cards: cs, del: dels.map(k => ({ k: k[0], id: k.slice(2) })) });
          out.rv = out.rv.slice(rv.length);
          keys.forEach(k => { if (out.put[k] === sentU[k]) delete out.put[k]; });   // changed again meanwhile → send again
          dels.forEach(k => delete out.del[k]);
          lsSet(LSO, out);
        }
      } catch (e) { console.warn("Cards: not sent yet, will retry.", e); }
      emit();
    };
    // cleared after a tick, not inside run(): with nothing to send run() ends synchronously and the flag would stick
    flushing = run().finally(() => { flushing = null; });
    return flushing;
  }
  let flushT = 0;
  const later = () => { saveLocal(); emit(); clearTimeout(flushT); flushT = setTimeout(flush, 400); };

  /* ---- writes ---- */
  function putNote(id, v) { v.u = Math.max(now(), (notes.get(id)?.u || 0) + 1); notes.set(id, v); delete out.del["n:" + id]; out.put["n:" + id] = v.u; }
  function putCard(id, v) { v.u = Math.max(now(), (cards.get(id)?.u || 0) + 1); cards.set(id, v); delete out.del["c:" + id]; out.put["c:" + id] = v.u; }
  function ordsFor(n) {
    if (n.type === "cloze") { const s = new Set(); for (const m of String(n.f || "").matchAll(/\{\{c(\d+)::/g)) s.add(+m[1]); return s.size ? [...s].sort((a, b) => a - b) : [1]; }
    if (n.type === "occl") return (n.masks || []).map((m, i) => m.o || i + 1);
    return [0];
  }
  /* Save a note (new or edited) and make sure its cards exist: new ords get a fresh card, removed ords are deleted. */
  function saveNote(note, id) {
    id = id || note.id || ("n" + rid());
    const old = notes.get(id) || {};
    const v = { ...old, ...note, ca: old.ca || note.ca || now(), status: note.status || old.status || "active" };
    delete v.id;
    putNote(id, v);
    const want = new Set(ordsFor(v).map(String));
    for (const [cid, c] of cards) if (c.n === id && !want.has(String(c.o))) { cards.delete(cid); delete out.put["c:" + cid]; out.del["c:" + cid] = 1; }
    for (const o of want) { const cid = id + "." + o; if (!cards.has(cid)) putCard(cid, { n: id, o: +o, ...F.blank(now()) }); }
    later();
    return id;
  }
  function deleteNote(id) {
    notes.delete(id); delete out.put["n:" + id]; out.del["n:" + id] = 1;
    for (const [cid, c] of cards) if (c.n === id) { cards.delete(cid); delete out.put["c:" + cid]; out.del["c:" + cid] = 1; }
    later();
  }
  /* Start a note's cards over as new (after changing what it means); the review history stays. */
  function resetNote(id) { for (const [cid, c] of cards) if (c.n === id) putCard(cid, { n: c.n, o: c.o, ...(c.sus ? { sus: c.sus } : {}), ...F.blank(now()) }); later(); }
  function setSuspended(cid, on) { const c = cards.get(cid); if (!c) return; putCard(cid, { ...c, sus: on ? 1 : 0 }); later(); }

  /* One answer: g = 1 Again · 2 Hard · 3 Good · 4 Easy, ms = time she took. Returns an undo token. */
  function answer(cid, g, ms) {
    const c = cards.get(cid); if (!c) return null;
    const t = now(), { card, log } = F.next(c, t, g, cid);
    const n = notes.get(c.n) || {};
    const r = { id: "r" + rid(), c: cid, n: c.n, code: n.code || "", ms: Math.min(ms || 0, 600000), ...log, due: c.due };
    const prev = { ...c };
    putCard(cid, { ...c, ...card }); rollDay(); today.push(r); out.rv.push(r);
    later();
    return { cid, prev, rid: r.id };
  }
  function undo(tok) {
    if (!tok) return;
    putCard(tok.cid, { ...tok.prev });
    today = today.filter(r => r.id !== tok.rid);
    const i = out.rv.findIndex(r => r.id === tok.rid);
    if (i >= 0) out.rv.splice(i, 1); else out.rv.push({ id: tok.rid, x: 1 });   // already sent: tell the server to drop it
    later();
  }

  /* ---- reads ---- */
  const live = c => !c.sus && notes.get(c.n)?.status !== "inbox";
  function list(filter = {}) {
    const res = [];
    for (const [id, c] of cards) {
      const n = notes.get(c.n); if (!n) continue;
      if (filter.code != null && (n.code || "") !== filter.code) continue;
      if (filter.inbox != null && (n.status === "inbox") !== filter.inbox) continue;
      if (filter.book && !(n.src && n.src.id === filter.book)) continue;
      if (filter.nids && !filter.nids.has(c.n)) continue;   // one test's cards (cards-tests.js)
      res.push({ id, ...c, note: n, nid: c.n });
    }
    return res;
  }
  /* What's left to study today: learning cards due, review cards due, then new cards up to the daily limit. */
  function queue(filter = {}, newPerDay = 20) {
    rollDay();
    const skip = filter.code == null && self.skip ? self.skip : () => false;   // classes she left out of the daily cards (set by cards-ui.js); still studied from their own page
    const t = now(), all = list({ ...filter, inbox: false }).filter(c => !c.sus && !skip(c.note.code || ""));
    const learn = all.filter(c => F.isLearning(c) && F.isDue(c, t)).sort((a, b) => a.due - b.due);
    const review = all.filter(c => c.st === FSRS.State.Review && F.isDue(c, t)).sort((a, b) => F.retrievability(a, t) - F.retrievability(b, t));
    const introduced = today.filter(r => r.st === FSRS.State.New && !skip(r.code || "")).length;   // the 20/day limit is for all classes together
    const held = self.held || (() => false);   // new cards from slides not taught yet (set by ai.js from the lecture's 🔖 bookmarks)
    const fresh = all.filter(c => c.st === FSRS.State.New && !held(c.note)).sort((a, b) => (a.note.ca || 0) - (b.note.ca || 0) || a.o - b.o)
      .slice(0, Math.max(0, newPerDay - introduced));
    return { learn, review, fresh, total: learn.length + review.length + fresh.length };
  }
  /* Due counts per class for the dashboard: { CODE: {due, fresh, total} } plus "" for cards without a class. */
  function counts(newPerDay = 20) {
    const codes = new Set([...notes.values()].map(n => n.code || ""));
    const outc = {};
    for (const code of codes) { const q = queue({ code }, newPerDay); outc[code] = { due: q.learn.length + q.review.length, fresh: q.fresh.length }; }
    const all = queue({}, newPerDay);   // the new-card limit is shared, so per-class "fresh" can add up to more than _all
    outc._all = { due: all.learn.length + all.review.length, fresh: all.fresh.length, total: all.total };
    outc._inbox = list({ inbox: true }).length;
    return outc;
  }
  const pending = () => Object.keys(out.put).length + Object.keys(out.del).length + out.rv.length;

  /* ---- moving the old per-book cards over (idempotent: ids come from the old ids) ---- */
  function oldId(bookId, cardId) {
    const raw = ("L" + bookId + "_" + cardId).replace(/[^A-Za-z0-9_.:-]/g, "");
    if (raw.length <= 70) return raw;
    let h = 2166136261; for (const ch of bookId + "/" + cardId) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return "L" + (h >>> 0).toString(36) + "_" + raw.slice(-40);
  }
  /* Which classes use a book, from the readings list (RD + book keys) and her own readings. */
  function codesForBook(bookId) {
    const s = new Set();
    try {
      const keys = Object.keys(RD_BOOKS).filter(k => { const b = bookFor(k); return b && b.id === bookId; });
      for (const r of RD) for (const x of r.s || []) if (keys.includes(x[1])) s.add(r.c);
      const pl = self.planDoc && self.planDoc();   // the planner doc (set by the planner script)
      for (const r of (pl && pl.custom && pl.custom.readings) || []) if (r.bid === bookId && r.c) s.add(r.c);
    } catch (e) {}
    return [...s];
  }
  /* The class for a card from this book (and page), from the Readings tab, without asking her:
     1. the class whose reading covers that page (chapter range or her own page range),
     2. else the class that reads the most chapters of this book. "" only when no reading uses the book. */
  function codeForBook(bookId, page) {
    const hit = {}, votes = {};
    const add = (o, c, n = 1) => { if (c) o[c] = (o[c] || 0) + n; };
    try {
      const b = S.books.find(x => x.id === bookId);
      const inCh = ch => { try { const g = b && self.chapterRange && self.chapterRange(b, ch); return !!(g && page >= g[0] && page <= g[1]); } catch (e) { return false; } };
      const keys = Object.keys(RD_BOOKS).filter(k => { const x = bookFor(k); return x && x.id === bookId; });
      for (const r of RD) for (const x of r.s || []) if (keys.includes(x[1])) {
        const chs = x[2] || [];
        add(votes, r.c, Math.max(1, chs.length));
        if (page && chs.some(inCh)) add(hit, r.c);
      }
      const pl = self.planDoc && self.planDoc();
      for (const r of (pl && pl.custom && pl.custom.readings) || []) if (r.bid === bookId && r.c) {
        add(votes, r.c, Math.max(1, (r.chs || []).length));
        if (page && ((r.p1 && r.p2 && page >= r.p1 && page <= r.p2) || (r.chs || []).some(inCh))) add(hit, r.c);
      }
    } catch (e) {}
    const best = o => (Object.entries(o).sort((a, z) => z[1] - a[1])[0] || [""])[0];
    return best(hit) || best(votes);
  }
  /* dry: only count. pick: {bookId: code} for books used by several classes (or none). */
  async function migrate({ dry = true, pick = {} } = {}) {
    await start();
    const t = now(), report = { books: [], cards: 0, already: 0, added: 0, inbox: 0, noClass: 0, errors: 0 };
    if (!dry) await api("POST", "/api/fc/snapshot", {});   // copy of db.json before anything moves (throws → nothing done)
    for (const b of S.books) {
      let snap; try { snap = await cardCol(b.id).get(); } catch (e) { report.errors++; continue; }
      if (!snap.docs.length) continue;
      // class per card from the Readings tab (page → chapter → class); she's only asked for books no reading uses
      const codes = codesForBook(b.id), bookCode = codeForBook(b.id);
      const row = { id: b.id, title: b.title || b.fileName || "Book", count: 0, code: pick[b.id] || bookCode, choices: codes };
      for (const d of snap.docs) {
        const o = d.data(); if (!o || (!o.front && !o.back)) continue;
        const code = pick[b.id] || codeForBook(b.id, o.page) || bookCode;
        row.count++; report.cards++;
        const nid = oldId(b.id, d.id);
        if (notes.has(nid)) { report.already++; continue; }
        report.added++; if (o.status === "suggested") report.inbox++; if (!code) report.noClass++;
        if (dry) continue;
        putNote(nid, { type: "basic", f: o.front || "", b: o.back || "", code, wk: null, tags: [], ch: "",
          src: { k: "book", id: b.id, p: o.page || null, ann: o.annId || null }, status: o.status === "suggested" ? "inbox" : "active",
          ca: o.createdAt || t, legacy: b.id + "/" + d.id });
        putCard(nid + ".0", { n: nid, o: 0, ...F.fromSM2(o, t) });
      }
      if (row.count) report.books.push(row);
    }
    if (!dry && report.added) { saveLocal(); await flush(); report.unsent = pending(); emit(); }
    return report;
  }

  const self = { F, start, oldId, pull, flush, saveNote, deleteNote, resetNote, setSuspended, answer, undo, list, queue, counts, pending, migrate,
    codesForBook, codeForBook, ordsFor, note: id => notes.get(id), card: id => cards.get(id), get notes() { return notes; }, get cards() { return cards; },
    get today() { rollDay(); return today; }, onChange: fn => { subs.add(fn); return () => subs.delete(fn); } };
  return self;
})();
